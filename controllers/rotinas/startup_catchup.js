// controllers/rotinas/startup_catchup.js
// Catch-up automático: roda uma vez no startup do servidor. Se o Jinx ficou
// fora do ar durante a virada do dia (00:01) e perdeu a cadeia sequencial de
// rotinas, detecta isso (ultima_execucao de cada rotina != hoje) e roda só
// as que faltaram, na mesma ordem/lógica de controllers/rotinas/cron.js.
// Sempre avisa no Telegram (via n8n) o resultado — mesmo quando não havia
// nada pendente, pra confirmar "voltei ao ar" (ver services/infra_alerta_service.js).
//
// Uma rotina só entra no catch-up se as DUAS coisas forem verdade:
//   1. ultima_execucao NÃO é de hoje (senão rodaria de novo e pagaria em
//      dobro algo que já foi concluído antes de um restart no meio do dia);
//   2. o horário agendado dela hoje JÁ TINHA PASSADO quando o cron deste
//      processo foi registrado (CRON_REGISTRADO_EM). Se o processo subiu
//      antes do horário (ex: restart às 00:00:50), o próprio cron vai
//      disparar a rotina — rodar no catch-up também executaria duas vezes.
'use strict';

const dbPool = require('../../database/database_purg');
const logger = require('../../logger');
const { enviarAlertaInfra } = require('../../services/infra_alerta_service');
const { executarRotina, ROTINAS_SEQUENCIAIS, BASE_URL, CRON_REGISTRADO_EM } = require('./cron');
const axios = require('axios');

// Horários agendados em cron.js — manter em sincronia se mudarem lá.
const HORARIO_CADEIA      = { h: 0,  m: 1 };   // '01 00 * * *'
const HORARIO_PIX_AUTO    = { h: 7,  m: 30 };  // '30 07 * * *' (id 19)
const HORARIO_RESUMO_SEM  = { h: 8,  m: 0 };   // '00 08 * * 0'  (id 17)
const HORARIO_RESET_STATUS = { h: 23, m: 58 }; // '58 23 * * *'  (id 14, véspera da cadeia)

function horarioDoDia(agora, { h, m }, diasOffset = 0) {
    const d = new Date(agora);
    d.setDate(d.getDate() + diasOffset);
    d.setHours(h, m, 0, 0);
    return d;
}

function rodouDesde(row, momento) {
    return !!(row && row.ultima_execucao && new Date(row.ultima_execucao) >= momento);
}

/**
 * Decisão pura (sem banco, sem relógio global) do que o catch-up deve rodar
 * — exportada pra teste (__tests__/startup_catchup.test.js).
 * @param {object} p
 * @param {object} p.estadoAtual  - { [rotinaId]: { ultima_execucao } }
 * @param {Date}   p.registradoEm - quando os cron.schedule deste processo foram registrados
 * @param {Date}   p.agora
 */
function calcularPendentes({ estadoAtual, registradoEm, agora }) {
    const inicioDeHoje = horarioDoDia(agora, { h: 0, m: 0 });
    const rodouHoje = (row) => rodouDesde(row, inicioDeHoje);
    // true = o cron deste processo NÃO vai mais disparar esse horário hoje
    // (já tinha passado quando foi registrado) -> é responsabilidade do catch-up.
    const cronJaPerdeu = (horario) => registradoEm > horarioDoDia(agora, horario);

    const pendentesCadeia = cronJaPerdeu(HORARIO_CADEIA)
        ? ROTINAS_SEQUENCIAIS.filter(r => !rodouHoje(estadoAtual[r.id]))
        : [];
    // id 14 (reset de status às 23:58 da VÉSPERA) só faz sentido antes de
    // uma cadeia inteira que ainda não rodou — se parte da cadeia já rodou
    // hoje, resetar o status apagaria o "Sucesso" dessas. E conta como feito
    // se rodou a partir das 23:58 de ontem (não "hoje", senão todo restart
    // durante o dia rodava ela de novo).
    const cadeiaInteiraPendente = pendentesCadeia.length === ROTINAS_SEQUENCIAIS.length;
    const pendente14 = cadeiaInteiraPendente && !rodouDesde(estadoAtual[14], horarioDoDia(agora, HORARIO_RESET_STATUS, -1));
    const pendente19 = cronJaPerdeu(HORARIO_PIX_AUTO) && !rodouHoje(estadoAtual[19]);
    const pendente17 = agora.getDay() === 0 && cronJaPerdeu(HORARIO_RESUMO_SEM) && !rodouHoje(estadoAtual[17]);

    return { pendente14, pendentesCadeia, pendente19, pendente17 };
}

