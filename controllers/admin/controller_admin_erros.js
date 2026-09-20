// controllers/admin/controller_admin_erros.js
// Painel de administração do sistema de tickets de erro — dá pra ver e
// resolver tickets direto pelo painel Jinx, sem depender só do n8n.

'use strict';

const logger                       = require('../../logger');
const AdminErrosModel              = require('../../models/admin/model_admin_erros');
const { resolverTicketENotificar } = require('../../services/erros_service');

const STATUS_VALIDOS = ['aberto', 'resolvido', 'todos'];

const AdminErrosController = {
    async listar(req, res) {
        const status = STATUS_VALIDOS.includes(req.query.status) ? req.query.status : 'aberto';
        const limit  = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        try {
            const [tickets, total] = await Promise.all([
                AdminErrosModel.listarTickets({ status, limit, offset }),
                AdminErrosModel.contarTickets(status),
            ]);
            res.json({ tickets, total, limit, offset });
        } catch (error) {
            logger.error('[AdminErros] Erro ao listar tickets:', error);
            res.status(500).json({ error: 'Erro interno ao listar tickets.' });
        }
    },

    async detalhar(req, res) {
        const ticketId = parseInt(req.params.id, 10);
        if (!ticketId || ticketId <= 0) {
            return res.status(400).json({ error: 'id inválido.' });
        }

        try {
            const dados = await AdminErrosModel.buscarTicketComOcorrencias(ticketId);
            if (!dados) {
                return res.status(404).json({ error: 'Ticket não encontrado.' });
            }
            res.json(dados);
        } catch (error) {
            logger.error('[AdminErros] Erro ao detalhar ticket:', error);
            res.status(500).json({ error: 'Erro interno ao detalhar ticket.' });
        }
    },

    async resolver(req, res) {
        const ticketId = parseInt(req.params.id, 10);
        const { solucao_texto } = req.body;

        if (!ticketId || ticketId <= 0) {
            return res.status(400).json({ error: 'id inválido.' });
        }
        if (!solucao_texto || typeof solucao_texto !== 'string' || !solucao_texto.trim()) {
            return res.status(400).json({ error: 'solucao_texto é obrigatório.' });
        }

        try {
            const ticket = await AdminErrosModel.buscarTicketComOcorrencias(ticketId);
            if (!ticket) {
                return res.status(404).json({ error: 'Ticket não encontrado.' });
            }
            if (ticket.ticket.status === 'resolvido') {
                return res.status(200).json({ success: true, message: 'Ticket já estava resolvido.', notificados: 0 });
            }

            const { totalUsuarios, notificados } = await resolverTicketENotificar(ticketId, solucao_texto.trim());
            logger.info('[AdminErros] Ticket resolvido via painel', { ticketId, totalUsuarios, notificados, staff: req.session?.user?.id ?? null });
            res.json({ success: true, total_usuarios: totalUsuarios, notificados });
        } catch (error) {
            logger.error('[AdminErros] Erro ao resolver ticket:', error);
            res.status(500).json({ error: 'Erro interno ao resolver ticket.' });
        }
    },
};

module.exports = AdminErrosController;
