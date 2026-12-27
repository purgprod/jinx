// services/objetivos_service.js
//
// Engine central de Objetivos, Metas e Pontuação da Purg.
//
// Expõe três funções públicas:
//
//   alocarSaldoEntreObjetivos(conn, usuarioId, valorNovo)
//     → Chamada após depósito confirmado ou pagamento de rendimento.
//       Distribui o valor igualitariamente entre os objetivos ativos do usuário,
//       preenchendo as metas em ordem cronológica (FIFO).
//
//   deduzirSaldoObjetivos(conn, usuarioId, valorDeduzido)
//     → Chamada DENTRO do withTransaction do saque.
//       Remove saldo virtual respeitando a hierarquia:
//       1. Objetivos secundários primeiro (LIFO nas metas)
//       2. Patrimônio por último (LIFO nas metas)
//       Cancela automaticamente objetivos secundários zerados.
//       Retorna alerta de viabilidade se aplicável.
//
//   gerarMetas(valorAlvo, prazo, pontosTotal)
//     → Utilitário que gera o array de metas a partir dos parâmetros do objetivo.

'use strict';

const logger = require('../logger');
const ObjetivosLeitura = require('../models/objetivos/model_objetivos_leitura');
const ObjetivosEscrita = require('../models/objetivos/model_objetivos_escrita');
const MetasLeitura     = require('../models/objetivos/model_metas_leitura');
const MetasEscrita     = require('../models/objetivos/model_metas_escrita');
const NotificacoesModel = require('../models/webhook/model_notificacoes');
const { enviarPushTemplate } = require('./push_service');

// ---------------------------------------------------------------------------
// Utilitários BigInt (precisão de 8 casas decimais — padrão do projeto)
// ---------------------------------------------------------------------------
const SCALE   = 8;
const TEN_POW = 10n ** BigInt(SCALE);
const UM_CENTAVO = TEN_POW / 100n;

function decimalToBigInt(value) {
    if (value === null || value === undefined) return 0n;
    let s = typeof value === 'number' ? value.toFixed(SCALE) : String(value).trim();
    if (!s || s === 'null' || s === 'undefined') return 0n;
    const negative = s.startsWith('-');
    if (negative) s = s.slice(1);
    const [intPart, fracPart = ''] = s.split('.');
    const big = BigInt(intPart || '0') * TEN_POW
              + BigInt(fracPart.slice(0, SCALE).padEnd(SCALE, '0'));
    return negative ? -big : big;
}

function bigIntToDecimalString(bi) {
    const negative = bi < 0n;
    const abs      = negative ? -bi : bi;
    const intPart  = abs / TEN_POW;
    const fracNum  = abs % TEN_POW;
    const fracPart = fracNum.toString().padStart(SCALE, '0').replace(/0+$/, '');
    return (negative ? '-' : '') + (fracPart ? `${intPart}.${fracPart}` : `${intPart}`);
}

// ---------------------------------------------------------------------------
// Privado: resetar metas (trava_inicial)
// ---------------------------------------------------------------------------
async function _resetarMetasObjetivo(conn, objetivo, usuarioId) {
    await MetasEscrita.resetarSaldoMetasObjetivo(objetivo.objetivo_id, conn);
    await ObjetivosEscrita.atualizarSaldoTotal(objetivo.objetivo_id, '0', conn);
    await ObjetivosEscrita.registrarRecalculo({
        usuarioId,
        objetivoId:   objetivo.objetivo_id,
        motivo:       'trava_inicial',
        saldoNaData:  String(objetivo.saldo_alocado_total),
    }, conn);
    logger.warn(`[ObjetivosService] Trava inicial ativada — objetivo ${objetivo.objetivo_id} resetado.`);
}

// ---------------------------------------------------------------------------
// Privado: atualizar pontos_volateis na carteira
// ---------------------------------------------------------------------------
async function _atualizarPontosVolateis(conn, usuarioId) {
    const objetivos = await ObjetivosLeitura.buscarObjetivosAtivos(usuarioId, conn);
    let pontosVolateis = 0;

    for (const objetivo of objetivos) {
        const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
        for (const meta of metas) {
            if (Number(meta.objetivo_completo) === 1) continue; // metas completas → pontos permanentes
            const investir = Number(meta.objetivo_investir);
            if (investir <= 0) continue;
            const percentual = Math.min(Number(meta.saldo_alocado) / investir * 100, 100);
            pontosVolateis += Math.floor(Number(meta.objetivo_pontos) * percentual / 100);
        }
    }

    await ObjetivosEscrita.atualizarPontosVolateis(usuarioId, pontosVolateis, conn);
}

// ---------------------------------------------------------------------------
// Privado: concluir objetivo (pontos já foram concedidos meta a meta)
// ---------------------------------------------------------------------------
async function _concluirObjetivo(conn, usuarioId, objetivo) {
    await ObjetivosEscrita.concluirObjetivo(objetivo.objetivo_id, conn);
    // Feature "Objetivo Concluído — Decisão": marca que essa pessoa precisa
    // decidir entre sacar ou criar um novo objetivo com o saldo atual como
    // aporte. Fica pendente até ela escolher (ver controller_objetivo_concluido.js).
    await ObjetivosEscrita.marcarDecisaoPosConclusaoPendente(objetivo.objetivo_id, conn);
    logger.info(`[ObjetivosService] Objetivo ${objetivo.objetivo_id} (${objetivo.objetivo_descricao}) concluído.`);
    setImmediate(async () => {
        try {
            const [metas, investido] = await Promise.all([
                MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id),
                ObjetivosLeitura.buscarInvestido(usuarioId),
            ]);
            const metas_concluidas = metas.filter(m => Number(m.objetivo_completo) === 1).length;
            const metas_restantes  = metas.filter(m => Number(m.objetivo_completo) === 0).length;
            const metas_totais     = metas_concluidas + metas_restantes;
            const valorTotal       = Number(objetivo.objetivo_valor_total);
            const investidoNum     = Number(investido);
            const percentual_atingido = valorTotal > 0
                ? parseFloat(((investidoNum / valorTotal) * 100).toFixed(2))
                : 0;

            await NotificacoesModel.criar(usuarioId, 'meta_atingida', {
                objetivo_id:          objetivo.objetivo_id,
                objetivo_nome:        objetivo.objetivo_descricao,
                objetivo_valor_total: valorTotal,
                metas_totais,
                metas_concluidas,
                metas_restantes,
                investido:            parseFloat(investidoNum.toFixed(2)),
                percentual_atingido,
            });
            // Antes mandava o push 'meta_atingida' aqui — nome/texto ambíguos
            // (soa como "uma parcela", mas esse é o ÚNICO disparo desse tipo
            // em todo o código, e só acontece na conclusão do objetivo
            // INTEIRO). Trocado por 'objetivo_concluido', que já linka pra
            // tela de decisão (screen no banco) — o registro em
            // `notificacoes` acima continua como 'meta_atingida' de
            // propósito, sem mexer no que o pipeline do WhatsApp já consome.
            await enviarPushTemplate('objetivo_concluido', {
                objetivo: objetivo.objetivo_descricao,
            }, { usuario_id: usuarioId });
        } catch (err) {
            logger.error('[Nami] Falha ao enfileirar notificação de meta atingida', { usuarioId, erro: err.message });
        }
    });
}

