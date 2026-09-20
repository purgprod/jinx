const axios = require('axios');
const PushTokensModel = require('../models/push/model_push_tokens');
const PushTemplatesModel = require('../models/push/model_push_templates');
const PushNotificacoesModel = require('../models/push/model_push_notificacoes');
const logger = require('../logger');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const LOTE_MAXIMO = 100; // limite de mensagens por requisição da API HTTP da Expo

// Ícone que aparece ao lado do texto da notificação no Android (richContent.image
// vira o largeIcon do FCM) — precisa ser uma URL pública, a Expo busca ela.
const ICONE_PUSH_URL = 'https://jinx.purg.com.br/img/push/icone_push.jpg';

function renderizarTemplate(texto, variaveis = {}) {
    return texto.replace(/\{\{(\w+)\}\}/g, (match, chave) =>
        Object.prototype.hasOwnProperty.call(variaveis, chave) ? String(variaveis[chave]) : match
    );
}

// Envia para uma lista de tokens já pronta, em lotes de até 100 (limite da Expo).
// Remove do banco tokens que a Expo reporta como não existirem mais no aparelho.
async function enviarParaTokens(tokens, titulo, corpo, data = {}) {
    if (tokens.length === 0) return;

    for (let i = 0; i < tokens.length; i += LOTE_MAXIMO) {
        const lote = tokens.slice(i, i + LOTE_MAXIMO);
        const mensagens = lote.map(token => ({
            to: token,
            title: titulo,
            body: corpo,
            data,
            sound: 'default',
            priority: 'high',
            richContent: { image: ICONE_PUSH_URL },
        }));

        try {
            const resposta = await axios.post(EXPO_PUSH_URL, mensagens, {
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            });

            const tickets = resposta.data?.data ?? [];
            for (let j = 0; j < tickets.length; j++) {
                const ticket = tickets[j];
                if (ticket.status === 'error') {
                    logger.error(`[Push] Falha ao enviar. erro=${ticket.message}`, ticket.details);
                    // Token não existe mais no dispositivo (desinstalou o app, etc.) — remove do banco
                    if (ticket.details?.error === 'DeviceNotRegistered') {
                        await PushTokensModel.remover(lote[j]).catch(() => {});
                    }
                }
            }
        } catch (err) {
            logger.error('[Push] Erro ao chamar a API da Expo.', { erro: err.message });
        }
    }
}

// Envia notificação push para todos os dispositivos registrados de um usuário específico.
// Registra no histórico (push_notificacoes) independente de ter dispositivo com token —
// é isso que permite a versão web (que nunca recebe push de verdade) também saber o que
// aconteceu, através do aviso/histórico dentro do próprio app.
async function enviarPush(usuario_id, titulo, corpo, data = {}) {
    const tipo = data?.tipo ?? 'geral';
    await PushNotificacoesModel.registrar(usuario_id, tipo, titulo, corpo).catch((err) => {
        logger.error(`[Push] Erro ao registrar notificação no histórico. usuario_id=${usuario_id}`, { erro: err.message });
    });

    let tokens;
    try {
        tokens = await PushTokensModel.buscarPorUsuario(usuario_id);
    } catch (err) {
        logger.error(`[Push] Erro ao buscar tokens para envio. usuario_id=${usuario_id}`, { erro: err.message });
        return;
    }

    if (tokens.length === 0) {
        logger.info(`[Push] Usuário sem token de push registrado. usuario_id=${usuario_id}`);
        return;
    }

    await enviarParaTokens(tokens, titulo, corpo, data);
    logger.info(`[Push] Enviado. usuario_id=${usuario_id}, dispositivos=${tokens.length}`);
}

// Envia usando um template cadastrado em push_templates (editável no painel admin, sem
// precisar mexer em código). Templates 'individual' exigem { usuario_id } e mandam só pra
// essa pessoa (ex.: depósito/saque confirmado); templates 'broadcast' ignoram usuario_id e
// mandam pra todo mundo que tem token registrado (ex.: aviso de mudança na taxa Selic).
async function enviarPushTemplate(tipo, variaveis = {}, { usuario_id } = {}) {
    const template = await PushTemplatesModel.buscarPorTipo(tipo);
    if (!template) {
        logger.error(`[Push] Template não encontrado. tipo=${tipo}`);
        return;
    }
    if (!template.ativo) {
        logger.info(`[Push] Template inativo, envio ignorado. tipo=${tipo}`);
        return;
    }

    const titulo = renderizarTemplate(template.titulo, variaveis);
    const corpo = renderizarTemplate(template.corpo, variaveis);
    const data = { tipo, ...(template.screen ? { screen: template.screen } : {}) };

    if (template.escopo === 'broadcast') {
        const tokensComUsuario = await PushTokensModel.buscarTodosComUsuario();
        const usuariosUnicos = [...new Set(tokensComUsuario.map((t) => t.usuario_id))];
        await PushNotificacoesModel.registrarEmLote(usuariosUnicos, tipo, titulo, corpo).catch((err) => {
            logger.error(`[Push] Erro ao registrar broadcast no histórico. tipo=${tipo}`, { erro: err.message });
        });

        const tokens = tokensComUsuario.map((t) => t.token);
        await enviarParaTokens(tokens, titulo, corpo, data);
        logger.info(`[Push] Broadcast enviado. tipo=${tipo}, dispositivos=${tokens.length}, usuarios=${usuariosUnicos.length}`);
        return;
    }

    if (!usuario_id) {
        logger.error(`[Push] Template individual chamado sem usuario_id. tipo=${tipo}`);
        return;
    }
    await enviarPush(usuario_id, titulo, corpo, data);
}

/**
 * Push de depósito confirmado. Se o depósito CONCLUIU alguma meta, vai UM push só ("depósito
 * confirmado + meta x/xx atingida") — no nosso modelo elas acontecem juntas. Sem meta, o push
 * simples de sempre. `eventosMeta` vem do coletor de alocarSaldoEntreObjetivos/alocarSaldoEmObjetivo.
 */
async function enviarPushDepositoConfirmado(usuario_id, valorFormatado, eventosMeta = []) {
    const ev = eventosMeta && eventosMeta[0];
    if (ev) {
        const template = await PushTemplatesModel.buscarPorTipo('deposito_confirmado_meta');
        if (template && template.ativo) {
            return enviarPushTemplate('deposito_confirmado_meta', {
                valor: valorFormatado, objetivo: ev.objetivo_nome, concluidas: ev.concluidas, total: ev.total,
            }, { usuario_id });
        }
    }
    return enviarPushTemplate('deposito_confirmado', { valor: valorFormatado }, { usuario_id });
}

module.exports = { enviarPush, enviarPushTemplate, enviarPushDepositoConfirmado };
