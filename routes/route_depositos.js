// routes/route_depositos.js
const express = require('express');
const router  = express.Router();
const { checkIsAdmin } = require('../middleware/auth');

const BuscarDepositosPendentesController = require('../controllers/depositos/controller_buscar_depositos_pendentes');
const ExecutarDepositoController         = require('../controllers/depositos/controller_deposito_executar.js');
const WebhookPixEfiController            = require('../controllers/depositos/controller_webhook_pix_efi');

// Rota para carregar a lista de depósitos pendentes (painel Jinx)
router.get('/api/depositos/buscar-depositos-pendentes', checkIsAdmin, BuscarDepositosPendentesController.getDepositosPendentes);

// Rota para executar um depósito pendente manualmente (painel Jinx)
// checkIsAdmin aqui é crítico: esse endpoint credita saldo na carteira do usuário.
router.post('/api/depositos/executar/:id', checkIsAdmin, ExecutarDepositoController.execute);

// Webhook Efí Bank — sem autenticação de sessão (chamado diretamente pelo Efí)
// Validação feita internamente via token no header 'x-efi-webhook-token'
// A Efí envia notificações de Pix recebido para {webhookUrl}/pix (sufixo obrigatório da API)
router.post('/api/pix/webhook', express.json(), WebhookPixEfiController.receberWebhook);
router.post('/api/pix/webhook/pix', express.json(), WebhookPixEfiController.receberWebhook);

// (O webhook do Pix Automático agora está em routes/route_pix_automatico.js)

module.exports = router;
