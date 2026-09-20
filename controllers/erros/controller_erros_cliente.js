'use strict';

const logger              = require('../../logger');
const { registrarErro }   = require('../../services/erros_service');

const ErrosClienteController = {
    /**
     * POST /api/v1/erros/reportar
     * Erro que só aconteceu no FRONTEND (nunca bateu numa rota do backend —
     * ex: exceção de render capturada pelo ErrorBoundaryGlobal). Sem
     * middleware de autenticação de propósito: precisa funcionar mesmo sem
     * sessão ainda (ex: crash na própria tela de login) — usuario_id só é
     * usado se já existir sessão.
     */
    async reportar(req, res) {
        const { mensagem, tela, contexto } = req.body;

        if (!mensagem || typeof mensagem !== 'string') {
            return res.status(400).json({ error: 'mensagem é obrigatória.' });
        }

        try {
            const { ticketId } = await registrarErro({
                mensagemErro: mensagem,
                rota:         tela || 'tela_nao_informada',
                usuarioId:    req.session?.user?.id ?? null,
                contexto:     { plataforma: 'frontend', ...(contexto || {}) },
            });
            return res.status(200).json({ ticket_id: ticketId });
        } catch (err) {
            logger.error('[ErrosCliente] Falha ao registrar erro de frontend', { erro: err.message });
            // Mesmo isso falhando, não é algo pro cliente tratar como erro de
            // negócio — devolve 200 sem ticket_id, o app mostra o popup sem número.
            return res.status(200).json({ ticket_id: null });
        }
    },
};

module.exports = ErrosClienteController;
