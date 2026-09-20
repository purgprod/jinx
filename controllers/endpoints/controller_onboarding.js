// controllers/endpoints/controller_onboarding.js
const OnboardingModel = require('../../models/onboarding/model_onboarding');
const logger = require('../../logger');

const OnboardingController = {
    // GET /api/v1/onboarding
    async getEtapa(req, res) {
        const { id: usuario_id } = req.session.user;
        try {
            const estado = await OnboardingModel.buscar(usuario_id);
            res.json(estado);
        } catch (error) {
            logger.error(`[Onboarding] Erro ao buscar etapa. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao buscar progresso do tour.' });
        }
    },

    // POST /api/v1/onboarding/avancar { etapaAtual }
    async avancar(req, res) {
        const { id: usuario_id } = req.session.user;
        const { etapaAtual } = req.body;
        if (!etapaAtual || typeof etapaAtual !== 'string') {
            return res.status(400).json({ error: 'etapaAtual é obrigatório.' });
        }
        try {
            const proxima = await OnboardingModel.avancar(usuario_id, etapaAtual);
            res.json({ etapa: proxima });
        } catch (error) {
            logger.error(`[Onboarding] Erro ao avançar etapa. usuario_id=${usuario_id}, etapaAtual=${etapaAtual}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao avançar o tour.' });
        }
    },

    // POST /api/v1/onboarding/pular
    async pular(req, res) {
        const { id: usuario_id } = req.session.user;
        try {
            await OnboardingModel.pular(usuario_id);
            res.json({ success: true });
        } catch (error) {
            logger.error(`[Onboarding] Erro ao pular tour. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao pular o tour.' });
        }
    },

    // POST /api/v1/onboarding/reiniciar
    async reiniciar(req, res) {
        const { id: usuario_id } = req.session.user;
        try {
            const etapa = await OnboardingModel.reiniciar(usuario_id);
            res.json({ etapa });
        } catch (error) {
            logger.error(`[Onboarding] Erro ao reiniciar tour. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ error: 'Erro interno ao reiniciar o tour.' });
        }
    },
};

module.exports = OnboardingController;
