// services/pix_automatico_service.js
// Pix Automático (Efí): o usuário autoriza UMA vez, por objetivo, e a Purg cobra
// todo mês o valor INTEGRAL da meta daquele mês, no dia que ele escolheu.
//
// Regras de produto (decididas com o dono do produto, 2026-09-20):
//   • uma recorrência viva por objetivo (garantido também por UNIQUE no banco);
//   • só para parcela ACIMA de R$ 50,00;
//   • dia de pagamento: 01, 10, 15 ou 20 (a cobrança da meta do mês M vence no
//     dia escolhido de M — as 3 retentativas em 7 dias ainda caem antes do
//     último dia do mês, prazo da meta);
//   • valor cobrado = objetivo_investir da meta do mês, sempre cheio (depósito
//     por fora e rendimento NÃO reduzem: são "aceleradores");
//   • se a parcela cair a R$ 50,00 ou menos a recorrência fica INATIVA;
//   • se já passou o dia no mês corrente, a 1ª cobrança é no mês seguinte.
//
// Segurança / robustez:
//   • NUNCA confia no corpo do webhook: sempre reconsulta a Efí antes de agir;
//   • idempotência: UNIQUE(recorrencia_id, ciclo), UNIQUE(txid), txid nosso
//     (PUT idempotente na Efí) e transições de status com trava otimista;
//   • crédito 100% atômico (depósito + carteira + alocação + taxa Lulu + status);
//   • divergência de valor ou de CPF NUNCA credita sozinha: vira alerta;
//   • cada passo grava evento de auditoria (pix_automatico_eventos) e, em erro,
//     abre ticket no sistema de erros.

'use strict';

const logger = require('../logger');
const { withTransaction } = require('../database/transaction');
const Model = require('../models/pix_automatico/model_pix_automatico');
const Efi   = require('./efi_pix_automatico');
const { alocarSaldoEmObjetivo } = require('./objetivos_service');
const { sincronizarLigaUsuario } = require('./liga_service');
const { enviarPushTemplate, enviarPushDepositoConfirmado } = require('./push_service');
const { formatarValorReais } = require('./formatacao_service');
const { registrarErro } = require('./erros_service');
const UpdateAssinaturaClienteModel = require('../models/assinaturas/model_update_assinatura_cliente');
const LuluConfigBuscarModel        = require('../models/lulu/model_lulu_config_buscar');

const DIAS_VALIDOS       = [1, 10, 15, 20];
const PARCELA_MINIMA     = 50;       // parcela precisa ser ACIMA disso
const FATOR_TETO         = 1.5;      // limite sugerido ao usuário no banco
const ANTECEDENCIA_MIN   = 2;        // regra do BCB: cobrança criada entre 10 e 2 dias antes
const ANTECEDENCIA_MAX   = 10;
const FOLGA_PRIMEIRA_DATA = 7;       // 1ª cobrança: pelo menos 7 dias depois do pedido
const PENDENTE_EXPIRA_HORAS = 72;    // autorização não concluída em 3 dias é descartada

// ─── Utilitários ─────────────────────────────────────────────────────────────
class PixAutoErro extends Error {
    // `extras` vai junto na resposta JSON (ex: campos_faltando no cadastro incompleto).
    constructor(codigo, mensagem, status = 400, extras = null) {
        super(mensagem); this.codigo = codigo; this.status = status; this.regraNegocio = true; this.extras = extras;
    }
}

// Tudo que o cadastro precisa ter pro débito automático funcionar: CPF e nome
// pra recorrência, e e-mail + endereço completo pro bloco `devedor` que a Efí
// exige em CADA cobrança mensal (ver montarDevedor). Antes só CPF e nome eram
// conferidos na autorização — o cliente autorizava sem endereço e a primeira
// cobrança falhava em silêncio dias depois (caso do usuário 8, 22/10/2026).
// `campo` é o nome da coluna em users (o front usa pra levar o cliente ao
// campo certo); `rotulo` é o texto pra mostrar.
function camposFaltandoParaPixAuto(u) {
    const vazio = (v) => v === null || v === undefined || String(v).trim() === '';
    const faltando = [];
    if (!cpfValido(u.cpf))                                       faltando.push({ campo: 'cpf', rotulo: 'CPF' });
    if (vazio(u.nome_completo))                                  faltando.push({ campo: 'nome_completo', rotulo: 'nome completo' });
    if (vazio(u.email))                                          faltando.push({ campo: 'email', rotulo: 'e-mail' });
    if (String(u.cep || '').replace(/\D/g, '').length !== 8)     faltando.push({ campo: 'cep', rotulo: 'CEP' });
    if (vazio(u.logradouro))                                     faltando.push({ campo: 'logradouro', rotulo: 'rua' });
    if (vazio(u.numero_da_rua))                                  faltando.push({ campo: 'numero_da_rua', rotulo: 'número' });
    if (vazio(u.bairro))                                         faltando.push({ campo: 'bairro', rotulo: 'bairro' });
    if (vazio(u.cidade))                                         faltando.push({ campo: 'cidade', rotulo: 'cidade' });
    if (String(u.estado || '').trim().length !== 2)              faltando.push({ campo: 'estado', rotulo: 'estado' });
    return faltando;
}

// "CEP", "CEP e rua", "CEP, rua e número"
function juntarRotulos(lista) {
    const r = lista.map((f) => f.rotulo);
    return r.length <= 1 ? (r[0] || '') : `${r.slice(0, -1).join(', ')} e ${r[r.length - 1]}`;
}

function ativo() { return process.env.PIX_AUTOMATICO_ATIVO === 'true'; }
function exigirAtivo() {
    if (!ativo()) throw new PixAutoErro('indisponivel', 'O débito automático ainda não está disponível.', 503);
}

const dois = (n) => String(n).padStart(2, '0');
const isoData = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const somaDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const inicioDoDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dinheiro = (v) => Number(v).toFixed(2);
// Colunas DATE do MySQL chegam como Date; normaliza para 'YYYY-MM-DD'.
const dataStr = (v) => (v instanceof Date ? isoData(v) : String(v).slice(0, 10));

function cpfSomenteDigitos(cpf) { return String(cpf || '').replace(/\D/g, ''); }
function mascararCpf(cpf) { const c = cpfSomenteDigitos(cpf); return c.length === 11 ? `***.${c.slice(3, 6)}.***-**` : '***'; }

function cpfValido(cpf) {
    const c = cpfSomenteDigitos(cpf);
    if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    for (const t of [9, 10]) {
        let soma = 0;
        for (let i = 0; i < t; i++) soma += Number(c[i]) * (t + 1 - i);
        const dv = ((soma * 10) % 11) % 10;
        if (dv !== Number(c[t])) return false;
    }
    return true;
}

async function evento(dados) { await Model.registrarEvento(dados); }