// ---------------------------------------------------------------------------
// Privado: alocar um valor numa lista de metas (FIFO, ASC)
// Retorna BigInt com o que NÃO foi alocado (sobra).
// concederPontos=false é usado no recálculo para evitar dupla contagem.
// ---------------------------------------------------------------------------
async function _alocarNasMetas(conn, metas, valorBig, usuarioId, concederPontos = true, aoConcluirMeta = null) {
    let restante = valorBig;

    for (const meta of metas) {
        if (restante <= 0n) break;

        const saldoAtualBig = decimalToBigInt(String(meta.saldo_alocado));
        const alvoMetaBig   = decimalToBigInt(String(meta.objetivo_investir));
        const espaco        = alvoMetaBig - saldoAtualBig;

        if (espaco <= 0n) continue; // meta já cheia

        const adicionar  = restante < espaco ? restante : espaco;
        const novoSaldo  = bigIntToDecimalString(saldoAtualBig + adicionar);

        await MetasEscrita.atualizarSaldoMeta(meta.id, novoSaldo, conn);

        // Falta menos de 1 centavo = meta paga (fração de centavo não dá pra
        // pagar via PIX e deixava a meta "vencida com R$ 0,00" pra sempre).
        if (alvoMetaBig - (saldoAtualBig + adicionar) < UM_CENTAVO) {
            await MetasEscrita.concluirMeta(meta.id, conn);
            if (aoConcluirMeta) aoConcluirMeta(meta);
            if (concederPontos) {
                const pontosMeta = Number(meta.objetivo_pontos);
                if (pontosMeta > 0) {
                    await ObjetivosEscrita.adicionarPontosPermanentes(usuarioId, pontosMeta, conn);
                }
            }
        }

        restante -= adicionar;
    }

    return restante; // valor não alocado
}

// ---------------------------------------------------------------------------
// Privado: deduzir um valor numa lista de metas (LIFO, DESC)
// Retorna BigInt com o que NÃO foi deduzido (sobra).
// ---------------------------------------------------------------------------
async function _deduzirNasMetas(conn, metas, valorBig) {
    let restante = valorBig;

    for (const meta of metas) {
        if (restante <= 0n) break;

        const saldoBig = decimalToBigInt(String(meta.saldo_alocado));
        if (saldoBig <= 0n) continue;

        const deduzir   = restante < saldoBig ? restante : saldoBig;
        const novoSaldo = bigIntToDecimalString(saldoBig - deduzir);

        await MetasEscrita.atualizarSaldoMeta(meta.id, novoSaldo, conn);

        // Reabrir meta se o novo saldo ficou abaixo do alvo (independente do estado em memória)
        if (saldoBig - deduzir < decimalToBigInt(String(meta.objetivo_investir))) {
            await MetasEscrita.reabrirMeta(meta.id, conn);
        }

        restante -= deduzir;
    }

    return restante; // valor não deduzido (zerou o objetivo antes)
}

// ---------------------------------------------------------------------------
// Privado: aloca `parteI` (BigInt) num único objetivo — trava inicial, FIFO nas
// metas, saldo_alocado_total e conclusão. Compartilhado entre a distribuição
// igualitária (alocarSaldoEntreObjetivos) e a alocação dirigida
// (alocarSaldoEmObjetivo).
// ---------------------------------------------------------------------------
async function _alocarParteNoObjetivo(conn, usuarioId, objetivo, parteI, eventosMeta = null) {
    if (parteI <= 0n) return;

    const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    if (!metas.length) {
        logger.warn(`[ObjetivosService] Objetivo ${objetivo.objetivo_id} sem metas — alocação ignorada.`);
        return;
    }

    // --- Trava Inicial (apenas no primeiro aporte de cada objetivo) ---
    if (!objetivo.primeiro_aporte_feito) {
        const meta1        = metas[0];
        const meta1Big     = decimalToBigInt(String(meta1.objetivo_investir));
        const valorAlvoBig = decimalToBigInt(String(objetivo.objetivo_valor_total));
        // Threshold: valor_meta_1 + 30% do valor_alvo total
        const threshold    = meta1Big + (valorAlvoBig * 30n / 100n);

        if (parteI > threshold) {
            await _resetarMetasObjetivo(conn, objetivo, usuarioId);
            // Não aloca nada neste objetivo neste ciclo — usuário deve reconfigurar
            return;
        }

        await ObjetivosEscrita.marcarPrimeiroAporte(objetivo.objetivo_id, conn);
    }

    // --- Alocação FIFO nas metas ---
    let concluidasAgora = 0;
    const sobra = await _alocarNasMetas(conn, metas, parteI, usuarioId, true, () => { concluidasAgora += 1; });
    const valorAlocado = parteI - sobra;

    // Atualizar saldo_alocado_total
    const novoTotal = bigIntToDecimalString(
        decimalToBigInt(String(objetivo.saldo_alocado_total)) + valorAlocado
    );
    await ObjetivosEscrita.atualizarSaldoTotal(objetivo.objetivo_id, novoTotal, conn);

    // Verificar se todas as metas foram completadas
    const metasAtualizadas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    const todasCompletas   = metasAtualizadas.length > 0
        && metasAtualizadas.every(m => Number(m.objetivo_completo) === 1);
    if (todasCompletas) {
        await _concluirObjetivo(conn, usuarioId, objetivo);
    }

    // Quem chamou (depósito) quer saber quais metas este valor concluiu, para juntar tudo
    // num único push ("depósito confirmado + meta x/xx atingida").
    if (eventosMeta && concluidasAgora > 0) {
        eventosMeta.push({
            objetivo_id:    objetivo.objetivo_id,
            objetivo_nome:  objetivo.objetivo_descricao,
            concluidas:     metasAtualizadas.filter(m => Number(m.objetivo_completo) === 1).length,
            total:          metasAtualizadas.length,
            concluidasAgora,
        });
    }
}

// ===========================================================================
// PÚBLICO 1: Alocar saldo entre objetivos
// ===========================================================================
/**
 * Distribui um valor novo entre os objetivos ativos do usuário.
 * Chamado após: confirmação de depósito (webhook + execução manual) e rendimentos.
 *
 * @param {import('mysql2/promise').PoolConnection} conn - Conexão de transação aberta
 * @param {number} usuarioId
 * @param {string|number} valorNovo - Valor a distribuir (string ou number, ex: "125.50")
 */
