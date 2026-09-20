// routes/route_ecossistema.js

const express = require('express');
const router = express.Router();
const { checkIsAdmin } = require('../middleware/auth');
const PurgTokensController = require('../controllers/ecossistema/controller_tokens_purg');
const PurgDadosFinanceirosController = require('../controllers/ecossistema/controller_dadosfinanceiros_purg');
const PurgDadosFinanceirosHistoricosController = require('../controllers/ecossistema/controller_dadosfinanceiroshistoricos_purg');
const PurgDadosRendimentosHistoricosController = require('../controllers/ecossistema/controller_dadosrendimentoshistoricos_purg');
const EcossistemaTokensController = require('../controllers/ecossistema/controller_tokens_ecossistema');
const EcossistemaDadosFinanceirosController = require('../controllers/ecossistema/controller_dadosfinanceiros_ecossistema');
const EcossistemaDadosFinanceirosHistoricosController = require('../controllers/ecossistema/controller_dadosfinanceiroshistoricos_ecossistema');
const EcossistemaDadosRendimentosHistoricosController = require('../controllers/ecossistema/controller_dadosrendimentoshistoricos_ecossistema');
const EcossistemaSaquesController = require('../controllers/ecossistema/controller_saques_ecossistema');
const EcossistemaTransacaoController = require('../controllers/ecossistema/controller_transacao_ecossistema');
const EcossistemaDepositosController = require('../controllers/ecossistema/controller_depositos_ecossistema');
const EcossistemaSaquesHistoricosController = require('../controllers/ecossistema/controller_saqueshistoricos_ecossistema');
const EcossistemaDepositosHistoricosController = require('../controllers/ecossistema/controller_depositoshistoricos_ecossistema');

// Rota para obter o total de saques do ecossistema
router.get('/api/ecossistema/:id/dados-saques', checkIsAdmin, EcossistemaSaquesController.getSaques);

// Rota para obter o total de depositos do ecossistema
router.get('/api/ecossistema/:id/dados-depositos', checkIsAdmin, EcossistemaDepositosController.getDepositos);

// Rota para obter tokens do ecossistema
router.get('/api/ecossistema/:id/tokens', checkIsAdmin, EcossistemaTokensController.getUserTokens);

// Rota para obter os últimos dados financeiros do ecossistema
router.get('/api/ecossistema/:id/ultimos-dados-financeiros', checkIsAdmin, EcossistemaDadosFinanceirosController.getUltimosDadosFinanceiros);

// Rota para obter os dados de valor de carteira históricos do ecossistema
router.get('/api/ecossistema/:id/dados-financeiros-historicos', checkIsAdmin, EcossistemaDadosFinanceirosHistoricosController.getDadosFinanceirosHistoricos);

// Rota para obter os dados de rendimentos históricos do ecossistema
router.get('/api/ecossistema/:id/dados-financeiros-rendimentos-historicos', checkIsAdmin, EcossistemaDadosRendimentosHistoricosController.getDadosRendimentosHistoricos);

// Rota para obter os dados de saques históricos do ecossistema
router.get('/api/ecossistema/:id/dados-saques-historicos', checkIsAdmin, EcossistemaSaquesHistoricosController.getSaquesHistoricos);

// Rota para obter os dados de depositos históricos do ecossistema
router.get('/api/ecossistema/:id/dados-depositos-historicos', checkIsAdmin, EcossistemaDepositosHistoricosController.getDepositosHistoricos);

// Rota para obter os dados de transação do ecossistema
router.get('/api/ecossistema/:id/transacao', checkIsAdmin, EcossistemaTransacaoController.getTransacao);

// Rota para obter tokens da Purg
router.get('/api/purg/:id/tokens', checkIsAdmin, PurgTokensController.getUserTokens);

// Rota para obter os últimos dados financeiros da Purg
router.get('/api/purg/:id/ultimos-dados-financeiros', checkIsAdmin, PurgDadosFinanceirosController.getUltimosDadosFinanceiros);

// Rota para obter os dados de valor de carteira históricos da Purg
router.get('/api/purg/:id/dados-financeiros-historicos', checkIsAdmin, PurgDadosFinanceirosHistoricosController.getDadosFinanceirosHistoricos);

// Rota para obter os dados de rendimentos históricos da Purg
router.get('/api/purg/:id/dados-financeiros-rendimentos-historicos', checkIsAdmin, PurgDadosRendimentosHistoricosController.getDadosRendimentosHistoricos);


module.exports = router;