// Erro grave: auditoria + ticket no sistema de erros (nunca lança).
async function alertar(rota, mensagem, { usuarioId = null, recorrenciaId = null, cobrancaId = null, contexto = null } = {}) {
    logger.error(`[PixAuto] ${mensagem}`, { rota, usuarioId, recorrenciaId, cobrancaId });
    await evento({ recorrenciaId, cobrancaId, usuarioId, origem: 'sistema', tipo: 'alerta', nivel: 'error', detalhe: `${rota}: ${mensagem}` });
    try {
        await registrarErro({ mensagemErro: `[PixAuto] ${mensagem}`, rota: `pix_automatico:${rota}`, usuarioId, contexto: { recorrenciaId, cobrancaId, ...(contexto || {}) } });
    } catch (e) {
        logger.error('[PixAuto] Falha ao abrir ticket de erro', { erro: e.message });
    }
}

async function pushSeguro(tipo, variaveis, usuarioId) {
    try { await enviarPushTemplate(tipo, variaveis, { usuario_id: usuarioId }); }
    catch (e) { logger.error(`[PixAuto] Falha no push ${tipo}`, { usuarioId, erro: e.message }); }
}

// ─── Regras de elegibilidade ─────────────────────────────────────────────────
/** Meta em aberto mais antiga do objetivo (a "parcela atual"). */
async function parcelaAtual(objetivoId) {
    const metas = await Model.metasAtivas(objetivoId);
    const aberta = metas.find((m) => Number(m.objetivo_completo) !== 1);
    return aberta ? Number(aberta.objetivo_investir) : null;
}

/**
 * Data da 1ª cobrança: primeira ocorrência de `dia` pelo menos FOLGA dias
 * depois de hoje. Se já passou o dia, cai no mês seguinte.
 */
function primeiraDataCobranca(dia, hoje = new Date()) {
    const minimo = inicioDoDia(somaDias(hoje, FOLGA_PRIMEIRA_DATA));
    let candidata = new Date(hoje.getFullYear(), hoje.getMonth(), dia);
    if (candidata < minimo) candidata = new Date(hoje.getFullYear(), hoje.getMonth() + 1, dia);
    return isoData(candidata);
}

async function elegibilidade(usuarioId, objetivoId) {
    const objetivo = await Model.buscarObjetivoDoUsuario(usuarioId, objetivoId);
    if (!objetivo || !objetivo.status_ativo) return { elegivel: false, motivo: 'objetivo_indisponivel' };
    if (Number(objetivo.objetivo_completo) === 1) return { elegivel: false, motivo: 'objetivo_concluido' };
    const parcela = await parcelaAtual(objetivoId);
    if (parcela == null) return { elegivel: false, motivo: 'sem_meta_aberta' };
    const viva = await Model.buscarRecorrenciaViva(objetivoId);
    return {
        elegivel: parcela > PARCELA_MINIMA,
        motivo: parcela > PARCELA_MINIMA ? null : 'parcela_abaixo_do_minimo',
        parcela, parcela_minima: PARCELA_MINIMA,
        teto_sugerido: dinheiro(parcela * FATOR_TETO),
        recorrencia: viva ? { id: viva.id, status: viva.status, dia_pagamento: viva.dia_pagamento } : null,
    };
}

// ─── Autorização (usuário) ───────────────────────────────────────────────────
async function iniciarAutorizacao(usuarioId, objetivoId, dia) {
    exigirAtivo();
    if (!DIAS_VALIDOS.includes(Number(dia))) throw new PixAutoErro('dia_invalido', 'Escolha o dia 01, 10, 15 ou 20.');
    dia = Number(dia);

    const eleg = await elegibilidade(usuarioId, objetivoId);
    if (!eleg.elegivel) {
        const msgs = {
            objetivo_indisponivel: 'Objetivo não encontrado.',
            objetivo_concluido: 'Este objetivo já foi concluído.',
            sem_meta_aberta: 'Este objetivo não tem parcelas em aberto.',
            parcela_abaixo_do_minimo: `O débito automático é para parcelas acima de R$ ${PARCELA_MINIMA},00.`,
        };
        throw new PixAutoErro(eleg.motivo, msgs[eleg.motivo] || 'Objetivo não elegível.', eleg.motivo === 'objetivo_indisponivel' ? 404 : 400);
    }

    const usuario = await Model.buscarUsuario(usuarioId);
    if (!usuario || !usuario.status_ativo) throw new PixAutoErro('usuario_indisponivel', 'Usuário não encontrado.', 404);
    const faltando = camposFaltandoParaPixAuto(usuario);
    if (faltando.length) {
        throw new PixAutoErro(
            'cadastro_incompleto',
            `Para ativar o débito automático, complete no seu perfil: ${juntarRotulos(faltando)}.`,
            422,
            { campos_faltando: faltando }
        );
    }

    const existente = await Model.buscarRecorrenciaViva(objetivoId);
    if (existente) {
        if (existente.status === 'ATIVA') throw new PixAutoErro('ja_ativa', 'Este objetivo já tem débito automático ativo.', 409);
        // PENDENTE: descarta a anterior (no banco e na Efí) para gerar uma nova.
        await cancelarNaEfiSeguro(existente, 'substituida_por_nova_autorizacao');
        await Model.transicionarRecorrencia(existente.id, 'PENDENTE', 'CANCELADA', 'substituida_por_nova_autorizacao');
        await evento({ recorrenciaId: existente.id, usuarioId, origem: 'usuario', tipo: 'autorizacao_substituida' });
    }

    const dataInicial = primeiraDataCobranca(dia);
    const contrato = `PURG${objetivoId}X${Date.now().toString(36)}`.toUpperCase().slice(0, 35);

    let recId;
    try {
        recId = await Model.inserirRecorrencia({ usuarioId, objetivoId, dia, contrato, valorReferencia: dinheiro(eleg.parcela), dataInicial });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw new PixAutoErro('ja_ativa', 'Já existe um débito automático em andamento para este objetivo.', 409);
        throw e;
    }
    await evento({ recorrenciaId: recId, usuarioId, origem: 'usuario', tipo: 'autorizacao_iniciada', detalhe: { objetivoId, dia, dataInicial, parcela: eleg.parcela, cpf: mascararCpf(usuario.cpf) } });

    try {
        const loc = await Efi.criarLocalizacao();
        const rec = await Efi.criarRecorrencia({
            contrato,
            cpf: cpfSomenteDigitos(usuario.cpf),
            nome: String(usuario.nome_completo).slice(0, 140),
            objeto: 'Aporte mensal Purg',
            dataInicial,
            valorMinimo: dinheiro(PARCELA_MINIMA + 0.01),
            locId: loc.id,
        });
        const detalhe = await Efi.detalharRecorrencia(rec.idRec);
        const copiaECola = detalhe?.dadosQR?.pixCopiaECola;
        if (!copiaECola) throw new Error('A Efí não devolveu o código de autorização (dadosQR.pixCopiaECola).');
        await Model.definirDadosEfi(recId, { idRec: rec.idRec, locId: loc.id, copiaECola });
        await evento({ recorrenciaId: recId, usuarioId, origem: 'efi', tipo: 'recorrencia_criada', detalhe: { idRec: rec.idRec, locId: loc.id, status: rec.status } });
        return {
            id: recId, status: 'PENDENTE', dia_pagamento: dia, data_inicial: dataInicial,
            pix_copia_e_cola: copiaECola, valor_parcela: dinheiro(eleg.parcela), teto_sugerido: eleg.teto_sugerido,
        };
    } catch (e) {
        await Model.transicionarRecorrencia(recId, 'PENDENTE', 'CANCELADA', 'erro_ao_criar_na_efi');
        await alertar('iniciarAutorizacao', `Falha ao criar recorrência na Efí: ${e.message}`, { usuarioId, recorrenciaId: recId });
        throw new PixAutoErro('erro_efi', 'Não foi possível gerar o código agora. Tente novamente em instantes.', 502);
    }
}