async function alocarSaldoEntreObjetivos(conn, usuarioId, valorNovo, eventosMeta = null) {
    const valorBig = decimalToBigInt(String(valorNovo));
    if (valorBig <= 0n) return;

    // Ignora objetivos já concluídos — eles continuam status_ativo=1 de
    // propósito (aparecem na lista como histórico/conquista, ver
    // resolverDecisaoPosConclusao em model_objetivos_escrita.js), mas não
    // têm mais nenhuma meta com espaço pra receber saldo. Sem esse filtro,
    // um objetivo concluído ainda contaria no divisor da distribuição
    // igualitária, desperdiçando a fatia dele em todo depósito futuro (ex:
    // depois que a pessoa cria um novo objetivo via "Objetivo Concluído —
    // Decisão" e o antigo continua na lista ao lado do novo).
    const objetivos = (await ObjetivosLeitura.buscarObjetivosAtivos(usuarioId, conn))
        .filter((o) => Number(o.objetivo_completo) !== 1);
    if (!objetivos.length) {
        logger.warn(`[ObjetivosService] Usuário ${usuarioId} sem objetivos ativos — alocação ignorada.`);
        return;
    }

    const N = BigInt(objetivos.length);
    const partePorObjetivo = valorBig / N;
    const resto            = valorBig % N; // distribui um wei extra aos primeiros `resto` objetivos

    for (let i = 0; i < objetivos.length; i++) {
        // +1 nos primeiros `resto` objetivos para não perder frações
        const parteI = partePorObjetivo + (BigInt(i) < resto ? 1n : 0n);
        await _alocarParteNoObjetivo(conn, usuarioId, objetivos[i], parteI, eventosMeta);
    }

    // Recalcular pontos_volateis após todas as alocações
    await _atualizarPontosVolateis(conn, usuarioId);
}

/**
 * Aloca um valor num objetivo ESPECÍFICO (usado pelo Pix Automático, que paga a
 * parcela de um objetivo determinado). Se o objetivo não existir, estiver
 * inativo ou já concluído, cai na distribuição igualitária normal.
 *
 * @returns {Promise<'dirigida'|'igualitaria'>} como o valor foi alocado
 */
async function alocarSaldoEmObjetivo(conn, usuarioId, objetivoId, valorNovo, eventosMeta = null) {
    const valorBig = decimalToBigInt(String(valorNovo));
    if (valorBig <= 0n) return 'dirigida';

    const objetivo = await ObjetivosLeitura.buscarObjetivoPorId(usuarioId, objetivoId, conn);
    if (!objetivo || !objetivo.status_ativo || Number(objetivo.objetivo_completo) === 1) {
        await alocarSaldoEntreObjetivos(conn, usuarioId, valorNovo, eventosMeta);
        return 'igualitaria';
    }

    await _alocarParteNoObjetivo(conn, usuarioId, objetivo, valorBig, eventosMeta);
    await _atualizarPontosVolateis(conn, usuarioId);
    return 'dirigida';
}

// ===========================================================================
// PÚBLICO 2: Deduzir saldo dos objetivos (saque)
// ===========================================================================
/**
 * Remove saldo virtual dos objetivos seguindo a hierarquia de proteção:
 *   1. Objetivos secundários (LIFO nas metas de cada um)
 *   2. Objetivo Patrimônio por último (LIFO nas metas)
 *
 * Cancela automaticamente objetivos secundários zerados.
 * Deve ser chamado DENTRO de um withTransaction existente.
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} usuarioId
 * @param {string|number} valorDeduzido
 * @returns {{ alerta: string|null }} Alerta de viabilidade, ou null
 */
async function deduzirSaldoObjetivos(conn, usuarioId, valorDeduzido) {
    let restante = decimalToBigInt(String(valorDeduzido));
    if (restante <= 0n) return { alerta: null };

    // --- Etapa 1: Deduzir dos objetivos secundários ---
    const secundarios = await ObjetivosLeitura.buscarObjetivosSecundarios(usuarioId, conn);

    for (const objetivo of secundarios) {
        if (restante <= 0n) break;

        const metas          = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'DESC', conn);
        const saldoAntesBig  = decimalToBigInt(String(objetivo.saldo_alocado_total));
        const sobraApos      = await _deduzirNasMetas(conn, metas, restante);
        const deduzido       = restante - sobraApos;

        if (deduzido > 0n) {
            const novoTotal = bigIntToDecimalString(saldoAntesBig - deduzido);
            await ObjetivosEscrita.atualizarSaldoTotal(objetivo.objetivo_id, novoTotal, conn);

            // Cancelar automaticamente se zerou
            if (saldoAntesBig - deduzido <= 0n) {
                await ObjetivosEscrita.cancelarObjetivo(objetivo.objetivo_id, conn);
                logger.info(`[ObjetivosService] Objetivo secundário ${objetivo.objetivo_id} zerado e cancelado.`);
            }
        }

        restante = sobraApos;
    }

    // --- Etapa 2: Deduzir do Patrimônio (proteção — último recurso) ---
    if (restante > 0n) {
        const patrimonio = await ObjetivosLeitura.buscarPatrimonio(usuarioId, conn);
        if (patrimonio) {
            const metas         = await MetasLeitura.buscarMetasAtivas(patrimonio.objetivo_id, 'DESC', conn);
            const saldoAntesBig = decimalToBigInt(String(patrimonio.saldo_alocado_total));
            const sobraApos     = await _deduzirNasMetas(conn, metas, restante);
            const deduzido      = restante - sobraApos;

            if (deduzido > 0n) {
                const novoTotal = bigIntToDecimalString(saldoAntesBig - deduzido);
                await ObjetivosEscrita.atualizarSaldoTotal(patrimonio.objetivo_id, novoTotal, conn);
            }

            restante = sobraApos;
        }
    }

    if (restante > 0n) {
        // Saldo virtual esgotado antes de cobrir o valor total do saque
        // Isso é esperado se o usuário não tinha saldo virtual suficiente alocado
        logger.warn(`[ObjetivosService] Saldo virtual insuficiente para cobrir dedução completa. Usuário ${usuarioId}.`);
    }

    // Recalcular pontos_volateis
    await _atualizarPontosVolateis(conn, usuarioId);

    // Verificar viabilidade
    return _verificarViabilidade(usuarioId, conn);
}

// ---------------------------------------------------------------------------
// Privado: verificar viabilidade das metas restantes
// ---------------------------------------------------------------------------
async function _verificarViabilidade(usuarioId, conn) {
    const objetivos = await ObjetivosLeitura.buscarObjetivosAtivos(usuarioId, conn);

    for (const objetivo of objetivos) {
        const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
        const metasIncompletas = metas.filter(m => Number(m.objetivo_completo) === 0);
        if (!metasIncompletas.length) continue;

        // Soma do que ainda falta nas metas incompletas
        let faltaTotal = 0n;
        for (const meta of metasIncompletas) {
            faltaTotal += decimalToBigInt(String(meta.objetivo_investir))
                        - decimalToBigInt(String(meta.saldo_alocado));
        }

        // Aporte médio necessário por meta restante
        const aporteMedioNecessario = faltaTotal / BigInt(metasIncompletas.length);

        // Aporte médio original (valor_alvo / prazo)
        const numTotal = Number(objetivo.objetivo_numero_total);
        if (numTotal <= 0) continue;
        const aporteMedioOriginal = decimalToBigInt(String(objetivo.objetivo_valor_total)) / BigInt(numTotal);

        // Se o necessário for mais de 20% acima do original → alerta
        if (aporteMedioNecessario > aporteMedioOriginal + (aporteMedioOriginal * 20n / 100n)) {
            return {
                alerta: `O objetivo "${objetivo.objetivo_descricao}" requer recálculo: ` +
                        `o aporte necessário por meta (R$ ${bigIntToDecimalString(aporteMedioNecessario)}) ` +
                        `está acima do planejado (R$ ${bigIntToDecimalString(aporteMedioOriginal)}).`
            };
        }
    }

    return { alerta: null };
}

