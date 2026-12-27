# Inventário de rotas HTTP — Jinx

> Arquivo gerado a partir de `routes/*.js` em 2026-12-27 (285 rotas). Ao adicionar/remover rota, atualize a tabela do arquivo correspondente.
> Coluna **Middleware**: middlewares declarados na própria linha da rota. A proteção aplicada por `router.use(...)` aparece no cabeçalho de cada arquivo.
> Rotas de `route_endpoints.js` listadas em `ROTAS_DO_PROPRIO_USUARIO` recebem também `verificarDono('id')`.

Legenda: `Limiter` = rate limiter de `middleware/rate_limiters.js`; `checkIsAdmin` = sessão de funcionário (`req.session.isStaff`); `checkAuthenticated` = qualquer sessão válida.

## `routes/route_admin.js` (19)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/admin/dashboard` | checkIsAdmin | AdminDashboardController.getDashboard |
| GET | `/api/admin/saude-usuarios/parque-mensal` | checkIsAdmin | SaudeUsuariosController.getParqueMensal |
| GET | `/api/admin/chat-ia/estatisticas` | checkIsAdmin | ChatIaController.getEstatisticas |
| GET | `/api/admin/chat-ia/mensagens` | checkIsAdmin | ChatIaController.getMensagens |
| GET | `/api/admin/debug/status` | checkIsAdmin | AdminDebugController.getStatus |
| POST | `/api/admin/debug/toggle` | checkIsAdmin | AdminDebugController.toggle |
| GET | `/api/admin/familia/vinculos` | checkIsAdmin | AdminFamiliaController.listarVinculos |
| GET | `/api/admin/familia/convites` | checkIsAdmin | AdminFamiliaController.listarConvites |
| DELETE | `/api/admin/familia/vinculos/:guardiao_id/:tutelado_id` | checkIsAdmin | AdminFamiliaController.revogarVinculo |
| PUT | `/api/admin/familia/convites/:id/cancelar` | checkIsAdmin | AdminFamiliaController.cancelarConvite |
| GET | `/api/admin/taxa-cdi` | checkIsAdmin | AdminTaxaCdiController.get |
| PUT | `/api/admin/taxa-cdi` | checkIsAdmin | AdminTaxaCdiController.atualizar |
| GET | `/api/admin/push-templates` | checkIsAdmin | AdminPushTemplatesController.listar |
| POST | `/api/admin/push-templates` | checkIsAdmin | AdminPushTemplatesController.criar |
| PUT | `/api/admin/push-templates/:tipo` | checkIsAdmin | AdminPushTemplatesController.atualizar |
| POST | `/api/admin/push-templates/:tipo/enviar` | checkIsAdmin | AdminPushTemplatesController.enviarBroadcast |
| GET | `/api/admin/erros` | checkIsAdmin | AdminErrosController.listar |
| GET | `/api/admin/erros/:id` | checkIsAdmin | AdminErrosController.detalhar |
| PUT | `/api/admin/erros/:id/resolver` | checkIsAdmin | AdminErrosController.resolver |

