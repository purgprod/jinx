// services/chat_service.js
// Proxy server-side para o webhook de chat do n8n.
//
// Antes, o app chamava o n8n direto do cliente mandando o usuario_id no
// corpo da requisição — qualquer um com a URL (embutida no bundle do app)
// conseguia se passar por outro usuário. Agora o Jinx é quem chama o n8n,
// usando o id vindo da sessão autenticada (nunca o que o cliente mandar),
// e assina a chamada com um segredo compartilhado (X-Purg-Chat-Secret) pro
// n8n poder validar que a chamada veio realmente do backend.

const axios = require('axios');
const logger = require('../logger');

const WEBHOOK_URL = 'https://n8n-n8n.rqkx8g.easypanel.host/webhook/purg-chat';

async function chamarWebhookChat(payload) {
    const resp = await axios.post(WEBHOOK_URL, payload, {
        headers: {
            'Content-Type': 'application/json',
            'X-Purg-Chat-Secret': process.env.N8N_CHAT_WEBHOOK_SECRET,
        },
        timeout: 30000,
    });
    return resp.data;
}

async function iniciarSessaoChat(usuarioId) {
    try {
        await chamarWebhookChat({
            action: 'iniciar_sessao',
            usuario_id: usuarioId,
            sessionId: `purg_id_${usuarioId ?? 'anonimo'}`,
        });
    } catch (err) {
        logger.error('[Chat] Erro ao iniciar sessão no n8n:', { erro: err.message });
    }
}

async function enviarMensagemChat(usuarioId, mensagem) {
    return chamarWebhookChat({
        message: mensagem,
        usuario_id: usuarioId,
        sessionId: `purg_id_${usuarioId ?? 'anonimo'}`,
    });
}

module.exports = { iniciarSessaoChat, enviarMensagemChat };
