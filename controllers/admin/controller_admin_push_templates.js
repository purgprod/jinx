const PushTemplatesModel = require('../../models/push/model_push_templates');
const { enviarPushTemplate } = require('../../services/push_service');
const logger = require('../../logger');

const TIPO_REGEX = /^[a-z0-9_]+$/;

const AdminPushTemplatesController = {
    async listar(_req, res) {
        try {
            const templates = await PushTemplatesModel.listar();
            res.json(templates);
        } catch (error) {
            logger.error('[Admin] Erro ao listar templates de push:', error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async criar(req, res) {
        const { tipo, titulo, corpo, escopo } = req.body;
        if (!tipo || !titulo || !corpo) {
            return res.status(400).json({ error: 'Informe tipo, título e corpo.' });
        }
        if (!TIPO_REGEX.test(tipo)) {
            return res.status(400).json({ error: 'Tipo deve conter só letras minúsculas, números e underscore.' });
        }
        if (!['individual', 'broadcast'].includes(escopo)) {
            return res.status(400).json({ error: 'Escopo deve ser "individual" ou "broadcast".' });
        }
        try {
            await PushTemplatesModel.criar({ tipo, titulo, corpo, escopo });
            logger.info(`[Admin] Template de push criado. tipo=${tipo}, escopo=${escopo}`);
            res.json({ success: true });
        } catch (error) {
            const duplicado = error.code === 'ER_DUP_ENTRY';
            if (!duplicado) logger.error('[Admin] Erro ao criar template de push:', error);
            res.status(duplicado ? 409 : 500).json({
                error: duplicado ? 'Já existe um template com esse tipo.' : 'Erro interno.',
            });
        }
    },

    async atualizar(req, res) {
        const { tipo } = req.params;
        const { titulo, corpo, ativo } = req.body;
        if (!titulo || !corpo) {
            return res.status(400).json({ error: 'Informe título e corpo.' });
        }
        try {
            const linhas = await PushTemplatesModel.atualizar(tipo, { titulo, corpo, ativo });
            if (linhas === 0) return res.status(404).json({ error: 'Template não encontrado.' });
            logger.info(`[Admin] Template de push atualizado. tipo=${tipo}`);
            res.json({ success: true });
        } catch (error) {
            logger.error('[Admin] Erro ao atualizar template de push:', error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    // Dispara agora um template broadcast pra todo mundo que tem token registrado.
    // Só funciona pra templates de escopo 'broadcast' — os individuais são disparados
    // pelo próprio fluxo de negócio (depósito, saque, etc.), não manualmente.
    async enviarBroadcast(req, res) {
        const { tipo } = req.params;
        const variaveis = req.body?.variaveis ?? {};
        try {
            const template = await PushTemplatesModel.buscarPorTipo(tipo);
            if (!template) return res.status(404).json({ error: 'Template não encontrado.' });
            if (template.escopo !== 'broadcast') {
                return res.status(400).json({ error: 'Esse template não é do tipo broadcast.' });
            }
            if (!template.ativo) {
                return res.status(400).json({ error: 'Esse template está inativo. Ative antes de enviar.' });
            }
            await enviarPushTemplate(tipo, variaveis);
            logger.info(`[Admin] Push broadcast disparado manualmente. tipo=${tipo}`);
            res.json({ success: true });
        } catch (error) {
            logger.error('[Admin] Erro ao disparar broadcast:', error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },
};

module.exports = AdminPushTemplatesController;
