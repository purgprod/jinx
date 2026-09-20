const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const PushTokenController = require('../controllers/endpoints/controller_push_token');
const NotificacoesController = require('../controllers/endpoints/controller_notificacoes');

router.post(
    '/api/v1/push-token',
    authMiddleware.checkAuthenticated,
    PushTokenController.registrar
);

router.delete(
    '/api/v1/push-token',
    authMiddleware.checkAuthenticated,
    PushTokenController.remover
);

router.get(
    '/api/v1/notificacoes/ultima-nao-vista',
    authMiddleware.checkAuthenticated,
    NotificacoesController.getUltimaNaoVista
);

router.post(
    '/api/v1/notificacoes/:id/marcar-vista',
    authMiddleware.checkAuthenticated,
    NotificacoesController.marcarVista
);

router.get(
    '/api/v1/notificacoes/historico',
    authMiddleware.checkAuthenticated,
    NotificacoesController.getHistorico
);

module.exports = router;