async function cancelarNaEfiSeguro(rec, motivo) {
    if (!rec.id_rec) return;
    try {
        await Efi.cancelarRecorrencia(rec.id_rec);
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'efi', tipo: 'recorrencia_cancelada_na_efi', detalhe: motivo });
    } catch (e) {
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'efi', tipo: 'cancelamento_efi_falhou', nivel: 'warn', detalhe: e.message });
    }
}

/** Cancela cobranças ainda abertas de uma recorrência (na Efí e no banco). */
async function cancelarCobrancasAbertas(rec, motivo) {
    const abertas = (await Model.listarCobrancasAbertas(1000)).filter((c) => c.recorrencia_id === rec.id);
    for (const c of abertas) {
        try { await Efi.cancelarCobranca(c.txid); } catch (e) {
            await evento({ recorrenciaId: rec.id, cobrancaId: c.id, usuarioId: rec.usuario_id, origem: 'efi', tipo: 'cancelamento_cobranca_falhou', nivel: 'warn', detalhe: e.message });
        }
        await Model.transicionarCobranca(c.id, ['CRIANDO', 'ATIVA'], 'CANCELADA', { motivo });
        await evento({ recorrenciaId: rec.id, cobrancaId: c.id, usuarioId: rec.usuario_id, origem: 'sistema', tipo: 'cobranca_cancelada', detalhe: motivo });
    }
}

async function cancelarPeloUsuario(usuarioId, recorrenciaId) {
    const rec = await Model.buscarRecorrencia(recorrenciaId);
    if (!rec || rec.usuario_id !== usuarioId) throw new PixAutoErro('nao_encontrada', 'Débito automático não encontrado.', 404);
    if (!['PENDENTE', 'ATIVA'].includes(rec.status)) throw new PixAutoErro('ja_encerrada', 'Este débito automático já está desativado.', 409);
    await cancelarNaEfiSeguro(rec, 'cancelada_pelo_usuario');
    await cancelarCobrancasAbertas(rec, 'recorrencia_cancelada_pelo_usuario');
    await Model.transicionarRecorrencia(rec.id, rec.status, 'CANCELADA', 'cancelada_pelo_usuario');
    await evento({ recorrenciaId: rec.id, usuarioId, origem: 'usuario', tipo: 'recorrencia_cancelada' });
    return { success: true };
}

// ─── Sincronização de recorrências (webhook + cron) ─────────────────────────
async function nomeDoObjetivo(objetivoId) {
    const o = await Model.buscarObjetivo(objetivoId);
    return o?.objetivo_descricao || 'seu objetivo';
}

async function sincronizarRecorrencia(rec, origem) {
    if (!rec.id_rec) return;
    let d;
    try { d = await Efi.detalharRecorrencia(rec.id_rec); }
    catch (e) { await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'efi', tipo: 'consulta_recorrencia_falhou', nivel: 'warn', detalhe: e.message }); return; }

    const st = d.status;
    await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem, tipo: 'recorrencia_consultada', detalhe: { statusEfi: st, statusLocal: rec.status } });

    if (st === 'APROVADA' && rec.status === 'PENDENTE') {
        // Trava de segurança: quem autorizou precisa ser o titular do cadastro.
        const usuario = await Model.buscarUsuario(rec.usuario_id);
        const cpfEfi = cpfSomenteDigitos(d?.vinculo?.devedor?.cpf);
        if (cpfEfi && cpfEfi !== cpfSomenteDigitos(usuario?.cpf)) {
            await cancelarNaEfiSeguro(rec, 'cpf_divergente');
            await Model.transicionarRecorrencia(rec.id, 'PENDENTE', 'CANCELADA', 'cpf_divergente');
            await alertar('sincronizarRecorrencia', 'CPF da autorização diverge do cadastro — recorrência cancelada', { usuarioId: rec.usuario_id, recorrenciaId: rec.id });
            return;
        }
        if (await Model.transicionarRecorrencia(rec.id, 'PENDENTE', 'ATIVA')) {
            await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem, tipo: 'recorrencia_ativada' });
            await pushSeguro('pix_auto_ativado', { objetivo: await nomeDoObjetivo(rec.objetivo_id), dia: dois(rec.dia_pagamento) }, rec.usuario_id);
        }
        return;
    }

    const encerramentos = { REJEITADA: 'REJEITADA', EXPIRADA: 'EXPIRADA', CANCELADA: 'CANCELADA' };
    if (encerramentos[st] && ['PENDENTE', 'ATIVA'].includes(rec.status)) {
        const motivo = d?.encerramento?.cancelamento?.descricao || d?.encerramento?.rejeicao?.descricao || `efi_${st.toLowerCase()}`;
        if (await Model.transicionarRecorrencia(rec.id, rec.status, encerramentos[st], motivo)) {
            await cancelarCobrancasAbertas(rec, `recorrencia_${st.toLowerCase()}`);
            await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem, tipo: `recorrencia_${st.toLowerCase()}`, nivel: st === 'CANCELADA' && rec.status === 'ATIVA' ? 'warn' : 'info', detalhe: motivo });
            if (rec.status === 'ATIVA') {
                await pushSeguro('pix_auto_cancelado', { objetivo: await nomeDoObjetivo(rec.objetivo_id), motivo: 'Você pode reativar quando quiser.' }, rec.usuario_id);
            }
        }
        return;
    }

    if (!['CRIADA', 'APROVADA', 'REJEITADA', 'EXPIRADA', 'CANCELADA'].includes(st)) {
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem, tipo: 'status_recorrencia_desconhecido', nivel: 'warn', detalhe: st });
    }
}