// ===========================================================================
// PÚBLICO 3: Recalcular metas de um objetivo (edição de valor_alvo ou prazo)
// ===========================================================================

/**
 * Gera metas para o RESTANTE de um objetivo em edição.
 * Diferente de gerarMetas(), parte de um numeroInicio e distribui apenas
 * o valor restante (não o valor_alvo total).
 */
function gerarMetasRestantes(restante, prazo, pontosTotal, numeroInicio, dataInicio = new Date()) {
    if (prazo <= 0) throw new Error('Prazo deve ser maior que zero.');

    const anoInicio = dataInicio.getFullYear();
    const mesInicio = dataInicio.getMonth();
    const metas     = [];

    const valorCentsTotal = Math.round(restante * 100);
    const valorPorMeta    = Math.floor(valorCentsTotal / prazo);
    const restoValor      = valorCentsTotal - valorPorMeta * prazo;

    const pontosPorMeta = Math.floor(pontosTotal / prazo);
    const restoPontos   = pontosTotal - pontosPorMeta * prazo;

    for (let i = 0; i < prazo; i++) {
        const isUltima  = i === prazo - 1;
        const mesOffset = mesInicio + i;
        const ano       = anoInicio + Math.floor(mesOffset / 12);
        const mes       = mesOffset % 12;
        metas.push({
            numero:        numeroInicio + i,
            valorInvestir: ((valorPorMeta + (isUltima ? restoValor : 0)) / 100).toFixed(2),
            pontos:        pontosPorMeta + (i < restoPontos ? 1 : 0),
            dataLimite:    _ultimoDiaMes(ano, mes),
        });
    }

    return metas;
}

/**
 * Recalcula as metas de um objetivo preservando as já concluídas.
 *
 * Lógica:
 *   - Metas concluídas → intocáveis (pontuação já garantida)
 *   - Metas incompletas → canceladas e recriadas com base no RESTANTE
 *   - Restante = novoValorAlvo - saldo_alocado_total
 *   - Saldo pendente (das metas incompletas canceladas) → realocado FIFO
 *     nas novas metas com concessão de pontos (cascata silenciosa)
 *   - saldo_alocado_total não é alterado (dinheiro já estava lá)
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} usuarioId
 * @param {object} objetivo   - Registro atual de objetivos_descricao
 * @param {number} novoValorAlvo
 * @param {number} novoPrazo  - Número de NOVAS metas a criar (meses restantes)
 * @param {number} novosPontosTotal
 * @param {string} motivo     - 'alteracao_alvo' | 'alteracao_prazo'
 * @param {object} [opcoes]
 * @param {boolean} [opcoes.forcarCancelamentoTotal] - Ignora a preservação
 *   da "primeira meta" do Caso B mesmo com saldo = 0, cancelando TODAS as
 *   metas incompletas (igual ao Caso A). Sem isso, quando saldo = 0 a
 *   função sempre preserva a meta ativa mais antiga como baseline fora da
 *   redistribuição — correto para edição manual (mantém o aporte inicial
 *   já combinado intacto), mas ERRADO para o fluxo de diluição de meta
 *   vencida (controller_meta_vencida.js): lá a meta mais antiga PODE SER
 *   justamente a vencida que precisa sumir, e mesmo preservando uma outra
 *   (a próxima), o resultado teria 1 meta a mais do que novoPrazo pedia —
 *   inflando a contagem de metas/pontos além do calculado.
 * @param {boolean} [opcoes.descontarPendenteDoBaseline] - Desconta do baseline
 *   o saldo das metas incompletas canceladas (evita contá-lo duas vezes).
 * @param {boolean} [opcoes.reiniciarDataAPartirDeHoje] - Por padrão as
 *   novas metas CONTINUAM a cadência mensal a partir do mês seguinte à
 *   última meta concluída (evita "buraco" de mês no histórico — bug real
 *   encontrado em produção: uma edição normal fazia as datas pularem pra
 *   hoje, sumindo com meses que já tinham meta prevista). Passar true só
 *   faz sentido no fluxo de diluição de meta VENCIDA
 *   (controller_meta_vencida.js), onde recomeçar contando a partir de hoje
 *   é o comportamento desejado (empurra o prazo pelo tempo perdido).
 */
