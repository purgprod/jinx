const express = require('express');
const router  = express.Router();
const { param } = require('express-validator');
const authMiddleware = require('../middleware/auth');
const ResumoSemanalController = require('../controllers/rotinas/controller_resumo_semanal');

router.get(
    '/api/v1/resumo-semanal/:id',
    authMiddleware.checkAuthenticated,
    [param('id').isInt({ gt: 0 }).withMessage('ID inválido.')],
    ResumoSemanalController.buscar
);

module.exports = router;
