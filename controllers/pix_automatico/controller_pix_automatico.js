// controllers/pix_automatico/controller_pix_automatico.js
// Endpoints do app (usuário logado) e do painel Jinx (admin) do Pix Automático.
// O dono é SEMPRE a sessão (req.session.user.id) — nunca um id vindo do cliente.

'use strict';

const { validationResult } = require('express-validator');
const logger  = require('../../logger');
const Service = require('../../services/pix_automatico_service');
const Model   = require('../../models/pix_automatico/model_pix_automatico');
const Efi     = require('../../services/efi_pix_automatico');

function tratarErro(res, err, contexto) {
    if (err instanceof Service.PixAutoErro) {
        return res.status(err.status).json({ error: err.message, codigo: err.codigo, ...(err.extras || {}) });
    }
    logger.error(`[PixAuto] ${contexto}`, { erro: err.message, stack: err.stack });
    return res.status(500).json({ error: 'Erro interno. Tente novamente em instantes.' });
}

// Devolve true (e já responde 400) quando a validação da rota falhou.
function invalido(req, res) {
    const erros = validationResult(req);
    if (erros.isEmpty()) return false;
    res.status(400).json({ error: erros.array()[0].msg });
    return true;
}

const PixAutomaticoController = {
    // GET /api/v1/pix-automatico/objetivos/:objetivo_id
    async statusObjetivo(req, res) {
        if (invalido(req, res)) return;
        try {
            const dados = await Service.statusDoUsuario(req.session.user.id, Number(req.params.objetivo_id));
            return res.json(dados);
        } catch (err) { return tratarErro(res, err, 'statusObjetivo'); }
    },

    // POST /api/v1/pix-automatico/autorizar  { objetivo_id, dia }
    async autorizar(req, res) {
        if (invalido(req, res)) return;
        try {
            const dados = await Service.iniciarAutorizacao(req.session.user.id, Number(req.body.objetivo_id), Number(req.body.dia));
            return res.status(201).json(dados);
        } catch (err) { return tratarErro(res, err, 'autorizar'); }
    },

    // GET /api/v1/pix-automatico/:id/status — o app consulta enquanto espera a autorização no banco
    async status(req, res) {
        if (invalido(req, res)) return;
        try {
            return res.json(await Service.statusRecorrencia(req.session.user.id, Number(req.params.id)));
        } catch (err) { return tratarErro(res, err, 'status'); }
    },

    // GET /api/v1/pix-automatico/:id/detalhes — como o débito automático está configurado
    async detalhes(req, res) {
        if (invalido(req, res)) return;
        try { return res.json(await Service.detalhesDaRecorrencia(req.session.user.id, Number(req.params.id))); }
        catch (err) { return tratarErro(res, err, 'detalhes'); }
    },

    // DELETE /api/v1/pix-automatico/:id
    async cancelar(req, res) {
        if (invalido(req, res)) return;
        try {
            return res.json(await Service.cancelarPeloUsuario(req.session.user.id, Number(req.params.id)));
        } catch (err) { return tratarErro(res, err, 'cancelar'); }
    },

    // GET /api/v1/pix-automatico/elegiveis — hub do app: objetivos e situação do débito automático
    async elegiveis(req, res) {
        try { return res.json(await Service.listarElegiveis(req.session.user.id)); }
        catch (err) { return tratarErro(res, err, 'elegiveis'); }
    },

    // GET /api/v1/pix-automatico
    async listar(req, res) {
        try {
            return res.json({ disponivel: Service.ativo(), recorrencias: await Model.listarRecorrenciasDoUsuario(req.session.user.id) });
        } catch (err) { return tratarErro(res, err, 'listar'); }
    },

    // ─── Admin ──────────────────────────────────────────────────────────────
    async adminResumo(_req, res) {
        try {
            const resumo = await Model.resumo();
            return res.json({ ...resumo, ativo: Service.ativo(), webhook_configurado: !!process.env.PIX_AUTOMATICO_WEBHOOK_SECRET });
        } catch (err) { return tratarErro(res, err, 'adminResumo'); }
    },
    async adminRecorrencias(_req, res) {
        try { return res.json(await Model.listarRecorrenciasAdmin()); } catch (err) { return tratarErro(res, err, 'adminRecorrencias'); }
    },
    async adminCobrancas(_req, res) {
        try { return res.json(await Model.listarCobrancasAdmin()); } catch (err) { return tratarErro(res, err, 'adminCobrancas'); }
    },
    async adminEventos(req, res) {
        try {
            const nivel = ['info', 'warn', 'error'].includes(req.query.nivel) ? req.query.nivel : null;
            return res.json(await Model.listarEventosAdmin({ nivel }));
        } catch (err) { return tratarErro(res, err, 'adminEventos'); }
    },
    async adminConvite(req, res) {
        try {
            const simular = req.body?.simular === true;
            if (!simular) await Model.registrarEvento({ origem: 'admin', tipo: 'convite_solicitado', detalhe: { por: req.session.user.id } });
            return res.json(await Service.rotinaConvite({ simular }));
        } catch (err) { return tratarErro(res, err, 'adminConvite'); }
    },
    async adminExecutarCriacao(req, res) {
        try {
            await Model.registrarEvento({ origem: 'admin', tipo: 'execucao_manual_criar_cobrancas', detalhe: { por: req.session.user.id } });
            return res.json(await Service.rotinaCriarCobrancas());
        } catch (err) { return tratarErro(res, err, 'adminExecutarCriacao'); }
    },
    async adminExecutarSincronizacao(req, res) {
        try {
            await Model.registrarEvento({ origem: 'admin', tipo: 'execucao_manual_sincronizar', detalhe: { por: req.session.user.id } });
            return res.json(await Service.rotinaSincronizar());
        } catch (err) { return tratarErro(res, err, 'adminExecutarSincronizacao'); }
    },
    async adminRegistrarWebhooks(req, res) {
        try {
            const segredo = process.env.PIX_AUTOMATICO_WEBHOOK_SECRET;
            if (!segredo || segredo.length < 32) return res.status(400).json({ error: 'PIX_AUTOMATICO_WEBHOOK_SECRET ausente ou curto (mínimo 32 caracteres).' });
            const url = `https://jinx.purg.com.br/api/pix-automatico/webhook/${segredo}`;
            await Efi.configurarWebhooks(url);
            await Model.registrarEvento({ origem: 'admin', tipo: 'webhooks_registrados', detalhe: { por: req.session.user.id } });
            return res.json({ success: true });
        } catch (err) { return tratarErro(res, err, 'adminRegistrarWebhooks'); }
    },
};

module.exports = PixAutomaticoController;
