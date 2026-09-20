// controllers/admin/controller_chat_ia.js
const ChatIaModel = require('../../models/admin/model_chat_ia');
const logger = require('../../logger');

const ChatIaController = {
    async getEstatisticas(req, res) {
        try {
            const [estatisticas, porMes] = await Promise.all([
                ChatIaModel.estatisticas(),
                ChatIaModel.mensagensPorMes(12),
            ]);

            res.json({
                total_mensagens: estatisticas.total_mensagens,
                mensagens_hoje: estatisticas.mensagens_hoje,
                total_chat: estatisticas.total_chat,
                total_whatsapp: estatisticas.total_whatsapp,
                usuarios_unicos: estatisticas.usuarios_unicos,
                telefones_unicos: estatisticas.telefones_unicos,
                mensagens_por_mes: porMes,
            });
        } catch (error) {
            logger.error('[Admin] Erro ao buscar estatísticas do chat IA:', error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getMensagens(req, res) {
        const canal = req.query.canal;
        const busca = (req.query.busca || '').trim();
        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        if (canal && canal !== 'chat' && canal !== 'whatsapp') {
            return res.status(400).json({ error: 'Parâmetro "canal" inválido. Use "chat" ou "whatsapp".' });
        }

        try {
            const mensagens = await ChatIaModel.listar({ canal, busca, limit, offset });
            res.json({ mensagens, limit, offset });
        } catch (error) {
            logger.error('[Admin] Erro ao listar mensagens do chat IA:', error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },
};

module.exports = ChatIaController;