// ─── Cobrança mensal (cron) ──────────────────────────────────────────────────
function txidDaCobranca(recId, ciclo) {
    // 26–35 caracteres alfanuméricos (regra do txid Pix) e determinístico.
    return `PURGAUTO${String(recId).padStart(8, '0')}${ciclo.replace(/-/g, '')}`.slice(0, 35).padEnd(26, '0');
}

/** Próxima data de vencimento dentro da janela 10..2 dias, ou null. */
function vencimentoNaJanela(dia, hoje = new Date()) {
    const base = inicioDoDia(hoje);
    for (const deslocMes of [0, 1]) {
        const cand = new Date(base.getFullYear(), base.getMonth() + deslocMes, dia);
        const dias = Math.round((cand - base) / 86400000);
        if (dias >= ANTECEDENCIA_MIN && dias <= ANTECEDENCIA_MAX) return cand;
    }
    return null;
}

/** Bloco `devedor` exigido pela Efí na cobrança. null se faltar algum campo obrigatório. */
function montarDevedor(u) {
    if (!u) return null;
    const cep = String(u.cep || '').replace(/\D/g, '');
    const uf = String(u.estado || '').trim().toUpperCase();
    const cidade = String(u.cidade || '').trim();
    const email = String(u.email || '').trim();
    const logradouro = [u.logradouro, u.numero_da_rua, u.bairro].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    if (cep.length !== 8 || uf.length !== 2 || !cidade || !email || !logradouro) return null;
    return { cep, cidade, email: email.slice(0, 77), logradouro: logradouro.slice(0, 200), uf };
}

async function criarCobrancaDoCiclo(rec, hoje = new Date()) {
    const venc = vencimentoNaJanela(rec.dia_pagamento, hoje);
    if (!venc) return 'fora_da_janela';
    if (isoData(venc) < dataStr(rec.data_inicial)) return 'antes_do_inicio';

    const objetivo = await Model.buscarObjetivo(rec.objetivo_id);
    if (!objetivo || !objetivo.status_ativo || Number(objetivo.objetivo_completo) === 1) {
        await encerrarPorObjetivo(rec, 'objetivo_concluido_ou_inativo');
        return 'objetivo_encerrado';
    }

    const ciclo = `${venc.getFullYear()}-${dois(venc.getMonth() + 1)}-01`;
    const metas = await Model.metasAtivas(rec.objetivo_id);
    const meta = metas.find((m) => {
        const d = new Date(m.data_limite);
        return d.getFullYear() === venc.getFullYear() && d.getMonth() === venc.getMonth();
    });
    if (!meta) {
        if (!metas.some((m) => Number(m.objetivo_completo) !== 1)) { await encerrarPorObjetivo(rec, 'sem_metas_em_aberto'); return 'objetivo_encerrado'; }
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'ciclo_sem_meta', detalhe: { ciclo } });
        return 'sem_meta_no_mes';
    }

    const valor = Number(meta.objetivo_investir);
    if (!(valor > PARCELA_MINIMA)) {
        await inativarPorParcela(rec, valor);
        return 'parcela_abaixo_do_minimo';
    }

    const txid = txidDaCobranca(rec.id, ciclo);
    const existente = await Model.buscarCobrancaDoCiclo(rec.id, ciclo);
    if (existente && !['CRIANDO', 'ERRO_CRIACAO'].includes(existente.status)) return 'ja_existe';

    // Linha nova, ou reaproveita uma que ficou presa/falhou (o PUT na Efí é idempotente pelo txid).
    const cobrId = existente ? existente.id : await Model.inserirCobranca({
        recorrenciaId: rec.id, usuarioId: rec.usuario_id, objetivoId: rec.objetivo_id, metaId: meta.id,
        ciclo, txid, valor: dinheiro(valor), dataVencimento: isoData(venc),
    });
    if (!cobrId) return 'ja_existe';

    const usuario = await Model.buscarUsuario(rec.usuario_id);
    const devedor = montarDevedor(usuario);
    if (!devedor) {
        await Model.transicionarCobranca(cobrId, ['CRIANDO', 'ERRO_CRIACAO'], 'ERRO_CRIACAO', { motivo: 'cadastro sem e-mail/endereço completo (devedor)' });
        await alertar('criarCobrancaDoCiclo', 'Cliente sem e-mail ou endereço completo no cadastro — cobrança não criada', { usuarioId: rec.usuario_id, recorrenciaId: rec.id, cobrancaId: cobrId });
        return 'cadastro_incompleto';
    }

    try {
        await Efi.criarCobranca({
            txid, idRec: rec.id_rec, valor: dinheiro(valor), dataVencimento: isoData(venc),
            infoAdicional: `Aporte mensal Purg - ${objetivo.objetivo_descricao}`.slice(0, 140),
            devedor,
        });
        await Model.transicionarCobranca(cobrId, ['CRIANDO', 'ERRO_CRIACAO'], 'ATIVA');
        await evento({ recorrenciaId: rec.id, cobrancaId: cobrId, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'cobranca_criada', detalhe: { txid, valor: dinheiro(valor), vencimento: isoData(venc), ciclo, tentativaAnterior: !!existente } });
        await pushSeguro('pix_auto_cobranca', { valor: formatarValorReais(valor), objetivo: objetivo.objetivo_descricao, data: `${dois(venc.getDate())}/${dois(venc.getMonth() + 1)}` }, rec.usuario_id);
        return 'criada';
    } catch (e) {
        // "txid já em uso": a cobrança JÁ existe na Efí (criada numa tentativa anterior que teve o
        // sucesso perdido por algum motivo — rede, bug já corrigido, etc.) — confirma com a própria Efí
        // e corrige pra ATIVA, em vez de deixar presa em ERRO_CRIACAO tentando recriar pra sempre.
        if (/txid.*em uso/i.test(e.message)) {
            try {
                const d = await Efi.detalharCobranca(txid);
                const a = analisarCobranca(d);
                if (!a.pago && !a.falhou) {
                    await Model.transicionarCobranca(cobrId, ['CRIANDO', 'ERRO_CRIACAO'], 'ATIVA', { statusEfi: a.statusEfi, tentativas: a.tentativas });
                    await evento({ recorrenciaId: rec.id, cobrancaId: cobrId, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'cobranca_corrigida_para_ativa', detalhe: { txid, statusEfi: a.statusEfi } });
                    return 'corrigida';
                }
                if (a.pago) {
                    const cobrAtual = await Model.buscarCobrancaPorTxid(txid);
                    if (cobrAtual) await creditarCobranca(cobrAtual, a, 'cron');
                    return 'corrigida';
                }
            } catch (e2) { /* segue pro fluxo de erro normal abaixo */ }
        }
        // Fica em ERRO_CRIACAO; o próximo cron (ainda dentro da janela) tenta de novo.
        await Model.transicionarCobranca(cobrId, ['CRIANDO', 'ERRO_CRIACAO'], 'ERRO_CRIACAO', { motivo: e.message });
        await alertar('criarCobrancaDoCiclo', `Falha ao criar cobrança na Efí: ${e.message}`, { usuarioId: rec.usuario_id, recorrenciaId: rec.id, cobrancaId: cobrId });
        return 'erro';
    }
}

