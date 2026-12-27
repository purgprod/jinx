// routes/route_financeiro.js
// Rotas do app para o módulo Financeiro (Sona Financeiro Pro/Basic). O Jinx
// é só a ponte: confere login, confere que é o próprio dono dos dados,
// confere se o módulo está habilitado, e repassa pra Sona com a chave.

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { verificarFinanceiroHabilitado } = require('../middleware/verificar_financeiro_habilitado');
const FinanceiroController = require('../controllers/endpoints/controller_financeiro');

// Passar a lista de paths explicitamente pro router.use (em vez de deixá-lo
// "bare") é necessário pra verificarDono('id') encontrar req.params.id —
// mesmo padrão usado em route_endpoints.js com ROTAS_DO_PROPRIO_USUARIO.
const FINANCEIRO_ROTAS = [
    '/api/v1/financeiro-resumo/:id',
    '/api/v1/financeiro-lancamentos/:id',
    '/api/v1/financeiro-categorias/:id',
    '/api/v1/financeiro-uso/:id',
    '/api/v1/financeiro-lancamento-criar/:id',
    '/api/v1/financeiro-lancamento-corrigir/:id',
    '/api/v1/financeiro-lancamento-apagar/:id',
    '/api/v1/financeiro-lancamento-valor/:id',
    '/api/v1/financeiro-recorrente-alterar/:id',
    '/api/v1/financeiro-cartoes/:id',
    '/api/v1/financeiro-vales/:id',
    '/api/v1/financeiro-vale-saldo/:id',
    '/api/v1/financeiro-meses/:id',
    '/api/v1/financeiro-lancamento-pagar/:id',
];

router.use(FINANCEIRO_ROTAS, authMiddleware.checkAuthenticated);
router.use(FINANCEIRO_ROTAS, authMiddleware.verificarDono('id'));
router.use(FINANCEIRO_ROTAS, verificarFinanceiroHabilitado);

router.get('/api/v1/financeiro-resumo/:id', FinanceiroController.getResumo);
router.get('/api/v1/financeiro-lancamentos/:id', FinanceiroController.getLancamentos);
router.get('/api/v1/financeiro-categorias/:id', FinanceiroController.getCategorias);
router.get('/api/v1/financeiro-uso/:id', FinanceiroController.getUso);
router.post('/api/v1/financeiro-lancamento-criar/:id', FinanceiroController.criarLancamento);
router.post('/api/v1/financeiro-lancamento-corrigir/:id', FinanceiroController.corrigirLancamento);
router.post('/api/v1/financeiro-lancamento-apagar/:id', FinanceiroController.apagarLancamento);
router.post('/api/v1/financeiro-lancamento-valor/:id', FinanceiroController.informarValorLancamento);
router.post('/api/v1/financeiro-recorrente-alterar/:id', FinanceiroController.alterarRecorrente);
router.get('/api/v1/financeiro-cartoes/:id', FinanceiroController.getCartoes);
router.get('/api/v1/financeiro-vales/:id', FinanceiroController.getVales);
router.post('/api/v1/financeiro-vale-saldo/:id', FinanceiroController.informarSaldoVale);
router.get('/api/v1/financeiro-meses/:id', FinanceiroController.getMeses);
router.post('/api/v1/financeiro-lancamento-pagar/:id', FinanceiroController.pagarLancamento);

module.exports = router;
