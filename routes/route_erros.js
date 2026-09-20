const express = require('express');
const router  = express.Router();
const ErrosClienteController = require('../controllers/erros/controller_erros_cliente');
const { erroReportarLimiter } = require('../middleware/rate_limiters');

// Sem middleware de autenticação de propósito — precisa aceitar erro
// reportado mesmo antes do login (ex: crash na tela de login). O
// usuario_id é usado só se já existir sessão (ver controller). COM rate
// limit — sem isso, esse endpoint aberto vira vetor de abuso (cada mensagem
// "nova" cria ticket + dispara webhook pro n8n).
router.post('/api/v1/erros/reportar', erroReportarLimiter, ErrosClienteController.reportar);

module.exports = router;
