// controllers/endpoints/controller_notificacoes.js
const PushNotificacoesModel = require('../../models/push/model_push_notificacoes');
const logger = require('../../logger');

const LIMIT_PADRAO = 20;
const LIMIT_MAXIMO = 50;

function intQuery(valor, padrao, min, max) {
    const n = parseInt(valor, 10);
    if (!Number.isFinite(n)) return padrao;
    return Math.min(Math.max(n, min), max);
}

const NotificacoesController = {
    /**
     * GET /api/v1/notificacoes/ultima-nao-vista
     * Devolve a notificação mais recente que o usuário ainda não viu (ou null).
     * Mostrada como aviso ao entrar no app — funciona igual no app nativo e na web.
     */
    async getUltimaNaoVista(req, res) {
        const { id: usuario_id } = req.session.user;
        try {
            const notificacao = await PushNotificacoesModel.buscarUltimaNaoVista(usuario_id);
            res.json(notificacao);
        } catch (error) {
            logger.error(`[Notificacoes] Erro ao buscar última não vista. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao buscar notificação.' });
        }
    },

    /**
     * POST /api/v1/notificacoes/:id/marcar-vista
     */
    async marcarVista(req, res) {
        const { id: usuario_id } = req.session.user;
        const id = parseInt(req.params.id, 10);
        if (!Number.isFinite(id)) {
            return res.status(400).json({ error: 'Id inválido.' });
        }
        try {
            await PushNotificacoesModel.marcarVista(id, usuario_id);
            res.json({ success: true });
        } catch (error) {
            logger.error(`[Notificacoes] Erro ao marcar como vista. id=${id}, usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao marcar notificação.' });
        }
    },

    /**
     * GET /api/v1/notificacoes/historico?limit=20&offset=0
     * Tela de histórico completo — paginado, mais recente primeiro.
     */
    async getHistorico(req, res) {
        const { id: usuario_id } = req.session.user;
        const limit = intQuery(req.query.limit, LIMIT_PADRAO, 1, LIMIT_MAXIMO);
        const offset = intQuery(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
        try {
            const historico = await PushNotificacoesModel.buscarHistorico(usuario_id, limit, offset);
            res.json(historico);
        } catch (error) {
            logger.error(`[Notificacoes] Erro ao buscar histórico. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao buscar histórico.' });
        }
    },
};

module.exports = NotificacoesController;
