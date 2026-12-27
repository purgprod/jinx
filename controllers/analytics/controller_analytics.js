// controllers/analytics/controller_analytics.js
'use strict';

const logger = require('../../logger');
const FinanceiroModel = require('../../models/analytics/model_analytics_financeiro');
const AquisicaoModel   = require('../../models/analytics/model_analytics_aquisicao');
const ContasInternasModel = require('../../models/analytics/model_contas_internas');

function erro(res, rota, err) {
    logger.error(`[Analytics] Erro em ${rota}`, { erro: err.message, stack: err.stack });
    return res.status(500).json({ error: 'Erro interno ao calcular métricas.' });
}

const AnalyticsController = {
    async financeiro(req, res) {
        try {
            const meses = Math.min(24, Math.max(3, parseInt(req.query.meses, 10) || 12));
            const [resumo, porMes, novosDepositantes, cenarios, conversao] = await Promise.all([
                FinanceiroModel.resumo(),
                FinanceiroModel.porMes(meses),
                FinanceiroModel.novosDepositantesPorMes(meses),
                FinanceiroModel.cenarios(),
                FinanceiroModel.diasAteConversao(),
            ]);
            return res.json({ resumo, por_mes: porMes, novos_depositantes_por_mes: novosDepositantes, cenarios, conversao });
        } catch (err) { return erro(res, 'financeiro', err); }
    },

    async aquisicao(req, res) {
        try {
            const meses = Math.min(24, Math.max(3, parseInt(req.query.meses, 10) || 12));
            const [funil, coortes, tempo] = await Promise.all([
                AquisicaoModel.funil(),
                AquisicaoModel.coortesPorMes(meses),
                AquisicaoModel.tempoAteConversao(),
            ]);
            return res.json({ funil, coortes, tempo_ate_conversao: tempo });
        } catch (err) { return erro(res, 'aquisicao', err); }
    },

    async listarContasInternas(_req, res) {
        try { return res.json(await ContasInternasModel.listar()); }
        catch (err) { return erro(res, 'listarContasInternas', err); }
    },

    async adicionarContaInterna(req, res) {
        try {
            const usuarioId = parseInt(req.body.usuario_id, 10);
            const motivo = String(req.body.motivo || '').trim();
            if (!usuarioId || usuarioId <= 0) return res.status(400).json({ error: 'usuario_id inválido.' });
            if (!motivo) return res.status(400).json({ error: 'Informe o motivo.' });
            await ContasInternasModel.adicionar(usuarioId, motivo);
            logger.info('[Analytics] Conta interna adicionada', { usuarioId, por: req.session.user.id });
            return res.status(201).json({ success: true });
        } catch (err) {
            if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_NO_REFERENCED_ROW') {
                return res.status(400).json({ error: 'Usuário não encontrado.' });
            }
            return erro(res, 'adicionarContaInterna', err);
        }
    },

    async removerContaInterna(req, res) {
        try {
            const usuarioId = parseInt(req.params.id, 10);
            const ok = await ContasInternasModel.remover(usuarioId);
            if (!ok) return res.status(404).json({ error: 'Não encontrada.' });
            logger.info('[Analytics] Conta interna removida', { usuarioId, por: req.session.user.id });
            return res.json({ success: true });
        } catch (err) { return erro(res, 'removerContaInterna', err); }
    },
};

module.exports = AnalyticsController;