async function recalcularMetasObjetivo(conn, usuarioId, objetivo, novoValorAlvo, novoPrazo, novosPontosTotal, motivo, opcoes = {}) {
    const saldoAtualBig = decimalToBigInt(String(objetivo.saldo_alocado_total));
    const novoValorBig  = decimalToBigInt(String(novoValorAlvo));
    const PARCELA_MIN   = decimalToBigInt('5');

    // Ler metas ativas em ordem crescente
    const metas       = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    const completadas = metas.filter(m => Number(m.objetivo_completo) === 1);
    const incompletas = metas.filter(m => Number(m.objetivo_completo) !== 1);

    // ---------------------------------------------------------------------------
    // Determinar baseline e estratégia de cancelamento
    //
    // Caso A — saldo > 0: dinheiro foi investido.
    //   baseline = saldo_alocado_total (o que o usuário realmente já colocou)
    //   cancela todas as metas incompletas e recomeça a partir daí
    //
    // Caso B — saldo = 0: nenhum depósito feito ainda.
    //   baseline = objetivo_investir da primeira meta (o aporte comprometido)
    //   preserva a primeira meta intacta; cancela e recria apenas as seguintes
    // ---------------------------------------------------------------------------
    let baselineBig;
    let saldoPendenteBig = 0n;
    let numeroInicio;
    let pontosMetaPreservada = 0; // Caso B: a 1ª meta fica intacta com os pontos dela

    // Resgatar saldo de metas já inativas (resíduo de recálculos anteriores) e zerá-las
    const todasAsMetas = await MetasLeitura.buscarTodasMetas(objetivo.objetivo_id, conn);
    for (const meta of todasAsMetas) {
        const saldoInativoBig = decimalToBigInt(String(meta.saldo_alocado));
        if (Number(meta.status_ativo) === 0 && saldoInativoBig > 0n) {
            saldoPendenteBig += saldoInativoBig;
            await MetasEscrita.atualizarSaldoMeta(meta.id, '0', conn);
        }
    }

    if (saldoAtualBig > 0n || opcoes.forcarCancelamentoTotal) {
        baselineBig = saldoAtualBig;

        let saldoIncompletasBig = 0n;
        for (const meta of incompletas) {
            saldoIncompletasBig += decimalToBigInt(String(meta.saldo_alocado));
        }
        saldoPendenteBig += saldoIncompletasBig;

        // O saldo das metas incompletas já está dentro de saldo_alocado_total e
        // será realocado nas metas novas. Sem descontá-lo do baseline, o
        // "restante" ignora esse dinheiro e as novas metas somam a mais do que
        // falta de fato (contagem em dobro). Ligado só nos fluxos de meta vencida.
        if (opcoes.descontarPendenteDoBaseline) {
            baselineBig = baselineBig - saldoIncompletasBig;
        }

        const maxNumero = completadas.length > 0
            ? Math.max(...completadas.map(m => Number(m.objetivo_numero)))
            : 0;
        numeroInicio = maxNumero + 1;

        await MetasEscrita.cancelarMetasIncompletas(objetivo.objetivo_id, conn);

    } else {
        const primeiraMeta = metas[0];

        if (primeiraMeta) {
            baselineBig  = decimalToBigInt(String(primeiraMeta.objetivo_investir));
            pontosMetaPreservada = Number(primeiraMeta.objetivo_pontos) || 0;
            numeroInicio = Number(primeiraMeta.objetivo_numero) + 1;
            // Antes era hardcoded "1" — assumia que a primeira meta ativa
            // sempre tem número 1, o que é verdade em toda chamada normal
            // (edição manual), mas deixa de ser verdade quando outro fluxo
            // (ex.: diluição de meta vencida, controller_meta_vencida.js) já
            // cancelou a meta número 1 ANTES de chamar recalcularMetasObjetivo
            // — nesse caso a "primeira meta ativa" pode ser a número 2, 3
            // etc., e cancelar "a partir de 1" cancelaria ela também,
            // quebrando o baseline (dinheiro contado sem meta nenhuma pra
            // representá-lo).
            await MetasEscrita.cancelarMetasAPartirDeNumero(objetivo.objetivo_id, Number(primeiraMeta.objetivo_numero), conn);
        } else {
            baselineBig  = 0n;
            numeroInicio = 1;
            await MetasEscrita.cancelarMetasIncompletas(objetivo.objetivo_id, conn);
        }
    }

    const restanteBig = novoValorBig - baselineBig;

    // Validações (lançam erro marcado para o controller devolver 400)
    if (restanteBig <= 0n) {
        const err = new Error(`O valor alvo deve ser maior que o valor base já comprometido (R$ ${bigIntToDecimalString(baselineBig)}).`);
        err.validationError = true;
        throw err;
    }
    const parcelaBig = restanteBig / BigInt(novoPrazo);
    if (parcelaBig < PARCELA_MIN) {
        const err = new Error(`A parcela mínima é de R$ 5,00. Com ${novoPrazo} meses restantes, cada parcela seria R$ ${bigIntToDecimalString(parcelaBig)}.`);
        err.validationError = true;
        throw err;
    }

    // Pontos já ganhos nas concluídas → restantes redistribuídos nas novas metas
    const pontosJaGanhos  = completadas.reduce((sum, m) => sum + Number(m.objetivo_pontos), 0);

    // Edição manual: o total acompanha o VALOR (ver calcularPontosTotalEdicao).
    // Início (nada concluído e o saldo parado não completa nenhuma meta nova):
    // editar equivale a cancelar e criar de novo → regra da criação, 40/meta.
    let pontosRestantes;
    if (opcoes.pontosPorValorAdicionado && ehInicioDoObjetivo({
        metasConcluidas: completadas.length,
        saldoPendente:   saldoPendenteBig,
        parcela:         parcelaBig,
    })) {
        pontosRestantes  = novoPrazo * PONTOS_POR_META;
        novosPontosTotal = pontosMetaPreservada + pontosRestantes;
    } else {
        if (opcoes.pontosPorValorAdicionado) {
            novosPontosTotal = calcularPontosTotalEdicao({
                pontosTotalAtual: Number(objetivo.objetivo_pontos_total),
                valorAtual:       Number(objetivo.objetivo_valor_total),
                novoValorAlvo,
                novoPrazo,
                pontosJaGanhos,
            });
        }
        pontosRestantes = Math.max(0, Number(novosPontosTotal) - pontosJaGanhos);
    }

    // Data de início das novas metas: por padrão, mês seguinte à última meta
    // CONCLUÍDA (fonte confiável — nunca foi corrompida por um recálculo
    // anterior), pra continuar a cadência mensal sem criar buraco. Sem
    // nenhuma meta concluída ainda, não há referência confiável → usa hoje
    // (igual ao comportamento anterior).
    let dataInicio;
    if (opcoes.reiniciarDataAPartirDeHoje) {
        dataInicio = new Date();
    } else if (completadas.length > 0) {
        const ultimaConcluidaData = completadas.reduce((max, m) => {
            const d = new Date(m.data_limite);
            return d > max ? d : max;
        }, new Date(0));
        dataInicio = new Date(ultimaConcluidaData.getFullYear(), ultimaConcluidaData.getMonth() + 1, 1);
    } else {
        dataInicio = new Date();
    }

    // Registrar recálculo
    await ObjetivosEscrita.registrarRecalculo({
        usuarioId,
        objetivoId:  objetivo.objetivo_id,
        motivo,
        saldoNaData: String(objetivo.saldo_alocado_total),
    }, conn);

    // Atualizar cabeçalho do objetivo
    await ObjetivosEscrita.editarObjetivo({
        objetivoId:   objetivo.objetivo_id,
        descricao:    objetivo.objetivo_descricao,
        valorTotal:   novoValorAlvo,
        numeroTotal:  completadas.length + novoPrazo,
        pontosTotal:  Number(novosPontosTotal),
    }, conn);

    // Gerar e inserir novas metas para o restante
    const restanteNum = Number(bigIntToDecimalString(restanteBig));
    const novasMetas  = gerarMetasRestantes(restanteNum, novoPrazo, pontosRestantes, numeroInicio, dataInicio);
    for (const meta of novasMetas) {
        await MetasEscrita.criarMeta({
            usuarioId,
            objetivoId:    objetivo.objetivo_id,
            numero:        meta.numero,
            valorInvestir: meta.valorInvestir,
            pontos:        meta.pontos,
            dataLimite:    meta.dataLimite,
        }, conn);
    }

    // Realocar saldo pendente nas novas metas (FIFO, com pontos — cascata silenciosa)
    if (saldoPendenteBig > 0n) {
        const metasAtualizadas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
        const novasIncompletas = metasAtualizadas.filter(m => Number(m.objetivo_completo) !== 1);
        await _alocarNasMetas(conn, novasIncompletas, saldoPendenteBig, usuarioId, true);
    }

    // Verificar conclusão total (cascata pode ter completado tudo)
    const metasFinais    = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    const todasCompletas = metasFinais.length > 0 && metasFinais.every(m => Number(m.objetivo_completo) === 1);
    if (todasCompletas) {
        await _concluirObjetivo(conn, usuarioId, { ...objetivo, objetivo_pontos_total: novosPontosTotal });
    }

    // Garantir que trava_inicial não re-dispara no próximo depósito
    await ObjetivosEscrita.marcarPrimeiroAporte(objetivo.objetivo_id, conn);

    await _atualizarPontosVolateis(conn, usuarioId);

    logger.info(`[ObjetivosService] Recálculo concluído. objetivo=${objetivo.objetivo_id}, motivo=${motivo}, baseline=${bigIntToDecimalString(baselineBig)}, restante=${bigIntToDecimalString(restanteBig)}, novoPrazo=${novoPrazo}.`);
}


