// routes/route_analytics.js
'use strict';

const express = require('express');
const router = express.Router();
const { checkIsAdmin } = require('../middleware/auth');
const AnalyticsController = require('../controllers/analytics/controller_analytics');

router.use('/api/admin/analytics', checkIsAdmin);

router.get('/api/admin/analytics/financeiro', AnalyticsController.financeiro);
router.get('/api/admin/analytics/aquisicao', AnalyticsController.aquisicao);

router.get('/api/admin/analytics/contas-internas', AnalyticsController.listarContasInternas);
router.post('/api/admin/analytics/contas-internas', AnalyticsController.adicionarContaInterna);
router.delete('/api/admin/analytics/contas-internas/:id', AnalyticsController.removerContaInterna);

module.exports = router;