async function encerrarPorObjetivo(rec, motivo) {
    await cancelarNaEfiSeguro(rec, motivo);
    if (await Model.transicionarRecorrencia(rec.id, rec.status, 'CANCELADA', motivo)) {
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'recorrencia_encerrada', detalhe: motivo });
    }
}

async function inativarPorParcela(rec, valor) {
    await cancelarNaEfiSeguro(rec, 'parcela_abaixo_do_minimo');
    if (await Model.transicionarRecorrencia(rec.id, rec.status, 'INATIVA', 'parcela_abaixo_do_minimo')) {
        await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'recorrencia_inativada_parcela', nivel: 'warn', detalhe: { valor } });
        await pushSeguro('pix_auto_cancelado', {
            objetivo: await nomeDoObjetivo(rec.objetivo_id),
            motivo: `A parcela ficou em R$ ${dinheiro(valor).replace('.', ',')}, abaixo do mínimo de R$ 50,00 para o débito automático.`,
        }, rec.usuario_id);
    }
}

/** Rotina diária: cria as cobranças que entraram na janela. */
async function rotinaCriarCobrancas() {
    if (!ativo()) return { ativo: false };
    await evento({ origem: 'cron', tipo: 'cron_criar_cobrancas_inicio' });
    const resultado = {};
    const recs = await Model.listarRecorrenciasPorStatus('ATIVA');
    for (const rec of recs) {
        try {
            const r = await criarCobrancaDoCiclo(rec);
            resultado[r] = (resultado[r] || 0) + 1;
        } catch (e) {
            resultado.excecao = (resultado.excecao || 0) + 1;
            await alertar('rotinaCriarCobrancas', `Exceção inesperada: ${e.message}`, { usuarioId: rec.usuario_id, recorrenciaId: rec.id });
        }
    }
    await evento({ origem: 'cron', tipo: 'cron_criar_cobrancas_fim', detalhe: { recorrencias: recs.length, ...resultado } });
    logger.info(`[PixAuto] Cobranças do dia: ${JSON.stringify({ recorrencias: recs.length, ...resultado })}`);
    return { recorrencias: recs.length, ...resultado };
}

// ─── Sincronização de cobranças e crédito ────────────────────────────────────
const STATUS_PAGO = new Set(['CONCLUIDA', 'LIQUIDADA']);
const STATUS_FALHOU = new Set(['CANCELADA', 'EXPIRADA', 'REJEITADA']);

function analisarCobranca(d) {
    const tentativas = Array.isArray(d.tentativas) ? d.tentativas : [];
    const paga = tentativas.find((t) => t.status === 'LIQUIDADA') || null;
    return {
        statusEfi: d.status,
        tentativas: tentativas.length,
        pago: STATUS_PAGO.has(d.status) || !!paga,
        endToEnd: paga?.endToEndId || tentativas.find((t) => t.endToEndId)?.endToEndId || null,
        falhou: STATUS_FALHOU.has(d.status),
        valorPago: d?.valor?.liquidado ?? d?.valor?.original ?? null,
    };
}

// ─── Novas tentativas de débito (retentativas) ───────────────────────────────
// A cobrança é criada com politicaRetentativa PERMITE_3R_7D: se o débito no
// banco do cliente não passa (falta de saldo, limite etc.), a COBRANÇA
// continua ATIVA na Efí e só a TENTATIVA fica EXPIRADA/REJEITADA. A nova
// tentativa não é automática — quem recebe (a Purg) tem que pedir, até 3
// vezes, em até 7 dias corridos depois do vencimento. Antes isso não existia:
// em 03/11/2026 o débito do usuário 8 expirou e nada aconteceu (ninguém
// avisado, nenhuma nova tentativa).
const MAX_RETENTATIVAS = 3;
const JANELA_RETENTATIVA_DIAS = 7;
const TENTATIVA_PENDENTE = new Set(['SOLICITADA', 'AGENDADA']);
const TENTATIVA_FALHOU = new Set(['EXPIRADA', 'REJEITADA', 'CANCELADA']);

// Domingo de Páscoa (algoritmo de Meeus/Butcher) — base dos feriados móveis.
function pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(ano, mes - 1, dia);
}

// Dias sem liquidação bancária no Brasil: feriados nacionais + Carnaval.
function diasSemBanco(ano) {
    const p = pascoa(ano);
    const desloc = (n) => isoData(new Date(p.getFullYear(), p.getMonth(), p.getDate() + n));
    return new Set([
        `${ano}-01-01`, `${ano}-04-21`, `${ano}-05-01`, `${ano}-09-07`, `${ano}-10-12`,
        `${ano}-11-02`, `${ano}-11-15`, `${ano}-11-20`, `${ano}-12-25`,
        desloc(-48), desloc(-47), desloc(-2), desloc(60), // Carnaval (seg/ter), Sexta-feira Santa, Corpus Christi
    ]);
}

function ehDiaUtilBancario(d) {
    const sem = d.getDay();
    return sem !== 0 && sem !== 6 && !diasSemBanco(d.getFullYear()).has(isoData(d));
}

/** Primeiro dia útil bancário DEPOIS de `apos` (nunca o próprio dia). */
function proximoDiaUtil(apos) {
    const d = new Date(apos.getFullYear(), apos.getMonth(), apos.getDate() + 1);
    while (!ehDiaUtilBancario(d)) d.setDate(d.getDate() + 1);
    return d;
}

/**
 * Decide, a partir do detalhe da cobrança na Efí, se deve pedir nova
 * tentativa. Função pura (testada em __tests__).
 * @returns {null | { data: string, numero: number } | { esgotado: 'limite'|'prazo' }}
 *   null = nada a fazer (paga, ainda tentando, sem falha, ou política não permite).
 */
function planejarRetentativa(d, hoje = new Date()) {
    if (!d || d.status !== 'ATIVA' || d.politicaRetentativa !== 'PERMITE_3R_7D') return null;
    const tentativas = Array.isArray(d.tentativas) ? d.tentativas : [];
    if (!tentativas.length) return null;
    if (tentativas.some((t) => TENTATIVA_PENDENTE.has(t.status) || t.status === 'LIQUIDADA')) return null;
    if (!TENTATIVA_FALHOU.has(tentativas[tentativas.length - 1].status)) return null;

    const jaPedidas = tentativas.filter((t) => t.tipo === 'NTAG').length;
    if (jaPedidas >= MAX_RETENTATIVAS) return { esgotado: 'limite' };

    const [ano, mes, dia] = String(d.calendario?.dataDeVencimento || '').split('-').map(Number);
    if (!ano) return null;
    const limite = new Date(ano, mes - 1, dia + JANELA_RETENTATIVA_DIAS);
    const data = proximoDiaUtil(inicioDoDia(hoje));
    if (data > limite) return { esgotado: 'prazo' };
    return { data: isoData(data), numero: jaPedidas + 1 };
}

