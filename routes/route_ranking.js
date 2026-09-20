// routes/route_ranking.js

'use strict';

const express               = require('express');
const router                = express.Router();
const { param }             = require('express-validator');
const authMiddleware        = require('../middleware/auth');
const RankingController     = require('../controllers/ranking/controller_ranking');
const RankingDadosController = require('../controllers/ranking/controller_ranking_dados');

router.use('/api/v1/ranking/*', authMiddleware.checkAuthenticated);

router.get('/api/ranking', authMiddleware.checkAuthenticated, RankingController.getRanking);

// GET /api/v1/ranking/dados/:usuario_id — dados públicos não sensíveis de um usuário no ranking
router.get(
    '/api/v1/ranking/dados/:usuario_id',
    [param('usuario_id').isInt({ gt: 0 }).withMessage('usuario_id inválido.')],
    RankingDadosController.getDadosUsuario
);

// POST /api/v1/ranking/contatos — ranking só dos contatos do celular do usuário (app nativo)
router.post('/api/v1/ranking/contatos', RankingController.getRankingContatos);

// GET /api/v1/ranking/resumo/:usuario_id — top 3 + ~2 acima/abaixo do usuário (mín. 7)
router.get(
    '/api/v1/ranking/resumo/:usuario_id',
    [param('usuario_id').isInt({ gt: 0 }).withMessage('usuario_id inválido.')],
    RankingController.getRankingResumo
);

module.exports = router;
