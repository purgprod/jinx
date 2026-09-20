// routes/route_pix_automatico.js
'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param } = require('express-validator');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const Controller = require('../controllers/pix_automatico/controller_pix_automatico');
const Webhook    = require('../controllers/pix_automatico/controller_webhook_pix_automatico');

// ─── Webhooks (sem sessão; ver segurança no controller) ──────────────────────
// A Efí acrescenta /rec e /cobr à URL cadastrada.
// A Efí também dispara uma notificação de teste na URL base ao registrar o webhook.
router.post('/api/pix-automatico/webhook/:segredo', express.json({ limit: '200kb' }), Webhook.receberTeste);
router.post('/api/pix-automatico/webhook/:segredo/rec',  express.json({ limit: '200kb' }), Webhook.receberRec);
router.post('/api/pix-automatico/webhook/:segredo/cobr', express.json({ limit: '200kb' }), Webhook.receberCobr);

// ─── App (usuário logado) ────────────────────────────────────────────────────
router.use('/api/v1/pix-automatico', authMiddleware.checkAuthenticated);

const limiteAutorizar = rateLimit({
    windowMs: 15 * 60 * 1000, max: 10,
    keyGenerator: (req) => `u${req.session?.user?.id || 'anon'}`,
    message: { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
    standardHeaders: true, legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
});

router.get('/api/v1/pix-automatico', Controller.listar);
router.get('/api/v1/pix-automatico/elegiveis', Controller.elegiveis);
router.get('/api/v1/pix-automatico/objetivos/:objetivo_id', [param('objetivo_id').isInt({ gt: 0 })], Controller.statusObjetivo);
router.post('/api/v1/pix-automatico/autorizar', limiteAutorizar, [
    body('objetivo_id').isInt({ gt: 0 }).withMessage('Objetivo inválido.'),
    body('dia').isIn([1, 10, 15, 20]).withMessage('Escolha o dia 01, 10, 15 ou 20.'),
], Controller.autorizar);
router.get('/api/v1/pix-automatico/:id/detalhes', [param('id').isInt({ gt: 0 })], Controller.detalhes);
router.get('/api/v1/pix-automatico/:id/status', [param('id').isInt({ gt: 0 })], Controller.status);
router.delete('/api/v1/pix-automatico/:id', [param('id').isInt({ gt: 0 })], Controller.cancelar);

// ─── Painel Jinx (staff) ─────────────────────────────────────────────────────
router.use('/api/admin/pix-automatico', authMiddleware.checkIsAdmin);
router.get('/api/admin/pix-automatico/resumo', Controller.adminResumo);
router.get('/api/admin/pix-automatico/recorrencias', Controller.adminRecorrencias);
router.get('/api/admin/pix-automatico/cobrancas', Controller.adminCobrancas);
router.get('/api/admin/pix-automatico/eventos', Controller.adminEventos);
router.post('/api/admin/pix-automatico/convite', Controller.adminConvite);
router.post('/api/admin/pix-automatico/executar/criar-cobrancas', Controller.adminExecutarCriacao);
router.post('/api/admin/pix-automatico/executar/sincronizar', Controller.adminExecutarSincronizacao);
router.post('/api/admin/pix-automatico/webhooks/registrar', Controller.adminRegistrarWebhooks);

module.exports = router;