/** Pede a nova tentativa (ou avisa que esgotou) — chamado pela sincronização. */
async function tratarRetentativa(cobr, d, origem) {
    const plano = planejarRetentativa(d);
    if (!plano) return null;
    const base = { recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id };
    const valor = formatarValorReais(cobr.valor);
    const objetivo = await nomeDoObjetivo(cobr.objetivo_id);

    if (plano.esgotado) {
        if (await Model.existeEventoDaCobranca(cobr.id, 'retentativas_esgotadas')) return 'retentativas_esgotadas';
        await evento({ ...base, origem, tipo: 'retentativas_esgotadas', nivel: 'warn', detalhe: { motivo: plano.esgotado } });
        await pushSeguro('pix_auto_falha', { valor, objetivo }, cobr.usuario_id);
        await enviarAlertaInfraSeguro(`🔴 *Débito automático não passou* — usuário ${cobr.usuario_id}, R$ ${valor} (${objetivo}). Sem mais tentativas possíveis (${plano.esgotado === 'limite' ? '3 novas tentativas já usadas' : 'prazo de 7 dias encerrado'}). Cliente avisado por push.`);
        return 'retentativas_esgotadas';
    }

    try {
        await Efi.solicitarRetentativa(cobr.txid, plano.data);
    } catch (e) {
        await alertar('tratarRetentativa', `Falha ao pedir nova tentativa do débito (${plano.data}): ${e.message}`, base);
        return 'erro_retentativa';
    }
    const dataBr = plano.data.split('-').reverse().join('/');
    await evento({ ...base, origem, tipo: 'retentativa_solicitada', detalhe: { data: plano.data, numero: plano.numero } });
    await pushSeguro('pix_auto_retentativa', { valor, objetivo, data: dataBr }, cobr.usuario_id);
    await enviarAlertaInfraSeguro(`🟠 *Débito automático não passou* — usuário ${cobr.usuario_id}, R$ ${valor} (${objetivo}). Nova tentativa ${plano.numero}/${MAX_RETENTATIVAS} pedida para ${dataBr}. Cliente avisado por push.`);
    return 'retentativa_solicitada';
}

async function enviarAlertaInfraSeguro(texto) {
    try { await require('./infra_alerta_service').enviarAlertaInfra(texto); }
    catch (e) { logger.warn('[PixAuto] Falha ao avisar no Telegram', { erro: e.message }); }
}

async function sincronizarCobranca(cobr, origem) {
    if (['LIQUIDADA', 'CANCELADA', 'FALHA', 'DIVERGENTE'].includes(cobr.status)) return 'ignorada';
    let d;
    try { d = await Efi.detalharCobranca(cobr.txid); }
    catch (e) { await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem: 'efi', tipo: 'consulta_cobranca_falhou', nivel: 'warn', detalhe: e.message }); return 'erro_consulta'; }

    const a = analisarCobranca(d);
    await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem, tipo: 'cobranca_consultada', detalhe: { statusEfi: a.statusEfi, tentativas: a.tentativas, pago: a.pago } });

    if (!['CRIADA', 'ATIVA', 'CONCLUIDA', 'LIQUIDADA', 'CANCELADA', 'EXPIRADA', 'REJEITADA'].includes(a.statusEfi)) {
        await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem, tipo: 'status_cobranca_desconhecido', nivel: 'warn', detalhe: { status: a.statusEfi, tentativas: d.tentativas } });
    }

    if (a.pago) return creditarCobranca(cobr, a, origem);

    if (a.falhou) {
        if (await Model.transicionarCobranca(cobr.id, ['CRIANDO', 'ATIVA'], 'FALHA', { motivo: `efi_${String(a.statusEfi).toLowerCase()}`, statusEfi: a.statusEfi, tentativas: a.tentativas })) {
            await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem, tipo: 'cobranca_falhou', nivel: 'warn', detalhe: a.statusEfi });
            await pushSeguro('pix_auto_falha', { valor: formatarValorReais(cobr.valor), objetivo: await nomeDoObjetivo(cobr.objetivo_id) }, cobr.usuario_id);
        }
        return 'falha';
    }

    if (cobr.status === 'ERRO_CRIACAO') {
        // Registro local dizia que a criação falhou, mas a Efí confirma que a cobrança existe e está
        // viva (não paga, não falhou) — corrige o status local em vez de deixar a rotina diária
        // tentando criar de novo pra sempre (e sempre levando "txid já em uso").
        if (await Model.transicionarCobranca(cobr.id, ['ERRO_CRIACAO'], 'ATIVA', { statusEfi: a.statusEfi, tentativas: a.tentativas })) {
            await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem, tipo: 'cobranca_corrigida_para_ativa', detalhe: { statusEfi: a.statusEfi } });
        }
        return 'corrigida';
    }

    await Model.atualizarObservacaoCobranca(cobr.id, { statusEfi: a.statusEfi, tentativas: a.tentativas });

    // Cobrança viva mas a última tentativa de débito falhou → nova tentativa.
    const retentativa = await tratarRetentativa(cobr, d, origem);
    return retentativa || 'aguardando';
}

