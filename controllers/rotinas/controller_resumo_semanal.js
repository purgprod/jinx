'use strict';

const logger = require('../../logger');
const NotificacoesModel = require('../../models/webhook/model_notificacoes');

const ResumoSemanalController = {
    /**
     * GET /api/v1/resumo-semanal/:id
     * Devolve o resumo semanal mais recente do usuário (o mesmo payload já
     * calculado toda semana por controller_nami_resumo_semanal.js) pra tela
     * ResumoSemanal do app mostrar quando a pessoa toca no push.
     */
    async buscar(req, res) {
        const usuarioId = parseInt(req.params.id, 10);

        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const resumo = await NotificacoesModel.buscarUltimoResumoSemanal(usuarioId);
            if (!resumo) {
                return res.status(200).json({ resumo: null });
            }
            return res.status(200).json({
                resumo: { data_criacao: resumo.data_criacao, ...resumo.payload },
            });
        } catch (err) {
            logger.error('[ResumoSemanal] Erro ao buscar resumo semanal', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar resumo semanal.' });
        }
    },
};

module.exports = ResumoSemanalController;