async function buscarUltimaExecucaoPorId(ids) {
    const [rows] = await dbPool.promise().query(
        `SELECT id, descricao, ultima_execucao FROM rotinas WHERE id IN (?)`,
        [ids]
    );
    const mapa = {};
    for (const r of rows) mapa[r.id] = r;
    return mapa;
}

// Impede dois catch-ups ao mesmo tempo (startup e verificação horária, ou
// duas verificações) — rodariam as mesmas rotinas duas vezes.
let catchupEmAndamento = false;

/**
 * @param {object} [opcoes]
 * @param {'startup'|'verificacao'} [opcoes.origem='startup']
 *   'startup': roda uma vez ao subir o servidor; considera perdido só o que já
 *   tinha passado quando o cron deste processo foi registrado; sempre avisa
 *   "voltou ao ar".
 *   'verificacao': rede de segurança de hora em hora (cron.js) — considera
 *   perdido tudo cujo horário já passou hoje e não rodou (o cron deveria ter
 *   disparado e não disparou); só avisa se encontrou e rodou algo.
 */
async function verificarERodarRotinasPendentes({ origem = 'startup' } = {}) {
    const resultados = [];
    const ehVerificacao = origem === 'verificacao';
    const titulo = ehVerificacao
        ? '🟠 *Rotinas diárias não tinham rodado* — a verificação de hora em hora executou agora.'
        : '🟢 *Jinx voltou ao ar.*';

    if (catchupEmAndamento) {
        logger.info(`[StartupCatchup] (${origem}) catch-up já em andamento — ignorando.`);
        return { rodou: false, resultados: [] };
    }
    catchupEmAndamento = true;

    try {
        const idsChecar = [14, ...ROTINAS_SEQUENCIAIS.map(r => r.id), 19, 17];
        const estadoAtual = await buscarUltimaExecucaoPorId(idsChecar);

        const agora = new Date();
        const { pendente14, pendentesCadeia, pendente19, pendente17 } = calcularPendentes({
            estadoAtual,
            registradoEm: ehVerificacao ? agora : CRON_REGISTRADO_EM,
            agora,
        });

        const nadaPendente = !pendente14 && pendentesCadeia.length === 0 && !pendente19 && !pendente17;

        if (nadaPendente) {
            logger.info(`[StartupCatchup] (${origem}) Nenhuma rotina diária pendente — tudo já rodou hoje.`);
            if (!ehVerificacao) {
                await enviarAlertaInfra('🟢 *Jinx voltou ao ar.*\nRotinas da madrugada já estavam em dia — nada pendente.');
            }
            return { rodou: false, resultados: [] };
        }

        logger.info(`[StartupCatchup] (${origem}) Rotinas pendentes detectadas — iniciando catch-up automático.`);

        if (pendente14) {
            try {
                const r = await axios.get(`${BASE_URL}/api/rotinas/manutencao-update-status-execucao-pendente`);
                const ok = r.data.message === 'Rotinas executadas com sucesso';
                if (ok) {
                    await axios.post(`${BASE_URL}/api/rotinas/14/manutencao-status-execucao-sucesso`);
                } else {
                    await axios.put(`${BASE_URL}/api/rotinas/14/manutencao-status-execucao-falha`);
                }
                await axios.put(`${BASE_URL}/api/rotinas/14/manutencao-atualizar-ultima-execucao`);
                resultados.push({ nome: '[Manutenção] Status execução -> Pendente', ok });
            } catch (error) {
                logger.error('[StartupCatchup] Erro na rotina 14:', error.message);
                resultados.push({ nome: '[Manutenção] Status execução -> Pendente', ok: false });
            }
        }

        for (const rotina of pendentesCadeia) {
            const ok = await executarRotina(rotina);
            resultados.push({ nome: rotina.nome, ok });
        }

        if (pendente19) {
            const ok = await executarRotina({ id: 19, nome: '[PixAuto] Criar cobranças do dia', method: 'post', url: `${BASE_URL}/api/rotinas/pix-automatico-criar-cobrancas` });
            resultados.push({ nome: '[PixAuto] Criar cobranças do dia', ok });
        }

        if (pendente17) {
            const ok = await executarRotina({ id: 17, nome: '[Nami] Resumo semanal', method: 'post', url: `${BASE_URL}/api/rotinas/nami-resumo-semanal` });
            resultados.push({ nome: '[Nami] Resumo semanal', ok });
        }

        // Teste pós-execução: confere no banco que o que devia ter rodado de
        // fato gravou ultima_execucao de hoje — não confia só no retorno OK
        // de cada chamada.
        const idsConferir = [
            ...(pendente14 ? [14] : []),
            ...pendentesCadeia.map(r => r.id),
            ...(pendente19 ? [19] : []),
            ...(pendente17 ? [17] : []),
        ];
        const estadoFinal = await buscarUltimaExecucaoPorId(idsConferir);
        const inicioDeHoje = new Date(); inicioDeHoje.setHours(0, 0, 0, 0);
        const naoConfirmadas = idsConferir.filter(id => !rodouDesde(estadoFinal[id], inicioDeHoje));

        const falhas = resultados.filter(r => !r.ok);
        const totalOk = resultados.length - falhas.length;

        let msg = `${titulo}\nRotinas da madrugada estavam pendentes — catch-up automático executado.\n\n✅ ${totalOk}/${resultados.length} com sucesso.`;
        if (falhas.length > 0) {
            msg += `\n\n⚠️ *Falharam:*\n` + falhas.map(f => `• ${f.nome}`).join('\n');
        }
        if (naoConfirmadas.length > 0) {
            msg += `\n\n🔎 *Não confirmadas no banco após execução* (checar manualmente): ${naoConfirmadas.join(', ')}`;
        }

        await enviarAlertaInfra(msg);
        logger.info(`[StartupCatchup] (${origem}) Catch-up concluído: ${totalOk}/${resultados.length} ok.`);

        return { rodou: true, resultados };
    } catch (error) {
        logger.error(`[StartupCatchup] (${origem}) Erro inesperado no catch-up automático:`, { message: error.message, stack: error.stack });
        await enviarAlertaInfra(`${titulo}\n⚠️ Erro ao checar/rodar rotinas pendentes automaticamente: ${error.message}\nVerificar manualmente.`);
        return { rodou: false, resultados: [], erro: error.message };
    } finally {
        catchupEmAndamento = false;
    }
}

// Rede de segurança de hora em hora (agendada em cron.js). Não roda enquanto
// a cadeia das 00:01 está em execução (veria rotinas "pendentes" que estão
// prestes a rodar e executaria em dobro).
async function verificacaoPeriodica() {
    const { cadeiaEstaEmExecucao } = require('./cron');
    if (cadeiaEstaEmExecucao()) {
        logger.info('[StartupCatchup] (verificacao) cadeia das 00:01 em execução — pulando.');
        return { rodou: false, resultados: [] };
    }
    return verificarERodarRotinasPendentes({ origem: 'verificacao' });
}

module.exports = { verificarERodarRotinasPendentes, verificacaoPeriodica, calcularPendentes };