async function creditarCobranca(cobr, analise, origem) {
    // Conferência do valor: divergência NUNCA credita sozinha.
    if (analise.valorPago != null && Math.abs(Number(analise.valorPago) - Number(cobr.valor)) > 0.005) {
        if (await Model.transicionarCobranca(cobr.id, ['CRIANDO', 'ATIVA'], 'DIVERGENTE', { motivo: `valor_pago=${analise.valorPago} esperado=${cobr.valor}` })) {
            await alertar('creditarCobranca', `Valor pago (${analise.valorPago}) diverge do esperado (${cobr.valor}) — NÃO creditado, revisar manualmente`, { usuarioId: cobr.usuario_id, recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id });
        }
        return 'divergente';
    }

    const luluConfig = await LuluConfigBuscarModel.getConfig().catch(() => null);
    const taxa = luluConfig ? Number(luluConfig.taxa_pix_automatico_valor) : 3.5;
    const valor = dinheiro(cobr.valor);
    let depositoId = null;
    let jaCreditada = false;
    const eventosMeta = [];

    await withTransaction(async (conn) => {
        const atual = await Model.travarCobranca(cobr.id, conn);
        if (!atual || atual.status === 'LIQUIDADA') { jaCreditada = true; return; }
        if (!['CRIANDO', 'ATIVA'].includes(atual.status)) throw new Error(`Cobrança em estado ${atual.status} não pode ser creditada`);

        const saldoAtual = await Model.saldoCarteiraParaAtualizar(atual.usuario_id, conn);
        if (saldoAtual == null) throw new Error(`Carteira não encontrada para usuario_id=${atual.usuario_id}`);
        const novoSaldo = (Number(saldoAtual) + Number(valor)).toFixed(8);
        await conn.execute('UPDATE carteiras SET saldo = ? WHERE usuario_id = ?', [novoSaldo, atual.usuario_id]);

        depositoId = await Model.inserirDepositoExecutado({ usuarioId: atual.usuario_id, valor, txid: atual.txid }, conn);
        await alocarSaldoEmObjetivo(conn, atual.usuario_id, atual.objetivo_id, valor, eventosMeta);
        await UpdateAssinaturaClienteModel.promoverParaPro(atual.usuario_id, conn);
        if (taxa > 0) await Model.inserirTaxaLulu({ usuarioId: atual.usuario_id, depositoId, valorTaxa: taxa.toFixed(2) }, conn);
        const ok = await Model.marcarCobrancaLiquidada(atual.id, { depositoId, endToEnd: analise.endToEnd, statusEfi: analise.statusEfi, tentativas: analise.tentativas }, conn);
        if (!ok) throw new Error('Cobrança já liquidada por outro processo');
    });

    if (jaCreditada) return 'ja_creditada';

    await evento({ recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem, tipo: 'cobranca_creditada', detalhe: { valor, depositoId, endToEnd: analise.endToEnd, taxaLulu: taxa } });
    logger.info(`[PixAuto] Cobrança creditada. cobranca=${cobr.id}, userId=${cobr.usuario_id}, valor=${valor}`);

    // Pós-crédito (best-effort, igual ao Pix imediato)
    setImmediate(async () => {
        try { await enviarPushDepositoConfirmado(cobr.usuario_id, formatarValorReais(valor), eventosMeta); }
        catch (e) { logger.error('[PixAuto] Falha no push de depósito confirmado', { usuarioId: cobr.usuario_id, erro: e.message }); }
        try { await sincronizarLigaUsuario(cobr.usuario_id); }
        catch (e) { await evento({ cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem: 'sistema', tipo: 'pos_credito_liga_falhou', nivel: 'warn', detalhe: e.message }); }
        try {
            const BuscarUsuariosCarteirasModel = require('../models/rotinas/model_poppy_buscar_usuarios_e_carteiras');
            const { processarUsuario } = require('./compra_pins_usuario_service');
            const usuario = await BuscarUsuariosCarteirasModel.getUsuarioCarteiraPorId(cobr.usuario_id);
            if (usuario) await processarUsuario(usuario);
        } catch (e) { await evento({ cobrancaId: cobr.id, usuarioId: cobr.usuario_id, origem: 'sistema', tipo: 'pos_credito_pins_falhou', nivel: 'warn', detalhe: e.message }); }
    });
    return 'creditada';
}

/** Rotina frequente (30 min): rede de segurança caso webhooks se percam. */
async function rotinaSincronizar() {
    if (!ativo()) return { ativo: false };
    const contagem = { recorrencias: 0, cobrancas: 0 };

    const pendentes = await Model.listarRecorrenciasPorStatus('PENDENTE');
    for (const rec of pendentes) {
        contagem.recorrencias++;
        try {
            const idadeH = (Date.now() - new Date(rec.criado_em).getTime()) / 3600000;
            await sincronizarRecorrencia(rec, 'cron');
            if (idadeH > PENDENTE_EXPIRA_HORAS) {
                const atual = await Model.buscarRecorrencia(rec.id);
                if (atual.status === 'PENDENTE') {
                    await cancelarNaEfiSeguro(atual, 'autorizacao_nao_concluida');
                    await Model.transicionarRecorrencia(rec.id, 'PENDENTE', 'EXPIRADA', 'autorizacao_nao_concluida');
                    await evento({ recorrenciaId: rec.id, usuarioId: rec.usuario_id, origem: 'cron', tipo: 'autorizacao_expirada' });
                }
            }
        } catch (e) { await alertar('rotinaSincronizar', `Recorrência ${rec.id}: ${e.message}`, { usuarioId: rec.usuario_id, recorrenciaId: rec.id }); }
    }

    // Recorrências ATIVAS: detecta cancelamento feito pelo banco do usuário.
    for (const rec of await Model.listarRecorrenciasPorStatus('ATIVA')) {
        contagem.recorrencias++;
        try { await sincronizarRecorrencia(rec, 'cron'); }
        catch (e) { await alertar('rotinaSincronizar', `Recorrência ${rec.id}: ${e.message}`, { usuarioId: rec.usuario_id, recorrenciaId: rec.id }); }
    }

    for (const cobr of await Model.listarCobrancasAbertas()) {
        // Só consulta quando já pode ter havido tentativa (a partir do vencimento).
        if (isoData(new Date()) < dataStr(cobr.data_vencimento) && cobr.status === 'ATIVA') continue;
        contagem.cobrancas++;
        try { await sincronizarCobranca(cobr, 'cron'); }
        catch (e) { await alertar('rotinaSincronizar', `Cobrança ${cobr.id}: ${e.message}`, { usuarioId: cobr.usuario_id, recorrenciaId: cobr.recorrencia_id, cobrancaId: cobr.id }); }
    }

    await evento({ origem: 'cron', tipo: 'cron_sincronizar_fim', detalhe: contagem });
    return contagem;
}

// ─── Webhooks (a Efí só "cutuca"; o estado vem SEMPRE da consulta à API) ─────
async function processarWebhookRec(corpo) {
    for (const r of Array.isArray(corpo?.recs) ? corpo.recs : []) {
        if (!r?.idRec) continue;
        const rec = await Model.buscarRecorrenciaPorIdRec(String(r.idRec));
        if (!rec) { await evento({ origem: 'webhook', tipo: 'webhook_rec_desconhecida', nivel: 'warn', detalhe: { idRec: String(r.idRec).slice(0, 40) } }); continue; }
        await sincronizarRecorrencia(rec, 'webhook');
    }
}

async function processarWebhookCobr(corpo) {
    for (const c of Array.isArray(corpo?.cobsr) ? corpo.cobsr : []) {
        if (!c?.txid) continue;
        const cobr = await Model.buscarCobrancaPorTxid(String(c.txid));
        if (!cobr) { await evento({ origem: 'webhook', tipo: 'webhook_cobr_desconhecida', nivel: 'warn', detalhe: { txid: String(c.txid).slice(0, 40) } }); continue; }
        await sincronizarCobranca(cobr, 'webhook');
    }
}

