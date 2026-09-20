'use strict';

const logger                     = require('../../logger');
const ErrosTicketsModel          = require('../../models/erros/model_erros_tickets');
const { resolverTicketENotificar } = require('../../services/erros_service');

const ErrosTicketController = {
    /**
     * POST /api/webhook/nami/erros/:ticketId/resolver
     * Chamado pelo n8n quando o problema é identificado/corrigido. Marca o
     * ticket como resolvido e avisa via push todo usuário que teve aquele
     * erro e ainda não foi notificado.
     */
    async resolver(req, res) {
        const ticketId = parseInt(req.params.ticketId, 10);
        const { solucao_texto } = req.body;

        if (!ticketId || ticketId <= 0) {
            return res.status(400).json({ error: 'ticketId inválido.' });
        }
        if (!solucao_texto || typeof solucao_texto !== 'string' || !solucao_texto.trim()) {
            return res.status(400).json({ error: 'solucao_texto é obrigatório.' });
        }

        try {
            const ticket = await ErrosTicketsModel.buscarTicketPorId(ticketId);
            if (!ticket) {
                return res.status(404).json({ error: 'Ticket não encontrado.' });
            }
            if (ticket.status === 'resolvido') {
                // Idempotente — chamar de novo não reenvia push (usuários já
                // marcados como notificados na primeira vez).
                return res.status(200).json({ success: true, message: 'Ticket já estava resolvido.', notificados: 0 });
            }

            const { totalUsuarios, notificados } = await resolverTicketENotificar(ticketId, solucao_texto.trim());

            logger.info('[ErrosTicket] Ticket resolvido', { ticketId, totalUsuarios, notificados });
            return res.status(200).json({ success: true, total_usuarios: totalUsuarios, notificados });
        } catch (err) {
            logger.error('[ErrosTicket] Erro ao resolver ticket', { ticketId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao resolver ticket.' });
        }
    },

    /**
     * GET /api/webhook/nami/erros/usuario/:usuarioId
     * Chamado pelo agente de chat quando o usuário pergunta sobre um
     * problema em aberto — devolve o(s) ticket(s) aberto(s) daquele usuário.
     */
    async buscarPorUsuario(req, res) {
        const usuarioId = parseInt(req.params.usuarioId, 10);
        if (!usuarioId || usuarioId <= 0) {
            return res.status(400).json({ error: 'usuarioId inválido.' });
        }

        try {
            const tickets = await ErrosTicketsModel.buscarTicketsAbertosPorUsuario(usuarioId);
            return res.status(200).json({
                usuario_id: usuarioId,
                total:      tickets.length,
                tickets:    tickets.map((t) => ({
                    ticket_id:              t.id,
                    rota:                   t.rota,
                    mensagem_erro:          t.mensagem_erro,
                    primeira_ocorrencia_em: t.primeira_ocorrencia_em,
                    ultima_ocorrencia_em:   t.ultima_ocorrencia_do_usuario_em,
                })),
            });
        } catch (err) {
            logger.error('[ErrosTicket] Erro ao buscar tickets do usuário', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar tickets.' });
        }
    },
};

module.exports = ErrosTicketController;
