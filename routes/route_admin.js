const express = require('express');
const router = express.Router();
const { checkIsAdmin } = require('../middleware/auth');
const AdminDebugController   = require('../controllers/admin/controller_admin_debug');
const AdminFamiliaController = require('../controllers/admin/controller_admin_familia');
const AdminTaxaCdiController = require('../controllers/admin/controller_admin_taxa_cdi');
const AdminPushTemplatesController = require('../controllers/admin/controller_admin_push_templates');
const AdminDashboardController = require('../controllers/admin/controller_admin_dashboard');
const ChatIaController = require('../controllers/admin/controller_chat_ia');
const SaudeUsuariosController = require('../controllers/admin/controller_saude_usuarios');
const AdminErrosController = require('../controllers/admin/controller_admin_erros');

router.get('/api/admin/dashboard', checkIsAdmin, AdminDashboardController.getDashboard);

router.get('/api/admin/saude-usuarios/parque-mensal', checkIsAdmin, SaudeUsuariosController.getParqueMensal);

router.get('/api/admin/chat-ia/estatisticas', checkIsAdmin, ChatIaController.getEstatisticas);
router.get('/api/admin/chat-ia/mensagens', checkIsAdmin, ChatIaController.getMensagens);

router.get('/api/admin/debug/status', checkIsAdmin, AdminDebugController.getStatus);
router.post('/api/admin/debug/toggle', checkIsAdmin, AdminDebugController.toggle);

router.get('/api/admin/familia/vinculos', checkIsAdmin, AdminFamiliaController.listarVinculos);
router.get('/api/admin/familia/convites', checkIsAdmin, AdminFamiliaController.listarConvites);
router.delete('/api/admin/familia/vinculos/:guardiao_id/:tutelado_id', checkIsAdmin, AdminFamiliaController.revogarVinculo);
router.put('/api/admin/familia/convites/:id/cancelar', checkIsAdmin, AdminFamiliaController.cancelarConvite);

router.get('/api/admin/taxa-cdi', checkIsAdmin, AdminTaxaCdiController.get);
router.put('/api/admin/taxa-cdi', checkIsAdmin, AdminTaxaCdiController.atualizar);

router.get('/api/admin/push-templates', checkIsAdmin, AdminPushTemplatesController.listar);
router.post('/api/admin/push-templates', checkIsAdmin, AdminPushTemplatesController.criar);
router.put('/api/admin/push-templates/:tipo', checkIsAdmin, AdminPushTemplatesController.atualizar);
router.post('/api/admin/push-templates/:tipo/enviar', checkIsAdmin, AdminPushTemplatesController.enviarBroadcast);

router.get('/api/admin/erros', checkIsAdmin, AdminErrosController.listar);
router.get('/api/admin/erros/:id', checkIsAdmin, AdminErrosController.detalhar);
router.put('/api/admin/erros/:id/resolver', checkIsAdmin, AdminErrosController.resolver);

module.exports = router;
