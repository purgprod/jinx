const express = require('express');
const router  = express.Router();
const authWebhook = require('../middleware/auth_webhook');
const RelatorioGerencialController    = require('../controllers/webhook/controller_relatorio_gerencial');
const NamiController                  = require('../controllers/webhook/controller_nami');
const ProximaReuniaoCopomController   = require('../controllers/webhook/controller_proxima_reuniao_copom');
const DadosUsuarioController          = require('../controllers/webhook/controller_dados_usuario');
const WebhookCriarObjetivoController  = require('../controllers/webhook/controller_webhook_criar_objetivo');
const MetasVencidasUsuarioController  = require('../controllers/webhook/controller_metas_vencidas_usuario');
const RankingGlobalController         = require('../controllers/webhook/controller_ranking_global');
const ErrosTicketController           = require('../controllers/webhook/controller_erros_ticket');

router.get('/api/webhook/relatorio-gerencial',    authWebhook, RelatorioGerencialController.getRelatorio);
router.get('/api/webhook/proxima-reuniao-copom',  authWebhook, ProximaReuniaoCopomController.get);
router.get('/api/webhook/usuario/:usuario_id',    authWebhook, DadosUsuarioController.get);
router.post('/api/webhook/criar-objetivo/:usuario_id', authWebhook, WebhookCriarObjetivoController.execute);

router.get('/api/webhook/nami/usuarios/:usuario_id/metas-vencidas', authWebhook, MetasVencidasUsuarioController.get);
router.get('/api/webhook/ranking-global', authWebhook, RankingGlobalController.get);

router.get('/api/webhook/nami/pendentes',                 authWebhook, NamiController.getPendentes);
router.put('/api/webhook/nami/:id/enviado',              authWebhook, NamiController.marcarEnviado);
router.put('/api/webhook/nami/:id/falhou',               authWebhook, NamiController.marcarFalhou);
router.post('/api/webhook/nami/verificar-metas-mensais',       authWebhook, NamiController.verificarMetasMensais);
router.get('/api/webhook/nami/usuarios/por-celular',                authWebhook, NamiController.buscarPorCelular);
router.post('/api/webhook/nami/usuarios/:usuario_id/pix/cobrar',    authWebhook, NamiController.criarPix);
router.put('/api/webhook/nami/usuarios/:usuario_id/toggle',         authWebhook, NamiController.toggleNami);
router.post('/api/webhook/nami/log-mensagem',                       authWebhook, NamiController.logMensagem);
router.get('/api/webhook/nami/rotinas-status',                      authWebhook, NamiController.getRotinasStatus);

router.get("/api/webhook/nami/arquivo-codigo", authWebhook, NamiController.arquivoCodigo);
router.get("/api/webhook/nami/logs-recentes",  authWebhook, NamiController.logsRecentes);

// Sistema de tickets de erro — agrupa erros inesperados (5xx, falha de
// rede, crash de tela) por assinatura; o n8n chama "resolver" quando
// identifica/corrige o problema (dispara push pra todo usuário afetado
// ainda não notificado), e "usuario/:usuarioId" quando o chat de suporte
// precisa responder sobre um problema em aberto daquele usuário.
router.post('/api/webhook/nami/erros/:ticketId/resolver', authWebhook, ErrosTicketController.resolver);
router.get('/api/webhook/nami/erros/usuario/:usuarioId',  authWebhook, ErrosTicketController.buscarPorUsuario);

module.exports = router;
