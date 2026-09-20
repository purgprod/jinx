const PushTokensModel = require('../../models/push/model_push_tokens');
const logger = require('../../logger');

const PushTokenController = {
    /**
     * POST /api/v1/push-token
     * Registra (ou atualiza o dono) o token de push do dispositivo. Requer sessão autenticada.
     */
    async registrar(req, res) {
        const { id: usuario_id } = req.session.user;
        const { token, plataforma } = req.body;

        if (!token || typeof token !== 'string') {
            return res.status(400).json({ success: false, message: 'Campo "token" obrigatório.' });
        }
        if (plataforma !== 'android' && plataforma !== 'ios') {
            return res.status(400).json({ success: false, message: 'Campo "plataforma" deve ser "android" ou "ios".' });
        }

        try {
            await PushTokensModel.registrar(usuario_id, token, plataforma);
            res.json({ success: true });
        } catch (error) {
            logger.error(`[Push] Erro ao registrar token. usuario_id=${usuario_id}`, { erro: error.message });
            res.status(500).json({ success: false, message: 'Erro interno ao registrar token.' });
        }
    },

    /**
     * DELETE /api/v1/push-token
     * Remove o token do dispositivo (chamado no logout, pra não notificar quem já saiu da conta).
     */
    async remover(req, res) {
        const { token } = req.body;
        if (!token || typeof token !== 'string') {
            return res.status(400).json({ success: false, message: 'Campo "token" obrigatório.' });
        }

        try {
            await PushTokensModel.remover(token);
            res.json({ success: true });
        } catch (error) {
            logger.error('[Push] Erro ao remover token:', { erro: error.message });
            res.status(500).json({ success: false, message: 'Erro interno ao remover token.' });
        }
    },
};

module.exports = PushTokenController;