// ─── Descoberta / convites ───────────────────────────────────────────────────
/** Lista os objetivos abertos do usuário com a situação do débito automático (hub do app). */
async function listarElegiveis(usuarioId) {
    const objetivos = await Model.listarObjetivosAbertosDoUsuario(usuarioId);
    const itens = [];
    for (const o of objetivos) {
        const e = await elegibilidade(usuarioId, o.objetivo_id);
        itens.push({
            objetivo_id: o.objetivo_id,
            nome: o.objetivo_descricao,
            elegivel: !!e.elegivel,
            motivo: e.motivo || null,
            parcela: e.parcela ?? null,
            teto_sugerido: e.teto_sugerido ?? null,
            recorrencia: e.recorrencia || null,
        });
    }
    return {
        disponivel: ativo(),
        objetivos: itens,
        // Há algo a oferecer? (elegível e sem débito vivo) — usado pelo aviso da Home.
        tem_oferta: ativo() && itens.some((i) => i.elegivel && !i.recorrencia),
    };
}

/** Frase extra para os lembretes de meta (vazia se não houver parcela elegível). */
function dicaPixAutomatico(metas) {
    if (!ativo()) return '';
    return (metas || []).some((m) => Number(m.valor_meta) > PARCELA_MINIMA)
        ? ' Dica: ative o débito automático e não se preocupe mais com o prazo.'
        : '';
}

/**
 * Convite por push: uma vez por usuário elegível (parcela acima de R$ 50) que ainda
 * não tem débito automático. `simular` só conta, sem enviar.
 */
async function rotinaConvite({ simular = false } = {}) {
    exigirAtivo();
    const candidatos = await Model.candidatosConvite();
    const usuarios = new Set();
    for (const c of candidatos) {
        if (usuarios.has(c.usuario_id)) continue;
        const parcela = await parcelaAtual(c.objetivo_id);
        if (parcela != null && parcela > PARCELA_MINIMA) usuarios.add(c.usuario_id);
    }
    if (simular) return { simulacao: true, elegiveis: usuarios.size };

    let enviados = 0;
    for (const uid of usuarios) {
        try { await enviarPushTemplate('pix_auto_convite', {}, { usuario_id: uid }); enviados++; }
        catch (e) { await evento({ usuarioId: uid, origem: 'admin', tipo: 'convite_falhou', nivel: 'warn', detalhe: e.message }); }
    }
    await evento({ origem: 'admin', tipo: 'convite_enviado', detalhe: { elegiveis: usuarios.size, enviados } });
    return { simulacao: false, elegiveis: usuarios.size, enviados };
}

/** Tela "como está configurado": tudo que o usuário precisa entender do débito automático de um objetivo. */
async function detalhesDaRecorrencia(usuarioId, recorrenciaId) {
    const rec = await Model.buscarRecorrencia(recorrenciaId);
    if (!rec || rec.usuario_id !== usuarioId) throw new PixAutoErro('nao_encontrada', 'Débito automático não encontrado.', 404);

    const objetivo = await Model.buscarObjetivo(rec.objetivo_id);
    const parcela = await parcelaAtual(rec.objetivo_id);
    const cobrancas = await Model.listarCobrancasDaRecorrencia(rec.id, 6);
    const hoje = isoData(new Date());

    // Próxima cobrança: a já criada (ainda não paga) ou a próxima data do dia escolhido.
    let proxima = null;
    const aberta = [...cobrancas].reverse().find((c) => ['CRIANDO', 'ATIVA'].includes(c.status));
    if (aberta) {
        proxima = { data: dataStr(aberta.data_vencimento), valor: dinheiro(aberta.valor), status: aberta.status, tentativas: aberta.tentativas, criada: true };
    } else if (rec.status === 'ATIVA') {
        const base = new Date();
        let cand = new Date(base.getFullYear(), base.getMonth(), rec.dia_pagamento);
        if (isoData(cand) < hoje || isoData(cand) < dataStr(rec.data_inicial)) {
            cand = new Date(base.getFullYear(), base.getMonth() + 1, rec.dia_pagamento);
            while (isoData(cand) < dataStr(rec.data_inicial)) cand = new Date(cand.getFullYear(), cand.getMonth() + 1, rec.dia_pagamento);
        }
        proxima = { data: isoData(cand), valor: parcela != null ? dinheiro(parcela) : null, status: 'PREVISTA', tentativas: 0, criada: false };
    }

    return {
        id: rec.id,
        status: rec.status,
        objetivo_id: rec.objetivo_id,
        objetivo_nome: objetivo?.objetivo_descricao || null,
        dia_pagamento: rec.dia_pagamento,
        iniciado_em: rec.autorizada_em ? new Date(rec.autorizada_em).toISOString() : new Date(rec.criado_em).toISOString(),
        primeira_cobranca: dataStr(rec.data_inicial),
        proxima_cobranca: proxima,
        valor_parcela_atual: parcela != null ? dinheiro(parcela) : null,
        teto_sugerido: parcela != null ? dinheiro(parcela * FATOR_TETO) : null,
        parcela_minima: PARCELA_MINIMA,
        retentativas: { tentativas: 3, dias: 7 },
        cobrancas: cobrancas.map((c) => ({
            ciclo: dataStr(c.ciclo), valor: dinheiro(c.valor), vencimento: dataStr(c.data_vencimento),
            status: c.status, tentativas: c.tentativas, creditado_em: c.creditado_em ? new Date(c.creditado_em).toISOString() : null,
        })),
    };
}

// ─── Consulta para o app ─────────────────────────────────────────────────────
async function statusDoUsuario(usuarioId, objetivoId) {
    const eleg = await elegibilidade(usuarioId, objetivoId);
    return { disponivel: ativo(), ...eleg, dias_validos: DIAS_VALIDOS };
}

async function statusRecorrencia(usuarioId, recorrenciaId) {
    const rec = await Model.buscarRecorrencia(recorrenciaId);
    if (!rec || rec.usuario_id !== usuarioId) throw new PixAutoErro('nao_encontrada', 'Débito automático não encontrado.', 404);
    if (rec.status === 'PENDENTE') await sincronizarRecorrencia(rec, 'usuario');
    const atual = await Model.buscarRecorrencia(recorrenciaId);
    return { id: atual.id, status: atual.status, dia_pagamento: atual.dia_pagamento, data_inicial: atual.data_inicial };
}

module.exports = {
    PixAutoErro, ativo, DIAS_VALIDOS, PARCELA_MINIMA, FATOR_TETO,
    elegibilidade, listarElegiveis, dicaPixAutomatico, rotinaConvite, iniciarAutorizacao, detalhesDaRecorrencia, cancelarPeloUsuario, statusDoUsuario, statusRecorrencia,
    rotinaCriarCobrancas, rotinaSincronizar, processarWebhookRec, processarWebhookCobr,
    // exportados para teste
    primeiraDataCobranca, vencimentoNaJanela, txidDaCobranca, cpfValido, analisarCobranca, camposFaltandoParaPixAuto,
    planejarRetentativa, proximoDiaUtil, ehDiaUtilBancario,
    criarCobrancaDoCiclo, sincronizarCobranca, sincronizarRecorrencia, creditarCobranca,
};