// ===========================================================================
// PÚBLICO 3b: Meta vencida — simulações e diluição
// ===========================================================================
const DIAS_TOLERANCIA_VENCIDA = 10; // mesmo critério de model_meta_vencida_usuario

function _dataISO(d) {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function _classificarMetas(metas, hoje = new Date()) {
    const hojeUtc = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    const completadas = [], vencidas = [], futuras = [];
    for (const m of metas) {
        if (Number(m.objetivo_completo) === 1) { completadas.push(m); continue; }
        const d = new Date(m.data_limite);
        const dias = Math.floor((hojeUtc - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
        (dias > DIAS_TOLERANCIA_VENCIDA ? vencidas : futuras).push(m);
    }
    return { completadas, vencidas, futuras };
}

const _cents = (v) => Math.round(Number(v) * 100);
const _reais = (c) => (c / 100).toFixed(2);

// Reparte totalCents em n partes; o resto vai para a última.
function _repartir(totalCents, n) {
    const base = Math.floor(totalCents / n);
    return Array.from({ length: n }, (_, i) => base + (i === n - 1 ? totalCents - base * n : 0));
}

/**
 * Prévia (sem gravar) do que a diluição faria: as metas vencidas somem e o
 * valor delas é somado às metas que ainda não venceram.
 */
function simularDiluicao(metas, hoje = new Date()) {
    const { vencidas, futuras } = _classificarMetas(metas, hoje);
    if (vencidas.length === 0) return { disponivel: false, motivo: 'sem_vencidas' };
    if (futuras.length === 0) return { disponivel: false, motivo: 'sem_metas_futuras' };

    const totalVencidoCents = vencidas.reduce((s, m) => s + _cents(m.objetivo_investir), 0);
    const acrescimos = _repartir(totalVencidoCents, futuras.length);
    const metasNovas = futuras.map((m, i) => ({
        data_limite: _dataISO(m.data_limite),
        valor_atual: _reais(_cents(m.objetivo_investir)),
        valor_novo:  _reais(_cents(m.objetivo_investir) + acrescimos[i]),
    }));
    return {
        disponivel: true,
        meses_removidos:       vencidas.map((m) => _dataISO(m.data_limite)),
        valor_redistribuido:   _reais(totalVencidoCents),
        quantidade_parcelas:   futuras.length,
        acrescimo_por_parcela: _reais(acrescimos[0]),
        data_final:            _dataISO(futuras[futuras.length - 1].data_limite),
        exemplos:              metasNovas.slice(0, 3),
    };
}

/**
 * Prévia (sem gravar) do alongamento: todas as metas incompletas (vencidas
 * inclusive) são refeitas a partir deste mês, mantendo a mesma quantidade.
 */
function simularAlongamento(metas, objetivo, hoje = new Date()) {
    const { vencidas, futuras } = _classificarMetas(metas, hoje);
    const incompletas = [...vencidas, ...futuras];
    const n = incompletas.length;
    if (vencidas.length === 0 || n === 0) return { disponivel: false, motivo: 'sem_vencidas' };

    const saldoIncompletas = incompletas.reduce((s, m) => s + Number(m.saldo_alocado), 0);
    const restanteCents = Math.round((Number(objetivo.objetivo_valor_total) - (Number(objetivo.saldo_alocado_total) - saldoIncompletas)) * 100);
    if (restanteCents <= 0) return { disponivel: false, motivo: 'sem_restante' };

    const ultimoMes = hoje.getMonth() + n - 1;
    const dataFinalNova = _ultimoDiaMes(hoje.getFullYear() + Math.floor(ultimoMes / 12), ultimoMes % 12);
    const dataFinalAtual = _dataISO(incompletas.reduce((max, m) => (new Date(m.data_limite) > new Date(max.data_limite) ? m : max)).data_limite);
    const parcela = _repartir(restanteCents, n);
    return {
        disponivel:          true,
        quantidade_parcelas: n,
        parcela_nova:        _reais(parcela[0]),
        primeira_data:       _ultimoDiaMes(hoje.getFullYear(), hoje.getMonth()),
        data_final_atual:    dataFinalAtual,
        data_final_nova:     dataFinalNova,
        meses_adicionados:   Math.max(0, (Number(dataFinalNova.slice(0, 4)) - Number(dataFinalAtual.slice(0, 4))) * 12
                                 + Number(dataFinalNova.slice(5, 7)) - Number(dataFinalAtual.slice(5, 7))),
    };
}

/**
 * Diluição: inativa as metas vencidas e soma o valor delas (e os pontos) às
 * metas que ainda não venceram. Valor alvo e data final não mudam.
 */
async function diluirMetasVencidas(conn, usuarioId, objetivo) {
    const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    const { completadas, vencidas, futuras } = _classificarMetas(metas);

    if (vencidas.length === 0) {
        const err = new Error('Nenhuma meta vencida para diluir.'); err.validationError = true; throw err;
    }
    if (futuras.length === 0) {
        const err = new Error('Não há metas futuras para receber o valor. Escolha outra opção.'); err.validationError = true; throw err;
    }

    let saldoPendenteBig = 0n;
    let valorVencidoCents = 0;
    let pontosVencidos = 0;
    for (const m of vencidas) {
        saldoPendenteBig  += decimalToBigInt(String(m.saldo_alocado));
        valorVencidoCents += _cents(m.objetivo_investir);
        pontosVencidos    += Number(m.objetivo_pontos);
        await MetasEscrita.cancelarMeta(m.id, conn);
    }

    const acrescimos = _repartir(valorVencidoCents, futuras.length);
    const pontosPorMeta = Math.floor(pontosVencidos / futuras.length);
    const restoPontos   = pontosVencidos - pontosPorMeta * futuras.length;
    for (let i = 0; i < futuras.length; i++) {
        const m = futuras[i];
        await MetasEscrita.atualizarInvestirEPontos(
            m.id,
            _reais(_cents(m.objetivo_investir) + acrescimos[i]),
            Number(m.objetivo_pontos) + pontosPorMeta + (i < restoPontos ? 1 : 0),
            conn
        );
    }

    await ObjetivosEscrita.registrarRecalculo({
        usuarioId,
        objetivoId:  objetivo.objetivo_id,
        motivo:      'diluicao_meta_vencida',
        saldoNaData: String(objetivo.saldo_alocado_total),
    }, conn);

    await ObjetivosEscrita.editarObjetivo({
        objetivoId:  objetivo.objetivo_id,
        descricao:   objetivo.objetivo_descricao,
        valorTotal:  Number(objetivo.objetivo_valor_total),
        numeroTotal: completadas.length + futuras.length,
        pontosTotal: Number(objetivo.objetivo_pontos_total),
    }, conn);

    if (saldoPendenteBig > 0n) {
        const atualizadas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
        await _alocarNasMetas(conn, atualizadas.filter((m) => Number(m.objetivo_completo) !== 1), saldoPendenteBig, usuarioId, true);
    }

    const finais = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    if (finais.length > 0 && finais.every((m) => Number(m.objetivo_completo) === 1)) {
        await _concluirObjetivo(conn, usuarioId, objetivo);
    }

    await _atualizarPontosVolateis(conn, usuarioId);
    logger.info(`[ObjetivosService] Diluição de meta vencida. objetivo=${objetivo.objetivo_id}, vencidas=${vencidas.length}, valor=${_reais(valorVencidoCents)}, parcelas=${futuras.length}.`);
}

/**
 * Alongamento: refaz TODAS as metas incompletas a partir deste mês, com a
 * mesma quantidade de metas; o prazo final avança o tempo que foi perdido.
 */
async function alongarMetasVencidas(conn, usuarioId, objetivo) {
    const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC', conn);
    const incompletas = metas.filter((m) => Number(m.objetivo_completo) !== 1);
    if (incompletas.length === 0) {
        const err = new Error('Nenhuma meta em aberto para alongar.'); err.validationError = true; throw err;
    }
    await recalcularMetasObjetivo(
        conn, usuarioId, objetivo,
        Number(objetivo.objetivo_valor_total), incompletas.length, Number(objetivo.objetivo_pontos_total),
        'alongamento_meta_vencida',
        { forcarCancelamentoTotal: true, reiniciarDataAPartirDeHoje: true, descontarPendenteDoBaseline: true }
    );
}

// ===========================================================================
// PÚBLICO 4: Utilitário de geração de metas
// ===========================================================================
/**
 * Retorna o último dia do mês como string YYYY-MM-DD.
 */
function _ultimoDiaMes(year, month) {
    // new Date(year, month+1, 0) = último dia do mês (month é 0-indexed)
    const d = new Date(year, month + 1, 0);
    return d.toISOString().slice(0, 10);
}

/**
 * Gera o array de metas a partir dos parâmetros do objetivo.
 *
 * Sem aporte_inicial: distribui valor_alvo igualitariamente entre `prazo` metas.
 * Com aporte_inicial: meta 1 = aporte_inicial; metas 2..(prazo+1) = (valor_alvo - aporte_inicial) / prazo.
 * O restante fracional sempre vai para a última meta.
 * Cada meta recebe data_limite = último dia do mês correspondente.
 *
 * @param {number} valorAlvo      - Valor total do objetivo (ex: 5000)
 * @param {number} prazo          - Meses igualitários (sem aporte_inicial: total; com: após o inicial)
 * @param {number} pontosTotal    - Total de pontos do objetivo
 * @param {number} aporteInicial  - Valor da primeira parcela diferenciada (0 = desativado)
 * @param {Date}   dataInicio     - Mês de início (padrão: mês atual)
 * @returns {{ numero, valorInvestir, pontos, dataLimite }[]}
 */
function gerarMetas(valorAlvo, prazo, pontosTotal, aporteInicial = 0, dataInicio = new Date()) {
    if (prazo <= 0) throw new Error('Prazo deve ser maior que zero.');

    const anoInicio = dataInicio.getFullYear();
    const mesInicio = dataInicio.getMonth(); // 0-indexed
    const metas     = [];

    if (aporteInicial > 0) {
        // Meta 1 = aporte_inicial; metas 2..(prazo+1) distribuídas igualitariamente
        const totalMetas           = prazo + 1;
        const valorRestanteCents   = Math.round((valorAlvo - aporteInicial) * 100);
        const valorPorMetaRestante = Math.floor(valorRestanteCents / prazo);
        const restoValorRestante   = valorRestanteCents - valorPorMetaRestante * prazo;

        const pontosAporte     = Math.floor(pontosTotal / totalMetas);
        const pontosRestantes  = pontosTotal - pontosAporte;
        const pontosPorMeta    = Math.floor(pontosRestantes / prazo);
        const restoPontos      = pontosRestantes - pontosPorMeta * prazo;

        metas.push({
            numero:        1,
            valorInvestir: aporteInicial.toFixed(2),
            pontos:        pontosAporte,
            dataLimite:    _ultimoDiaMes(anoInicio, mesInicio),
        });

        for (let i = 2; i <= totalMetas; i++) {
            const idx       = i - 2; // 0-based entre as metas regulares
            const isUltima  = i === totalMetas;
            const mesOffset = mesInicio + (i - 1);
            const ano       = anoInicio + Math.floor(mesOffset / 12);
            const mes       = mesOffset % 12;
            metas.push({
                numero:        i,
                valorInvestir: ((valorPorMetaRestante + (isUltima ? restoValorRestante : 0)) / 100).toFixed(2),
                pontos:        pontosPorMeta + (idx < restoPontos ? 1 : 0),
                dataLimite:    _ultimoDiaMes(ano, mes),
            });
        }
    } else {
        const valorCentsTotal = Math.round(valorAlvo * 100);
        const valorPorMeta    = Math.floor(valorCentsTotal / prazo);
        const restoValor      = valorCentsTotal - valorPorMeta * prazo;

        const pontosPorMeta = Math.floor(pontosTotal / prazo);
        const restoPontos   = pontosTotal - pontosPorMeta * prazo;

        for (let i = 1; i <= prazo; i++) {
            const isUltima  = i === prazo;
            const mesOffset = mesInicio + (i - 1);
            const ano       = anoInicio + Math.floor(mesOffset / 12);
            const mes       = mesOffset % 12;
            metas.push({
                numero:        i,
                valorInvestir: ((valorPorMeta + (isUltima ? restoValor : 0)) / 100).toFixed(2),
                pontos:        pontosPorMeta + (i - 1 < restoPontos ? 1 : 0),
                dataLimite:    _ultimoDiaMes(ano, mes),
            });
        }
    }

    return metas;
}

// ===========================================================================
// PÚBLICO 5: Criar objetivo com aporte inicial já alocado (pós-conclusão)
// ===========================================================================
/**
 * Cria um novo objetivo já com um valor JÁ ALOCADO como aporte inicial —
 * diferente do aporte_inicial normal de gerarMetas(), que só dimensiona o
 * tamanho-alvo da meta 1 (fica pendente até um depósito de verdade chegar).
 * Aqui o dinheiro já existe (é o saldo do objetivo anterior, concluído) e
 * entra direto como saldo_alocado da(s) primeira(s) meta(s), concluindo-as
 * e concedendo pontos na hora — via o mesmo _alocarNasMetas() que qualquer
 * depósito usa, pra manter a MESMA precisão BigInt/8 casas e a MESMA regra
 * de concessão de pontos do resto do sistema.
 *
 * Usado pelo fluxo "Objetivo Concluído — Decisão" (escolha "Criar novo
 * objetivo"). `aporteInicial` PRECISA vir do chamador já validado contra o
 * saldo_alocado_total do objetivo anterior (nunca aceitar esse valor vindo
 * direto do cliente) — ver controllers/objetivos/controller_objetivo_concluido.js.
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} usuarioId
 * @param {object} params
 * @param {string} params.descricao
 * @param {number} params.valorAlvo
 * @param {number} params.prazo
 * @param {number} params.aporteInicial     - valor já confirmado (saldo do objetivo anterior)
 * @param {number} params.objetivoAnteriorId - objetivo concluído sendo resolvido
 * @returns {number} novoObjetivoId
 */
async function criarObjetivoComAporteTravado(conn, usuarioId, { descricao, valorAlvo, prazo, aporteInicial, objetivoAnteriorId }) {
    const pontosTotalNum = (aporteInicial > 0 ? prazo + 1 : prazo) * 40;

    const novoObjetivoId = await ObjetivosEscrita.criarObjetivo({
        usuarioId, descricao, numeroTotal: prazo, valorTotal: valorAlvo,
        pontosTotal: pontosTotalNum, isPatrimonio: false,
    }, conn);

    const metasGeradas = gerarMetas(valorAlvo, prazo, pontosTotalNum, aporteInicial);
    const metasCriadas = [];
    for (const m of metasGeradas) {
        const result = await MetasEscrita.criarMeta({
            usuarioId, objetivoId: novoObjetivoId, numero: m.numero,
            valorInvestir: m.valorInvestir, pontos: m.pontos, dataLimite: m.dataLimite,
        }, conn);
        // Formato mínimo que _alocarNasMetas espera (mesmos campos lidos de
        // MetasLeitura.buscarMetasAtivas — não precisa buscar de volta do
        // banco, já sabemos os valores porque acabamos de criar).
        metasCriadas.push({
            id: result.insertId,
            saldo_alocado: '0',
            objetivo_investir: m.valorInvestir,
            objetivo_pontos: m.pontos,
        });
    }

    if (aporteInicial > 0) {
        const aporteBig  = decimalToBigInt(String(aporteInicial));
        const sobraBig   = await _alocarNasMetas(conn, metasCriadas, aporteBig, usuarioId, true);
        const alocadoBig = aporteBig - sobraBig;
        await ObjetivosEscrita.atualizarSaldoTotal(novoObjetivoId, bigIntToDecimalString(alocadoBig), conn);
    }

    await ObjetivosEscrita.resolverDecisaoPosConclusao(objetivoAnteriorId, conn);

    return novoObjetivoId;
}

// ===========================================================================
// PÚBLICO 6: Sincronizar pontos de um usuário (sem transação)
// ===========================================================================
/**
 * Recalcula pontos_volateis com base no estado atual das metas,
 * atualiza carteiras.pontos_volateis e carteiras.pontos,
 * e retorna o total de pontos atualizado.
 *
 * Chamado pela rotina de manutenção de liga para garantir que
 * carteiras.pontos reflita fielmente o progresso real das metas.
 *
 * @param {number} usuarioId
 * @returns {Promise<number>} Total de pontos atualizados (pontos_permanentes + pontos_volateis)
 */
async function sincronizarPontosUsuario(usuarioId) {
    // Lê pontos_permanentes e pontos_indicacao antes de atualizar (não mudam nesta função)
    const rowAntes = await ObjetivosLeitura.buscarPontosCarteira(usuarioId);
    const permanentes = rowAntes ? Number(rowAntes.pontos_permanentes) : 0;
    const indicacao   = rowAntes ? Number(rowAntes.pontos_indicacao)   : 0;

    // Recalcula pontos_volateis com base no progresso atual das metas
    const objetivos = await ObjetivosLeitura.buscarObjetivosAtivos(usuarioId);
    let pontosVolateis = 0;

    for (const objetivo of objetivos) {
        const metas = await MetasLeitura.buscarMetasAtivas(objetivo.objetivo_id, 'ASC');
        for (const meta of metas) {
            if (Number(meta.objetivo_completo) === 1) continue;
            const investir = Number(meta.objetivo_investir);
            if (investir <= 0) continue;
            const percentual = Math.min(Number(meta.saldo_alocado) / investir * 100, 100);
            pontosVolateis += Math.floor(Number(meta.objetivo_pontos) * percentual / 100);
        }
    }

    // Persiste os valores recalculados (atualizarPontosVolateis já inclui pontos_indicacao no total)
    await ObjetivosEscrita.atualizarPontosVolateis(usuarioId, pontosVolateis);

    return permanentes + pontosVolateis + indicacao;
}

/**
 * Total de pontos de um objetivo depois de uma edição manual (prazo/alvo).
 *
 * Pontos acompanham o DINHEIRO, não a quantidade de metas:
 *   - Só prazo mudou → total igual. Esticar o prazo deixa as metas menores e
 *     o saldo pendente (realocado com pontos no recálculo) completaria mais
 *     metas sem depósito novo — era o abuso que motivou travar o total.
 *   - Alvo aumentou → soma pontos pelo valor a mais, na MESMA taxa
 *     pontos/R$ que o objetivo já tinha. Sem isso quem aumenta o alvo de
 *     verdade vê cada meta valer cada vez menos (caso real: Luan, 40 → 12).
 *   - Teto: o acréscimo nunca leva o total acima de 40 por meta (regra da
 *     criação) contando as concluídas + as novas.
 */
const PONTOS_POR_META = 40;

/**
 * O objetivo ainda está no "começo"? Nenhuma meta concluída e o saldo que
 * seria realocado (BigInt, mesma escala de decimalToBigInt) não completa nem
 * uma meta nova. Aí o recálculo não tem como dar ponto sem depósito novo —
 * o abuso depende justamente do saldo parado completando metas menores —,
 * então a edição pode seguir a regra da criação (40 por meta). Caso real:
 * Luan tinha só R$ 1,00 quando aumentou o alvo.
 */
function ehInicioDoObjetivo({ metasConcluidas, saldoPendente, parcela }) {
    return Number(metasConcluidas) === 0 && BigInt(saldoPendente) < BigInt(parcela);
}

function calcularPontosTotalEdicao({ pontosTotalAtual, valorAtual, novoValorAlvo, novoPrazo, pontosJaGanhos }) {
    const atual      = Math.max(0, Number(pontosTotalAtual) || 0);
    const valorAnt   = Number(valorAtual) || 0;
    const valorAdd   = Number(novoValorAlvo) - valorAnt;
    if (!(valorAdd > 0) || !(valorAnt > 0)) return atual;

    const acrescimo  = Math.floor(valorAdd * (atual / valorAnt));
    const teto       = Number(pontosJaGanhos || 0) + Number(novoPrazo) * PONTOS_POR_META;
    const folga      = Math.max(0, teto - atual);
    return atual + Math.min(acrescimo, folga);
}

module.exports = {
    calcularPontosTotalEdicao,
    ehInicioDoObjetivo,
    alocarSaldoEntreObjetivos,
    alocarSaldoEmObjetivo,
    deduzirSaldoObjetivos,
    recalcularMetasObjetivo,
    simularDiluicao,
    simularAlongamento,
    diluirMetasVencidas,
    alongarMetasVencidas,
    gerarMetas,
    criarObjetivoComAporteTravado,
    sincronizarPontosUsuario,
};
