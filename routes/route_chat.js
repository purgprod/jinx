// routes/route_chat.js
const express = require('express');
const router = express.Router();
const logger = require('../logger');
const { iniciarSessaoChat, enviarMensagemChat } = require('../services/chat_service');

// usuario_id sempre vem da sessão autenticada — nunca do corpo da requisição,
// pra não permitir que o app (ou uma chamada forjada) se passe por outro usuário.
router.post('/api/v1/chat/iniciar-sessao', express.json(), async (req, res) => {
    const usuarioId = req.session?.user?.id ?? null;
    await iniciarSessaoChat(usuarioId);
    res.status(200).json({ ok: true });
});

router.post('/api/v1/chat/mensagem', express.json(), async (req, res) => {
    const usuarioId = req.session?.user?.id ?? null;
    const mensagem = req.body?.message;

    if (!mensagem || typeof mensagem !== 'string') {
        return res.status(400).json({ error: 'Mensagem inválida.' });
    }

    try {
        const data = await enviarMensagemChat(usuarioId, mensagem);
        res.status(200).json(data);
    } catch (err) {
        logger.error('[Chat] Erro ao enviar mensagem pro n8n:', { erro: err.message });
        res.status(502).json({ error: 'Erro ao conectar com o assistente.' });
    }
});

module.exports = router;