## `routes/route_analytics.js` (5)
Proteção de router: **checkIsAdmin (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/admin/analytics/financeiro` | — | AnalyticsController.financeiro |
| GET | `/api/admin/analytics/aquisicao` | — | AnalyticsController.aquisicao |
| GET | `/api/admin/analytics/contas-internas` | — | AnalyticsController.listarContasInternas |
| POST | `/api/admin/analytics/contas-internas` | — | AnalyticsController.adicionarContaInterna |
| DELETE | `/api/admin/analytics/contas-internas/:id` | — | AnalyticsController.removerContaInterna |

## `routes/route_assinaturas.js` (8)
Proteção de router: **checkIsAdmin (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/assinaturas/buscar-porcentagem` | — | PorcentagemAssinaturasBuscarController.getPorcentagem |
| PUT | `/api/assinaturas/atualizar-porcentagem` | — | UpdatePorcentagemAssinaturasController.updatePorcentagem |
| GET | `/api/assinaturas/:id/dados-pagamentos-assinaturas-historicos` | — | PagamentosAssinaturasHistoricoController.getPagamentosAssinaturasHistoricos |
| GET | `/api/assinaturas/:id/dados-pagamentos-assinaturas-total` | — | PagamentosAssinaturasTotalController.getPagamentosAssinaturasTotal |
| GET | `/api/assinaturas/dados-planos-assinaturas-historicos` | — | PlanosAssinaturasHistoricoController.getPlanosAssinaturasHistoricos |
| PUT | `/api/assinaturas/atualizar-assinatura/:id` | — | UpdateAssinaturaClienteController.updateAssinaturaCliente |
| GET | `/api/assinaturas/dados-total-usuarios-pro` | — | UsuariosProTotalController.getUsuariosProTotal |
| GET | `/api/assinaturas/dados-total-usuarios-basic` | — | UsuariosBasicTotalController.getUsuariosBasicTotal |

## `routes/route_biometria.js` (4)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/biometria/cadastro/iniciar` | checkAuthenticated | BiometriaController.cadastroIniciar |
| POST | `/api/v1/biometria/cadastro/concluir` | checkAuthenticated | BiometriaController.cadastroConcluir |
| POST | `/api/v1/biometria/login/iniciar` | Limiter | BiometriaController.loginIniciar |
| POST | `/api/v1/biometria/login/concluir` | Limiter | BiometriaController.loginConcluir |

## `routes/route_depositos.js` (4)
`/api/pix/webhook*`: nginx com mTLS (`ssl_verify_client optional` + CA Efí) + token `EFI_WEBHOOK_TOKEN`; o corpo nunca é confiável — tudo é reconfirmado na Efí.

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/depositos/buscar-depositos-pendentes` | checkIsAdmin | BuscarDepositosPendentesController.getDepositosPendentes |
| POST | `/api/depositos/executar/:id` | checkIsAdmin | ExecutarDepositoController.execute |
| POST | `/api/pix/webhook` | — | WebhookPixEfiController.receberWebhook |
| POST | `/api/pix/webhook/pix` | — | WebhookPixEfiController.receberWebhook |

## `routes/route_ecossistema.js` (13)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/ecossistema/:id/dados-saques` | checkIsAdmin | EcossistemaSaquesController.getSaques |
| GET | `/api/ecossistema/:id/dados-depositos` | checkIsAdmin | EcossistemaDepositosController.getDepositos |
| GET | `/api/ecossistema/:id/tokens` | checkIsAdmin | EcossistemaTokensController.getUserTokens |
| GET | `/api/ecossistema/:id/ultimos-dados-financeiros` | checkIsAdmin | EcossistemaDadosFinanceirosController.getUltimosDadosFinanceiros |
| GET | `/api/ecossistema/:id/dados-financeiros-historicos` | checkIsAdmin | EcossistemaDadosFinanceirosHistoricosController.getDadosFinanceirosHistoricos |
| GET | `/api/ecossistema/:id/dados-financeiros-rendimentos-historicos` | checkIsAdmin | EcossistemaDadosRendimentosHistoricosController.getDadosRendimentosHistoricos |
| GET | `/api/ecossistema/:id/dados-saques-historicos` | checkIsAdmin | EcossistemaSaquesHistoricosController.getSaquesHistoricos |
| GET | `/api/ecossistema/:id/dados-depositos-historicos` | checkIsAdmin | EcossistemaDepositosHistoricosController.getDepositosHistoricos |
| GET | `/api/ecossistema/:id/transacao` | checkIsAdmin | EcossistemaTransacaoController.getTransacao |
| GET | `/api/purg/:id/tokens` | checkIsAdmin | PurgTokensController.getUserTokens |
| GET | `/api/purg/:id/ultimos-dados-financeiros` | checkIsAdmin | PurgDadosFinanceirosController.getUltimosDadosFinanceiros |
| GET | `/api/purg/:id/dados-financeiros-historicos` | checkIsAdmin | PurgDadosFinanceirosHistoricosController.getDadosFinanceirosHistoricos |
| GET | `/api/purg/:id/dados-financeiros-rendimentos-historicos` | checkIsAdmin | PurgDadosRendimentosHistoricosController.getDadosRendimentosHistoricos |

## `routes/route_emblemas.js` (6)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/emblemas/buscar-porcentagem` | checkIsAdmin | PorcentagemEmblemasBuscarController.getPorcentagem |
| PUT | `/api/emblemas/atualizar-porcentagem` | checkIsAdmin | UpdatePorcentagemEmblemasController.updatePorcentagem |
| GET | `/api/emblemas/:id/dados-emblemas-total` | checkIsAdmin | EmblemasTotalController.getEmblemasTotal |
| GET | `/api/emblemas/:id/dados-pagamentos-emblemas-total` | checkIsAdmin | PagamentosEmblemasTotalController.getPagamentosEmblemasTotal |
| GET | `/api/emblemas/:id/dados-pagamentos-emblemas-historicos` | checkIsAdmin | PagamentosEmblemasHistoricosController.getPagamentosEmblemasHistoricos |
| GET | `/api/emblemas/:id/dados-emblemas-totais-historicos` | checkIsAdmin | BuscarEmblemasTotaisHistoricosController.getEmblemasHistoricos |

## `routes/route_endpoints.js` (46)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/tipo-acesso` | Limiter | TipoAcessoController.getTipoAcesso |
| POST | `/api/v1/login` | Limiter | AuthController.login |
| POST | `/api/v1/register` | Limiter | AuthController.register |
| POST | `/api/v1/cadastro` | Limiter | CadastroUsuarioController.cadastrarUsuario |
| POST | `/api/v1/recuperar-senha` | Limiter | (inline) |
| POST | `/api/v1/nova-senha` | Limiter | (inline) |
| POST | `/api/v1/validar-codigo` | Limiter | (inline) |
| PUT | `/api/v1/preferencia-login/:id` | checkAuthenticated | TipoAcessoController.setPreferenciaLogin |
| POST | `/api/v1/logout` | checkAuthenticated | AuthController.logout |
| POST | `/api/v1/check-session` | checkAuthenticated | AuthController.checkSession |
| GET | `/api/v1/saldo/:id` | checkAuthenticated | SaldoController.getSaldo |
| GET | `/api/v1/investido/:id` | checkAuthenticated | InvestidoController.getInvestido |
| GET | `/api/v1/emblemas/:id` | checkAuthenticated | EmblemasController.getEmblemas |
| GET | `/api/v1/carteira/:id` | checkAuthenticated | CarteiraController.getCarteira |
| GET | `/api/v1/dados-cadastro/:id` | checkAuthenticated | DadosCadastroController.getDadosCadastro |
| GET | `/api/v1/dados-empresa/:id` | checkAuthenticated | DadosEmpresaController.getDadosEmpresa |
| GET | `/api/v1/pins-usuario/:id` | checkAuthenticated | PinsUsuarioController.getPinsUsuario |
| GET | `/api/v1/rendimentos-usuario/:id` | checkAuthenticated | RendimentosUsuarioController.getRendimentosUsuario |
| GET | `/api/v1/saque-historico/:id` | checkAuthenticated | SaqueHistoricoUsuarioController.getSaqueHistoricoUsuario |
| GET | `/api/v1/deposito-historico/:id` | checkAuthenticated | DepositoHistoricoUsuarioController.getDepositoHistoricoUsuario |
| GET | `/api/v1/historico-patrimonio/:id` | checkAuthenticated | HistoricoPatrimonioController.getHistoricoPatrimonio |
| GET | `/api/v1/historico-rendimentos/:id` | checkAuthenticated | HistoricoRendimentosController.getHistoricoRendimentos |
| GET | `/api/v1/ranking` | checkAuthenticated | RankingController.getRanking |
| GET | `/api/v1/ligas` | checkAuthenticated | LigasController.getLigas |
| GET | `/api/v1/tema/:id` | checkAuthenticated | TemaController.getTema |
| PUT | `/api/v1/tema/:id` | checkAuthenticated | TemaController.setTema |
| GET | `/api/v1/avatar/:id` | checkAuthenticated | AvatarController.getAvatar |
| PUT | `/api/v1/avatar/:id` | checkAuthenticated | AvatarController.setAvatar |
| GET | `/api/v1/visualizacao-valores/:id` | checkAuthenticated | VisualizacaoValoresController.get |
| PUT | `/api/v1/visualizacao-valores/:id` | checkAuthenticated | VisualizacaoValoresController.set |
| GET | `/api/v1/buscar-saques-pendentes/:id` | checkAuthenticated | BuscarSaquesPendentesUsuarioController.getSaquesPendentes |
| GET | `/api/v1/buscar-depositos-pendentes/:id` | checkAuthenticated | BuscarDepositosPendentesUsuarioController.getDepositosPendentes |
| PUT | `/api/v1/atualizar-assinatura/:id` | checkAuthenticated | UpdateAssinaturaClienteController.updateAssinaturaCliente |
| PUT | `/api/v1/edita-perfil/:id` | checkAuthenticated,verificarPermissaoFamilia | AtualizarPerfilController.atualizarPerfil |
| PUT | `/api/v1/edita-pix/:id` | checkAuthenticated,verificarPermissaoFamilia | AtualizarPixController.atualizarPix |
| PUT | `/api/v1/troca-senha/:id` | checkAuthenticated | TrocaSenhaController.trocarSenha |
| POST | `/api/v1/saque/:id` | Limiter,checkAuthenticated,verificarSenhaNegociacao | SaqueController.executeSaque |
| POST | `/api/v1/cancelar-saque/:id` | checkAuthenticated | CancelarSaqueController.cancelarSaque |
| POST | `/api/v1/deposito/:id` | Limiter,checkAuthenticated,verificarPermissaoFamilia | DepositoController.executeDeposito |
| DELETE | `/api/v1/cancelar-deposito/:id` | checkAuthenticated | CancelarDepositoController.cancelarDeposito |
| POST | `/api/v1/cartao/:id` | checkAuthenticated | CartaoController.salvarCartao |
| GET | `/api/v1/cartao/:id` | checkAuthenticated | CartaoController.buscarCartao |
| DELETE | `/api/v1/cartao/:id` | checkAuthenticated | CartaoController.removerCartao |
| GET | `/api/v1/projecao/patrimonio/:id` | checkAuthenticated | ProjecaoPatrimonioController.getProjecao |
| GET | `/api/v1/projecao/rendimento/:id` | checkAuthenticated | ProjecaoRendimentoController.getProjecao |
| GET | `/api/v1/taxa-cdi` | checkAuthenticated | TaxaCdiController.get |

## `routes/route_erros.js` (1)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/erros/reportar` | Limiter | ErrosClienteController.reportar |

## `routes/route_eventos.js` (2)
Proteção de router: **checkAuthenticated (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/eventos/pendentes` | — | EventosPendentesController.buscarEventosPendentes |
| POST | `/api/v1/eventos/:id/marcar-visto` | — | MarcarVistoController.marcarVisto |

## `routes/route_familia.js` (23)
Proteção de router: **checkAuthenticated (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/familia/tutelados` | — | ListarTuteladosController.listarTutelados |
| GET | `/api/v1/familia/acessos-log` | — | ListarAcessosLogController.listarAcessosLog |
| GET | `/api/v1/familia/saques-aprovacao-pendentes` | — | SaquesAprovacaoController.listarPendentes |
| GET | `/api/v1/familia/minhas-solicitacoes-saque` | — | SaquesAprovacaoController.listarProprias |
| POST | `/api/v1/familia/saques-aprovacao/:id/aprovar` | — | SaquesAprovacaoController.aprovar |
| POST | `/api/v1/familia/saques-aprovacao/:id/rejeitar` | — | SaquesAprovacaoController.rejeitar |
| GET | `/api/v1/familia/convites-pendentes` | — | ConvitesPendentesController.listarConvitesPendentes |
| GET | `/api/v1/familia/convites-guardiao-pendentes` | — | ConvitesPendentesController.listarConvitesGuardiaoPendentes |
| GET | `/api/v1/familia/guardioes` | — | ListarGuardioesController.listarGuardioes |
| GET | `/api/v1/familia/guardioes-elegiveis` | — | ListarGuardioesElegiveisController.listarGuardioesElegiveis |
| POST | `/api/v1/familia/convidar` | — | ConvidarController.convidar |
| POST | `/api/v1/familia/aceitar-convite` | — | AceitarConviteController.aceitarConvite |
| POST | `/api/v1/familia/trocar-perfil/:tutelado_id` | — | TrocarPerfilController.trocarPerfil |
| POST | `/api/v1/familia/retornar-perfil` | — | RetornarPerfilController.retornarPerfil |
| GET | `/api/v1/familia/permissoes-proprias/:userId` | — | PermissoesPropriasController.buscarPermissoesProprias |
| GET | `/api/v1/familia/permissoes/:tutelado_id` | — | PermissoesBuscarController.buscarPermissoes |
| PUT | `/api/v1/familia/permissoes/:tutelado_id` | — | PermissoesAtualizarController.atualizarPermissoes |
| DELETE | `/api/v1/familia/revogar/:tutelado_id` | — | RevogarController.revogar |
| POST | `/api/v1/familia/convidar-guardiao` | — | ConvidarGuardiaoController.convidarGuardiao |
| POST | `/api/v1/familia/aceitar-convite-guardiao` | — | AceitarConviteGuardiaoController.aceitarConviteGuardiao |
| DELETE | `/api/v1/familia/desvincular-guardiao/:guardiao_id` | — | DesvincularGuardiaoController.desvincularGuardiao |
| POST | `/api/v1/familia/rejeitar-convite` | — | RejeitarConviteController.rejeitarConvite |
| POST | `/api/v1/familia/rejeitar-convite-guardiao` | — | RejeitarConviteGuardiaoController.rejeitarConviteGuardiao |

## `routes/route_financeiro.js` (14)
Proteção de router: **checkAuthenticated + verificarDono(id) + verificarFinanceiroHabilitado (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/financeiro-resumo/:id` | — | FinanceiroController.getResumo |
| GET | `/api/v1/financeiro-lancamentos/:id` | — | FinanceiroController.getLancamentos |
| GET | `/api/v1/financeiro-categorias/:id` | — | FinanceiroController.getCategorias |
| GET | `/api/v1/financeiro-uso/:id` | — | FinanceiroController.getUso |
| POST | `/api/v1/financeiro-lancamento-criar/:id` | — | FinanceiroController.criarLancamento |
| POST | `/api/v1/financeiro-lancamento-corrigir/:id` | — | FinanceiroController.corrigirLancamento |
| POST | `/api/v1/financeiro-lancamento-apagar/:id` | — | FinanceiroController.apagarLancamento |
| POST | `/api/v1/financeiro-lancamento-valor/:id` | — | FinanceiroController.informarValorLancamento |
| POST | `/api/v1/financeiro-recorrente-alterar/:id` | — | FinanceiroController.alterarRecorrente |
| GET | `/api/v1/financeiro-cartoes/:id` | — | FinanceiroController.getCartoes |
| GET | `/api/v1/financeiro-vales/:id` | — | FinanceiroController.getVales |
| POST | `/api/v1/financeiro-vale-saldo/:id` | — | FinanceiroController.informarSaldoVale |
| GET | `/api/v1/financeiro-meses/:id` | — | FinanceiroController.getMeses |
| POST | `/api/v1/financeiro-lancamento-pagar/:id` | — | FinanceiroController.pagarLancamento |

## `routes/route_indicacoes.js` (2)
Proteção de router: **checkAuthenticated + verificarDono(usuario_id) (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/indicacoes/meu-codigo` | — | IndicacoesController.buscarMinhasIndicacoes |
| GET | `/api/v1/indicacoes/:usuario_id` | — | DadosIndicacaoController.getDadosIndicacao |

## `routes/route_lulu.js` (5)
Proteção de router: **checkIsAdmin (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/lulu/resumo` | — | LuluDashboardController.getResumo |
| GET | `/api/lulu/historico` | — | LuluDashboardController.getHistorico |
| GET | `/api/lulu/top10` | — | LuluDashboardController.getTop |
| GET | `/api/lulu/config` | — | LuluDashboardController.getConfig |
| PUT | `/api/lulu/config` | — | LuluDashboardController.updateConfig |

## `routes/route_objetivos.js` (12)
Proteção de router: **checkAuthenticated (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/objetivos/:id` | checkAuthenticated | ListarObjetivosController.execute |
| GET | `/api/v1/objetivos/:id/meta-vencida` | checkAuthenticated | MetaVencidaController.buscar |
| POST | `/api/v1/objetivos/:id/meta-vencida/diluir` | checkAuthenticated | MetaVencidaController.diluir |
| POST | `/api/v1/objetivos/:id/meta-vencida/alongar` | checkAuthenticated | MetaVencidaController.alongar |
| GET | `/api/v1/objetivos/:id/objetivo-concluido` | checkAuthenticated | ObjetivoConcluidoController.buscar |
| POST | `/api/v1/objetivos/:id/objetivo-concluido/:objetivoId/sacar` | checkAuthenticated | ObjetivoConcluidoController.sacar |
| POST | `/api/v1/objetivos/:id/objetivo-concluido/:objetivoId/criar-novo` | checkAuthenticated | ObjetivoConcluidoController.criarNovo |
| GET | `/api/v1/objetivos/:id/:objetivo_id` | checkAuthenticated | DetalharObjetivoController.execute |
| POST | `/api/v1/objetivos/:id` | checkAuthenticated,verificarPermissaoFamilia | CriarObjetivoController.execute |
| POST | `/api/v1/objetivos/:id/patrimonio` | checkAuthenticated | CriarObjetivoController.configurarPatrimonio |
| PUT | `/api/v1/objetivos/:id/:objetivo_id` | checkAuthenticated | EditarObjetivoController.execute |
| DELETE | `/api/v1/objetivos/:id/:objetivo_id` | checkAuthenticated | CancelarObjetivoController.execute |

## `routes/route_onboarding.js` (4)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/onboarding` | checkAuthenticated | OnboardingController.getEtapa |
| POST | `/api/v1/onboarding/avancar` | checkAuthenticated | OnboardingController.avancar |
| POST | `/api/v1/onboarding/pular` | checkAuthenticated | OnboardingController.pular |
| POST | `/api/v1/onboarding/reiniciar` | checkAuthenticated | OnboardingController.reiniciar |

## `routes/route_pix_automatico.js` (18)
Proteção de router: `/api/v1/pix-automatico` → checkAuthenticated; `/api/admin/pix-automatico` → checkIsAdmin; `/api/pix-automatico/webhook/:segredo` → mTLS obrigatório no nginx + segredo na URL (`PIX_AUTOMATICO_WEBHOOK_SECRET`) + allowlist de IP opcional.

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/pix-automatico/webhook/:segredo` | — | (inline) |
| POST | `/api/pix-automatico/webhook/:segredo/rec` | — | (inline) |
| POST | `/api/pix-automatico/webhook/:segredo/cobr` | — | (inline) |
| GET | `/api/v1/pix-automatico` | — | (inline) |
| GET | `/api/v1/pix-automatico/elegiveis` | — | (inline) |
| GET | `/api/v1/pix-automatico/objetivos/:objetivo_id` | — | (inline) |
| POST | `/api/v1/pix-automatico/autorizar` | — | (inline) |
| GET | `/api/v1/pix-automatico/:id/detalhes` | — | (inline) |
| GET | `/api/v1/pix-automatico/:id/status` | — | (inline) |
| DELETE | `/api/v1/pix-automatico/:id` | — | (inline) |
| GET | `/api/admin/pix-automatico/resumo` | — | (inline) |
| GET | `/api/admin/pix-automatico/recorrencias` | — | (inline) |
| GET | `/api/admin/pix-automatico/cobrancas` | — | (inline) |
| GET | `/api/admin/pix-automatico/eventos` | — | (inline) |
| POST | `/api/admin/pix-automatico/convite` | — | (inline) |
| POST | `/api/admin/pix-automatico/executar/criar-cobrancas` | — | (inline) |
| POST | `/api/admin/pix-automatico/executar/sincronizar` | — | (inline) |
| POST | `/api/admin/pix-automatico/webhooks/registrar` | — | (inline) |

## `routes/route_push.js` (5)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/push-token` | checkAuthenticated | PushTokenController.registrar |
| DELETE | `/api/v1/push-token` | checkAuthenticated | PushTokenController.remover |
| GET | `/api/v1/notificacoes/ultima-nao-vista` | checkAuthenticated | NotificacoesController.getUltimaNaoVista |
| POST | `/api/v1/notificacoes/:id/marcar-vista` | checkAuthenticated | NotificacoesController.marcarVista |
| GET | `/api/v1/notificacoes/historico` | checkAuthenticated | NotificacoesController.getHistorico |

## `routes/route_ranking.js` (4)
Proteção de router: **checkAuthenticated em /api/v1/ranking/* (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/ranking` | checkAuthenticated | RankingController.getRanking |
| GET | `/api/v1/ranking/dados/:usuario_id` | — | RankingDadosController.getDadosUsuario |
| POST | `/api/v1/ranking/contatos` | — | RankingController.getRankingContatos |
| GET | `/api/v1/ranking/resumo/:usuario_id` | — | RankingController.getRankingResumo |

## `routes/route_resultados_financeiros.js` (5)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/resultados-financeiros` | checkIsAdmin | ResultadosFinanceirosBuscarController.getResultados |
| PUT | `/api/resultados-financeiros/:id` | checkIsAdmin | ResultadosFinanceirosUpdateController.updateResultado |
| POST | `/api/resultados-financeiros` | checkIsAdmin | ResultadosFinanceirosCriarController.createResultado |
| PUT | `/api/resultados-financeiros/:id/inativar` | checkIsAdmin | ResultadosFinanceirosInativarController.inativarResultado |
| PUT | `/api/resultados-financeiros/:id/ativar` | checkIsAdmin | ResultadosFinanceirosAtivarController.ativarResultado |

## `routes/route_resumo_semanal.js` (1)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/v1/resumo-semanal/:id` | checkAuthenticated | ResumoSemanalController.buscar |

## `routes/route_rotinas.js` (31)
Proteção de router: **somente loopback (127.0.0.1/::1) ou funcionário (isStaff)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/rotinas` | — | ManutencaoRotinasBuscarController.getRotinas |
| PUT | `/api/rotinas/:id/manutencao-atualizar-ultima-execucao` | — | ManutencaoAtualizarUltimaExecucaoController.atualizarUltimaExecucao |
| POST | `/api/rotinas/:id/manutencao-status-execucao-sucesso` | — | ManutencaoStatusExecucaoSucessoController.executarRotina |
| POST | `/api/rotinas/:id/manutencao-status-execucao-falha` | — | ManutencaoStatusExecucaoFalhaController.executarRotinaFalha |
| POST | `/api/rotinas/tokens-historico-free-float` | — | ManutencaoTokensHistoricoFreeFloatController.executeTokensHistoricoFreeFloat |
| POST | `/api/rotinas/investimento-rendimento-historico` | — | ManutencaoInvestimentoRendimentoHistoricoController.executeInvestimentoRendimentoHistorico |
| PUT | `/api/rotinas/checagem-pins-sinistro` | — | ManutencaoChecagemPinsSinistroController.executeChecagemPinsSinistro |
| GET | `/api/rotinas/manutencao-update-status-execucao-pendente` | — | ManutencaoUpdateStatusExecucaoPendenteController.atualizarStatusExecucao |
| PUT | `/api/rotinas/manutencao-inativar-resultado-financeiro-vencido` | — | ManutencaoChecagemResultadosFinanceirosVencimentoController.executeChecagemResultadosFinanceiros |
| PUT | `/api/rotinas/manutencao-liga-usuarios` | — | ManutencaoLigaUsuariosController.executeManutencaoLigaUsuarios |
| PUT | `/api/rotinas/manutencao-sinistro-usuarios` | — | ManutencaoSinistroUsuariosController.executeManutencaoSinistroUsuarios |
| POST | `/api/rotinas/manutencao-planos-assinaturas-historico` | — | ManutencaoPlanosAssinaturasHistoricoController.executeManutencaoPlanosAssinaturasHistoricos |
| PUT | `/api/rotinas/poppy-recompra-pins-sinistro` | — | PoppyRecompraPinsSinistroController.executeRecompraPinsSinistro |
| PUT | `/api/rotinas/poppy-recompra-pins-vencidos` | — | PoppyRecompraPinsVencidosController.executeRecompraPinsVencidos |
| PUT | `/api/rotinas/poppy-pagamento-rendimento-diario` | — | PoppyPagamentoRendimentoDiarioController.executePagamentoRendimentoDiario |
| PUT | `/api/rotinas/poppy-pagamento-assinatura-diario` | — | PoppyPagamentoAssinaturaDiarioController.executePagamentoAssinatura |
| PUT | `/api/rotinas/poppy-compra-diaria-pins` | — | PoppyCompraDiariaPinsController.executarCompraDiariaPins |
| PUT | `/api/rotinas/poppy-pagamento-emblema-diario` | — | PoppyPagamentoEmblemasDiarioController.executarPagamentoEmblemas |
| PUT | `/api/rotinas/vender-todos-pins` | — | VenderTodosPinsController.executarVendaTodosPins |
| PUT | `/api/rotinas/poppy-cobranca-metas-cartao` | — | CobrancaMetasCartaoController.executarCobrancas |
| PUT | `/api/rotinas/lulu-amortizacao-diaria` | — | LuluAmortizacaoDiariaController.executarAmortizacao |
| PUT | `/api/rotinas/lulu-snapshot-diario` | — | LuluSnapshotDiarioController.executarSnapshot |
| POST | `/api/rotinas/nami-resumo-semanal` | — | NamiResumoSemanalController.executar |
| POST | `/api/rotinas/nami-meta-mensal-incompleta` | — | NamiController.verificarMetasMensais |
| POST | `/api/rotinas/nami-meta-vencida` | — | NamiMetaVencidaController.executar |
| POST | `/api/rotinas/cancelar-depositos-expirados` | — | CancelarDepositosExpiradosController.executar |
| POST | `/api/rotinas/lembrete-whatsapp` | — | LembreteWhatsappController.executar |
| POST | `/api/rotinas/lembrete-saque-pendente` | — | LembreteSaquePendenteController.executar |
| POST | `/api/rotinas/financeiro-avisos` | — | FinanceiroAvisosController.executar |
| POST | `/api/rotinas/pix-automatico-criar-cobrancas` | — | PixAutomaticoRotinasController.criarCobrancas |
| POST | `/api/rotinas/pix-automatico-sincronizar` | — | PixAutomaticoRotinasController.sincronizar |

## `routes/route_saques.js` (2)

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/saques/buscar-saques-pendentes` | checkIsAdmin | BuscarSaquesPendentesController.getSaquesPendentes |
| POST | `/api/saques/executar/:id` | checkIsAdmin | ExecutarSaqueController.execute |

## `routes/route_senha_negociacao.js` (6)
Proteção de router: **checkAuthenticated (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/senha-negociacao/validar/:id` | verificarSenhaNegociacao | (inline) |
| GET | `/api/v1/senha-negociacao/status/:id` | — | StatusSenhaController.statusSenha |
| POST | `/api/v1/senha-negociacao/criar/:id` | — | CriarSenhaController.criarSenha |
| PUT | `/api/v1/senha-negociacao/alterar/:id` | — | AlterarSenhaController.alterarSenha |
| POST | `/api/v1/senha-negociacao/recuperar/solicitar/:id` | — | RecuperarSolicitarController.recuperarSolicitar |
| POST | `/api/v1/senha-negociacao/recuperar/confirmar` | — | RecuperarConfirmarController.recuperarConfirmar |

## `routes/route_tokens.js` (6)
Proteção de router: **checkIsAdmin (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/tokens` | — | TokensBuscarController.getTokens |
| GET | `/api/tokens/free-float/:id` | — | TokensFreeFloatController.getFreeFloatTokens |
| PUT | `/api/tokens/:id` | — | TokensUpdateController.updateToken |
| PUT | `/api/tokens/:id/inativar` | — | TokensInativarController.inativarToken |
| PUT | `/api/tokens/:id/ativar` | — | TokensAtivarController.ativarToken |
| GET | `/api/tokens/:id/free-float-historicos` | — | TokensFreeFloatHistoricosController.getFreeFloatHistoricos |

## `routes/route_usuarios.js` (20)
Proteção de router: **checkIsAdmin (router.use)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/usuarios` | — | UsuariosCriarController.createUser |
| GET | `/api/usuarios` | — | UsuariosBuscarController.getUsers |
| GET | `/api/usuarios/next-id` | — | UsuariosNextUserIdController.getNextUserId |
| PUT | `/api/usuarios/:id` | — | UsuariosUpdateController.updateUsuario |
| PUT | `/api/usuarios/:id/inativar` | — | UsuariosInativarController.inativarUsuario |
| PUT | `/api/usuarios/:id/ativar` | — | UsuariosAtivarController.ativarUsuario |
| PUT | `/api/usuarios/:id/habilitar-financeiro` | — | UsuariosHabilitarFinanceiroController.habilitarFinanceiro |
| PUT | `/api/usuarios/:id/desabilitar-financeiro` | — | UsuariosDesabilitarFinanceiroController.desabilitarFinanceiro |
| GET | `/api/usuarios/:id/tokens` | — | UsuariosTokensController.getUserTokens |
| POST | `/api/usuarios/:id/resetar-senha` | — | UsuariosResetarSenhaController.resetarSenha |
| GET | `/api/usuarios/:id/ultimos-dados-financeiros` | — | UsuariosDadosFinanceirosController.getUltimosDadosFinanceiros |
| GET | `/api/usuarios/:id/dados-financeiros-historicos` | — | UsuariosDadosFinanceirosHistoricosController.getDadosFinanceirosHistoricos |
| GET | `/api/usuarios/:id/dados-financeiros-rendimentos-historicos` | — | UsuariosDadosRendimentosHistoricosController.getDadosRendimentosHistoricos |
| GET | `/api/usuarios/:id/dados-saldo` | — | UsuariosSaldosController.getSaldos |
| GET | `/api/usuarios/:id/dados-saques` | — | UsuariosSaquesController.getSaques |
| GET | `/api/usuarios/:id/dados-depositos` | — | UsuariosDepositosController.getDepositos |
| GET | `/api/usuarios/:id/dados-rendimentos` | — | UsuariosRendimentosController.getRendimentos |
| GET | `/api/usuarios/:id/liga-usuarios` | — | UsuariosLigaController.getLiga |
| GET | `/api/usuarios/:id/sinistro-usuarios` | — | UsuariosSinistroController.getSinistro |
| GET | `/api/usuarios/:id/objetivos` | — | UsuariosObjetivosController.getObjetivos |

## `routes/route_webhook.js` (19)
Proteção de router: **authWebhook (header x-api-key = N8N_API_KEY)**

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| GET | `/api/webhook/relatorio-gerencial` | — | RelatorioGerencialController.getRelatorio |
| GET | `/api/webhook/proxima-reuniao-copom` | — | ProximaReuniaoCopomController.get |
| GET | `/api/webhook/usuario/:usuario_id` | — | DadosUsuarioController.get |
| POST | `/api/webhook/criar-objetivo/:usuario_id` | — | WebhookCriarObjetivoController.execute |
| GET | `/api/webhook/nami/usuarios/:usuario_id/metas-vencidas` | — | MetasVencidasUsuarioController.get |
| GET | `/api/webhook/ranking-global` | — | RankingGlobalController.get |
| GET | `/api/webhook/nami/pendentes` | — | NamiController.getPendentes |
| PUT | `/api/webhook/nami/:id/enviado` | — | NamiController.marcarEnviado |
| PUT | `/api/webhook/nami/:id/falhou` | — | NamiController.marcarFalhou |
| POST | `/api/webhook/nami/verificar-metas-mensais` | — | NamiController.verificarMetasMensais |
| GET | `/api/webhook/nami/usuarios/por-celular` | — | NamiController.buscarPorCelular |
| POST | `/api/webhook/nami/usuarios/:usuario_id/pix/cobrar` | — | NamiController.criarPix |
| PUT | `/api/webhook/nami/usuarios/:usuario_id/toggle` | — | NamiController.toggleNami |
| POST | `/api/webhook/nami/log-mensagem` | — | NamiController.logMensagem |
| GET | `/api/webhook/nami/rotinas-status` | — | NamiController.getRotinasStatus |
| GET | `/api/webhook/nami/arquivo-codigo` | — | NamiController.arquivoCodigo |
| GET | `/api/webhook/nami/logs-recentes` | — | NamiController.logsRecentes |
| POST | `/api/webhook/nami/erros/:ticketId/resolver` | — | ErrosTicketController.resolver |
| GET | `/api/webhook/nami/erros/usuario/:usuarioId` | — | ErrosTicketController.buscarPorUsuario |
## `routes/route_chat.js` (2)
Sem middleware de autenticação: `usuario_id` vem **sempre** de `req.session.user.id` (nulo para visitante). Encaminha para o n8n (`/webhook/purg-chat`) via `services/chat_service.js`.

| Método | Caminho | Middleware | Controller.handler |
|---|---|---|---|
| POST | `/api/v1/chat/iniciar-sessao` | express.json | (inline) → chat_service.iniciarSessaoChat |
| POST | `/api/v1/chat/mensagem` | express.json | (inline) → chat_service.enviarMensagemChat |

## Rotas definidas em `server.js`

| Método | Caminho | Middleware | Observação |
|---|---|---|---|
| POST | `/auth/login/jinx` | loginLimiter (10/15min por IP) + loginPorContaLimiter | Login de funcionário (tabela `users_jinx`) → marca `req.session.isStaff = true` |
| GET | `/auth/check-session/jinx` | isAuthenticated | |
| POST | `/auth/logout/jinx` | — | |
| GET | `/login`, `/config` | — | HTML estático de `public/` |
| GET | `/home`, `/dashboard`, `/usuarios`, … (21 rotas SPA) | isAuthenticatedPage (redirect `/login`) | Servem `public/index.html` (painel Jinx) |
