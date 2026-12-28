---
sistema: Jinx (backend Purg)
repositorio: github.com/purgprod/jinx
servidor: jinx.purg.com.br (este host)
caminho: /root/dados/jinx
versao_doc: 1.2
atualizado_em: 2026-12-27
mantido_por: agente de documentação (editar seção a seção; manter o cabeçalho atualizado)
documentos_relacionados:
  - docs/ROTAS.md            # inventário completo de rotas
  - docs/BANCO.md            # esquema do banco, triggers, procedures
  - /root/dados/purg-docs/premissas.md          # regras da empresa (prevalecem sobre este doc)
  - /root/dados/purg-docs/mapa-dos-sistemas.md  # visão entre servidores
---

# Jinx — Arquitetura técnica

> **Escopo.** Este documento descreve *como o Jinx funciona hoje*. Regras de negócio e
> restrições da empresa estão em `premissas.md` e prevalecem em caso de conflito.
> Nenhum segredo deve ser escrito aqui: variáveis de ambiente aparecem **só pelo nome**.

## Índice
1. [Visão geral](#1-visão-geral)
2. [Stack e dependências](#2-stack-e-dependências)
3. [Estrutura de diretórios](#3-estrutura-de-diretórios)
4. [Inicialização (server.js)](#4-inicialização-serverjs)
5. [Variáveis de ambiente](#5-variáveis-de-ambiente)
6. [Autenticação, sessão e autorização](#6-autenticação-sessão-e-autorização)
7. [Padrão de código](#7-padrão-de-código-rota--controller--model)
8. [Domínios e rotas](#8-domínios-e-rotas)
9. [Banco de dados](#9-banco-de-dados)
10. [Fluxos de dinheiro](#10-fluxos-de-dinheiro)
11. [Objetivos, metas e pontos](#11-objetivos-metas-pontos-e-ligas)
12. [Rotinas agendadas](#12-rotinas-agendadas-cron)
13. [Integrações externas](#13-integrações-externas)
14. [Notificações](#14-notificações)
15. [Observabilidade e erros](#15-observabilidade-logs-e-erros)
16. [Testes](#16-testes)
17. [Operação](#17-operação)
18. [Convenções obrigatórias](#18-convenções-obrigatórias)
19. [Dívida técnica conhecida](#19-dívida-técnica-conhecida)
20. [Histórico deste documento](#20-histórico-deste-documento)

---

## 1. Visão geral

O Jinx é o backend central da Purg. Ele concentra:

- **API do app/site Purg** (`/api/v1/*`), consumida pelo projeto Expo `purg_app` (web e Android).
- **Painel administrativo interno** ("Jinx"): SPA estática em `public/`, servida pelo próprio Express, com APIs em `/api/*` restritas a funcionários.
- **Dinheiro**: depósitos Pix (Efí), saques Pix (Efí, com fallback manual), Pix Automático (recorrência Efí), cartão (Efí).
- **Motor de investimento**: compra/venda de *Pins* (tokens lastreados em resultados financeiros), rendimento diário, sinistro, emblemas, assinaturas.
- **Gamificação**: objetivos com metas mensais, pontos, ligas e ranking.
- **Rotinas agendadas** (node-cron, no mesmo processo).
- **Webhooks para o n8n** (`/api/webhook/*`, autenticados por `x-api-key`) usados pela assistente Nami (WhatsApp) e pelos alertas de Telegram.

```
App/Site (Expo)  ──HTTPS──▶ nginx (jinx.purg.com.br) ──▶ Express :3000 (Jinx) ──▶ MySQL/MariaDB (localhost)
Painel Jinx ────────────────┘                              │          └──▶ Redis (sessões)
Efí (webhooks, mTLS) ──────────────────────────────────────┤
n8n (x-api-key) ◀────────────────── alertas/chat ──────────┤──▶ Efí API (Pix, Pix Automático, cartão)
Sona (/api/webhook) ───────────────────────────────────────┘──▶ Sona /fin/api/pf (módulo financeiro)
                                                             └─▶ Expo Push, SMTP
```

## 2. Stack e dependências

| Item | Versão / valor |
|---|---|
| Runtime | Node.js 24 (`/usr/bin/npm start` → `node server.js`) |
| Framework | Express 4.19 |
| Banco | MySQL/MariaDB local (`mysql2`, pool de 50 conexões, health check `SELECT 1` a cada 30 s) |
| Sessão | `express-session` + `connect-redis` (Redis local, prefixo `purg_sess:`) |
| Agendador | `node-cron` 4 (wrapper `agendar()` em `controllers/rotinas/cron.js`) |
| Pix / cartão | `sdk-node-apis-efi` |
| Biometria | `@simplewebauthn/server` 8 (WebAuthn/passkeys) |
| Segurança HTTP | `helmet` (CSP desligada), `cors` (allowlist `ALLOWED_ORIGINS`), `express-rate-limit` |
| Concorrência | `async-mutex` (trava por usuário em saque/compra de pins) |
| Logs | `winston` + `winston-daily-rotate-file` |
| E-mail | `nodemailer` (SMTP Hostinger) — `mailer.js` |
| Testes | `jest` 30 |

## 3. Estrutura de diretórios

| Caminho | Conteúdo |
|---|---|
| `server.js` | Bootstrap: middlewares, sessão, rotas, start, catch-up de rotinas |
| `routes/` | 28 arquivos `route_<dominio>.js` — só roteamento e middlewares |
| `controllers/<dominio>/` | Validação de entrada, orquestração, transações, resposta HTTP |
| `models/<dominio>/` | Um arquivo por consulta SQL (`model_<acao>.js`) |
| `services/` | Regras reutilizáveis e integrações (Efí, push, objetivos, liga, alertas) |
| `middleware/` | `auth`, `auth_webhook`, `rate_limiters`, `errorAlert`, `replay_recorder`, `verificar_*` |
| `database/` | `database_purg.js` (pool), `transaction.js` (`withTransaction`) |
| `controllers/rotinas/` | `cron.js` (agendamentos), `startup_catchup.js`, controllers das rotinas |
| `migrations/` | SQL aplicado manualmente (sem ferramenta de migração) |
| `scripts/` | Backup, replay, sandbox, registro de webhook Efí |
| `public/` | Painel Jinx (HTML/JS estático) e imagens servidas (`/img/push/...`) |
| `templates/` | Templates de e-mail |
| `certs/` | Certificados Efí (**não versionar conteúdo**) |
| `__tests__/` | Testes jest (`controllers`, `middleware`, `models`, `services`) |
| `docs/` | Esta documentação |
| `changelog.txt` | Changelog histórico por branch `jinx-develop-N` |

## 4. Inicialização (server.js)

Ordem de montagem (a ordem importa):

1. `dotenv` → `helmet` → `trust proxy = 1` → `cors` (origens de `ALLOWED_ORIGINS`).
2. Carrega `controllers/rotinas/cron.js` (registra todos os agendamentos).
3. Sessão Redis. **Ao conectar, todas as sessões são apagadas** (`sessionStore.clear`) → todo restart desloga todos os usuários.
4. `express.static('public')` → `express.json()`.
5. `replayRecorderMiddleware` (grava requisições de usuários autenticados em `replay_eventos`).
6. `errorResponseMiddleware` (intercepta respostas 5xx para alerta).
7. Log de requisição (o segredo da URL do webhook do Pix Automático é mascarado).
8. Log debug de body/resposta, com campos sensíveis mascarados (`password`, `senha*`, `token*`).
9. Rotas de autenticação do painel, páginas estáticas, rotas SPA.
10. Todos os routers (`app.use('/', route_*)`).
11. `errorAlertMiddleware` (último).
12. `app.listen(PORT)` e, em background, `startup_catchup.verificarERodarRotinasPendentes()` (roda a cadeia diária se ficou pendente e avisa no Telegram).

## 5. Variáveis de ambiente

Arquivo `.env` na raiz (**nunca versionado, nunca impresso em log/terminal/mensagem**).

| Grupo | Variáveis |
|---|---|
| Servidor | `PORT`, `ALLOWED_ORIGINS`, `SESSION_SECRET`, `REDIS_URL`, `MAX_USUARIOS_LOG` |
| Banco | `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` |
| Efí Pix/cartão | `EFI_CLIENT_ID`, `EFI_CLIENT_SECRET`, `EFI_CERT_PATH`, `EFI_PIX_KEY`, `EFI_SANDBOX`, `EFI_WEBHOOK_TOKEN`, `PIX_NOME`, `PIX_CIDADE` |
| Pix Automático | `PIX_AUTOMATICO_ATIVO`, `PIX_AUTOMATICO_WEBHOOK_SECRET`, `PIX_AUTOMATICO_WEBHOOK_ENFORCE_IP`, `PIX_AUTOMATICO_WEBHOOK_IPS` |
| Nubank (não usado) | `NUBANK_BASE_URL`, `NUBANK_CERT_PATH`, `NUBANK_KEY_PATH`, `NUBANK_CLIENT_ID`, `NUBANK_CLIENT_SECRET`, `NUBANK_WEBHOOK_SECRET` |
| n8n | `N8N_API_KEY` (valida `x-api-key` recebido), `N8N_CHAT_WEBHOOK_SECRET` |
| Sona | `SONA_FIN_TOKEN` (só no `.env` do servidor) |
| WebAuthn | `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` |
| E-mail | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` |

O systemd define `NODE_ENV=production` e `PORT=3000`.

## 6. Autenticação, sessão e autorização

### 6.1 Sessão
- Cookie `secure`, `httpOnly`, `sameSite=lax`, `maxAge` 10 min, `rolling: true` (renova a cada requisição).
- Usuário do app e funcionário do painel usam a **mesma** `req.session.user`. O que diferencia é `req.session.isStaff = true`, marcado **apenas** em `/auth/login/jinx` (tabela `users_jinx`).

### 6.2 Logins
| Origem | Rota | Tabela |
|---|---|---|
| App/site | `POST /api/v1/login` (senha, bcrypt) | `users` |
| App/site | `POST /api/v1/biometria/login/*` (WebAuthn) | `user_credentials` |
| Painel | `POST /auth/login/jinx` | `users_jinx` |

Recuperação de senha: `/api/v1/recuperar-senha` → código por e-mail (`recuperacao_senha_codigos`) → `/validar-codigo` → `/nova-senha`.

### 6.3 Middlewares de autorização (`middleware/`)
| Middleware | Regra |
|---|---|
| `checkAuthenticated` | Exige sessão; 401 caso contrário |
| `verificarDono(param)` | O `:param` da URL tem de ser o `session.user.id` (staff passa). Aplicado via lista `ROTAS_DO_PROPRIO_USUARIO` em `route_endpoints.js` e via `router.use` em financeiro/indicações |
| `checkIsAdmin` | Exige `isStaff` (403 caso contrário) |
| `auth_webhook` | Header `x-api-key` igual a `N8N_API_KEY` |
| `rotinasAuth` (em `route_rotinas.js`) | Conexão TCP do loopback **sem** `X-Forwarded-For`, ou sessão de staff |
| `verificar_senha_negociacao` | Exige a "senha de negociação" (2º fator para saque), com bloqueio por tentativas |
| `verificar_permissao_familia` | Em modo família, valida a permissão do guardião para a ação sobre o tutelado (inclui aprovação de saque) |
| `verificar_financeiro_habilitado` | `users.financeiro_habilitado = 1` |
| `rate_limiters` | `authLimiter`, `loginPorContaLimiter`, `recuperacaoSenhaLimiter`, `erroReportarLimiter`, limiter de saque/depósito |

### 6.4 Modo família
Guardião ↔ tutelado (`familia_relacionamentos`, `familia_permissoes`, convites). Ao "trocar de perfil" a sessão passa a ser o próprio tutelado, por isso `verificarDono` continua valendo. Todo acesso é registrado em `familia_acessos_log`. Saque de tutelado pode exigir aprovação (`familia_saques_aprovacao`). Menor vira adulto automaticamente (rotina das 04:00 + trigger `trg_users_*_adulto`).

## 7. Padrão de código (rota → controller → model)

- **Rota** declara caminho e middlewares; não contém regra de negócio (exceção histórica: `route_chat.js`, `route_pix_automatico.js` com handlers inline).
- **Controller** valida entrada, abre transação, chama models/services e responde. Convenção de nome: `controllers/<dominio>/controller_<acao>.js`.
- **Model** executa uma consulta SQL parametrizada (`?`) e aceita `conn` opcional para participar de transação.
- **Service** concentra regra reutilizada por mais de um controller/rotina.
- Valores monetários: converter com `decimalToBigInt` (centavos/precisão arbitrária) — **nunca** aritmética em `float`.
- Transações: `withTransaction(async (conn) => { ... })` (COMMIT/ROLLBACK automático).
- Saldo: ler com `SELECT ... FOR UPDATE` dentro da transação; abortar se mudou desde a pré-leitura.
- Conta-tesouro (`usuario_id = 1`): sempre incremento **relativo** (`quantidade = quantidade + ?`), nunca "valor lido + delta".
- Efeitos colaterais não críticos (liga, push, Telegram) rodam **após o commit**, em `setImmediate`, e não podem derrubar a operação.

## 8. Domínios e rotas

Inventário completo (285+ rotas): **[docs/ROTAS.md](ROTAS.md)**.

| Prefixo | Consumidor | Proteção | Arquivos |
|---|---|---|---|
| `/api/v1/*` | App/site | `checkAuthenticated` (+ `verificarDono` quando há `:id` do usuário) | `route_endpoints`, `objetivos`, `financeiro`, `familia`, `pix_automatico`, `push`, `ranking`, `indicacoes`, `onboarding`, `senha_negociacao`, `biometria`, `eventos`, `resumo_semanal`, `chat`, `erros` |
| `/api/admin/*`, `/api/usuarios`, `/api/tokens`, `/api/saques`, `/api/depositos`, `/api/lulu`, `/api/assinaturas`, `/api/emblemas`, `/api/ecossistema`, `/api/purg`, `/api/resultados-financeiros` | Painel Jinx | `checkIsAdmin` | `route_admin`, `analytics`, `usuarios`, `tokens`, … |
| `/api/rotinas/*` | `cron.js` (localhost) e painel | `rotinasAuth` + `lockMiddleware` (uma execução por endpoint) | `route_rotinas` |
| `/api/webhook/*` | n8n / Nami / Sona | `x-api-key` | `route_webhook` |
| `/api/pix/webhook` | Efí (Pix recebido/enviado) | mTLS no nginx + token + reconsulta na Efí | `route_depositos` |
| `/api/pix-automatico/webhook/:segredo` | Efí (Pix Automático) | mTLS obrigatório no nginx (desde 27/12/2026) + segredo na URL + IP allowlist (opcional) + reconsulta | `route_pix_automatico` |

## 9. Banco de dados

Detalhe completo: **[docs/BANCO.md](BANCO.md)**. Resumo:

- Banco `purg` em MariaDB local (bind 127.0.0.1). Sem acesso externo.
- Tabelas centrais: `users`, `carteiras` (saldo/investido/pontos/liga), `tokens` + `usuario_tokens` (Pins), `transacoes` (ledger de pins), `depositos`, `saques`, `objetivos`, `rendimentos`, `rotinas`.
- **Lógica no banco**: 18 triggers (criação de carteira, status, adulto, pontos/ranking, rendimento/investido) e 2 procedures. Alterar colunas dessas tabelas exige revisar os triggers.
- Contas de teste: `is_sandbox = 1` em `users`/`carteiras`/`usuario_tokens` (criadas por `scripts/clonar_usuario_sandbox.js`). Relatórios devem excluir sandbox e os usuários internos (1 = tesouro/Purg, 29).
- Migrações: SQL em `migrations/`, aplicado manualmente com `mysql`. Antes de aplicar alteração de dados: backup em `/root/dados/backups/`.

## 10. Fluxos de dinheiro

### 10.1 Depósito Pix (Efí)
1. `POST /api/v1/deposito/:id` (`controller_deposito.js`): exige objetivo com metas; reaproveita depósito em aberto; cria cobrança Efí (`services/efi_pix.js`); grava `txid`, QR e copia-e-cola; status `Processando`.
2. Efí chama `POST /api/pix/webhook` (`controller_webhook_pix_efi.js`, lista `pix[]`).
3. O depósito é localizado pelo `txid` e **o valor é confirmado na Efí** (`consultarCobrancaPix`); o corpo do webhook nunca é usado como verdade.
4. Em transação: crédito em `carteiras.saldo` (`FOR UPDATE`), status `Executado`, alocação nos objetivos (FIFO), taxa Lulu.
5. Após commit: compra imediata de pins (`compra_pins_usuario_service`), liga/pontos, push.
6. Pix não pago em 60 min → cancelado pela rotina `*/10` (id 18).

### 10.2 Saque Pix
1. `POST /api/v1/saque/:id` (`controller_saque.js`) com `Limiter`, `checkAuthenticated`, `verificarSenhaNegociacao`. Trava por usuário (`async-mutex`) — **o Jinx roda em um único processo**; com mais de um processo a trava não basta.
2. Etapas: idempotência (um saque pendente por vez) → saldo → chave Pix → registro (`Processando`) → cálculo de venda de pins → transação (ledger `transacoes`, pins de volta ao tesouro com incremento relativo, EMB apenas zera, saldo final, dedução nos objetivos LIFO) → envio Pix pela Efí.
3. Webhook `pagamentos[]` localiza o saque pelo `e2e_id` e **reconsulta na Efí** (`consultarPixEnviado`):
   - `REALIZADO` → `Executado`.
   - `NAO_REALIZADO` → o saque **continua `Processando`** (débito mantido), `motivo` recebe o prefixo "Em processamento: a transferência será concluída pela equipe Purg." (`model_saque_aguardando_manual.js`, idempotente) e um alerta vai ao Telegram com nome, chave Pix, valor, `#id` e motivo da Efí (`gnExtras.erro.motivo`).
4. **Contexto operacional:** a conta Efí da Purg tem **limite diário de Pix enviado = R$ 0** (recusa `EFIDLE`). Na prática todo saque é pago manualmente pela equipe e baixado no painel (`POST /api/saques/executar/:id`).
5. Lembrete de saque pendente a cada hora (minuto 15), com nome, chave Pix e valor.
6. Cancelamento pelo usuário: `POST /api/v1/cancelar-saque/:id`.

### 10.3 Pix Automático (recorrência Efí)
Regras em `services/pix_automatico_service.js` (cabeçalho do arquivo):
- Uma recorrência ativa por objetivo (UNIQUE); só para parcela > R$ 50; dia de pagamento 01/10/15/20.
- Valor cobrado = parcela cheia da meta do mês.
- Até 3 tentativas em 7 dias (`pix_automatico_retentativas.sql`).
- Webhook `/api/pix-automatico/webhook/:segredo[/rec|/cobr]` → sempre reconsulta a Efí; divergência de valor/CPF vira alerta, nunca crédito.
- Auditoria completa em `pix_automatico_eventos`.
- Rotinas: criar cobranças 07:30 (id 19), sincronizar a cada 30 min (`5,35 * * * *`, id 20).
- Liga/desliga global: `PIX_AUTOMATICO_ATIVO`.

### 10.4 Cartão
Cartão salvo (`cartoes_usuario`) e cobrança das metas no dia 25 às 07:00 (`cobrancas_cartao`, `services/efi_cartao.js`). Taxa do cartão amortizada diariamente pela Lulu (`lulu_*`).

### 10.5 Motor de Pins
- `resultados_financeiros` (operações/empresas) → `tokens` (Pins com valor, rendimento, vencimento, risco).
- Compra: 50% do saldo em EMB (emblema, estoque ilimitado), 50% dividido igualmente entre os demais pins disponíveis para a liga do usuário.
- Rendimento diário, recompra de vencidos e de pins em sinistro, pagamento de assinatura e emblema rodam na cadeia das 00:01 (bot "Poppy").
- `transacoes` é o ledger de compra/venda de pins.

## 11. Objetivos, metas, pontos e ligas

- `objetivos`: cada linha é uma meta mensal (`objetivo_numero`) de um objetivo (`objetivo_id`), com `objetivo_investir`, `objetivo_pontos`, `data_limite`, `saldo_alocado`.
- **Pontos na criação:** 40 por meta (`PONTOS_POR_META` em `services/objetivos_service.js`).
- **Pontos na edição** (`calcularPontosTotalEdicao`):
  - mudar só o prazo → total de pontos mantido (diluído pelas metas);
  - aumentar o valor → pontos proporcionais ao valor adicionado, teto de 40 por meta;
  - "início do objetivo" (`ehInicioDoObjetivo`: nenhuma meta concluída e o saldo não completa nenhuma) → regra de criação (40 por meta).
  - Motivo: impedir abuso de editar para ganhar pontos e não punir quem ainda não começou.
- Meta vencida: usuário escolhe **Diluir** ou **Alongar** (`/meta-vencida/*`); histórico em `objetivos_recalculos_historico`.
- Depósito aloca FIFO (metas vencidas ainda pontuam); saque deduz LIFO, protegendo o objetivo "Patrimônio".
- `carteiras.pontos = pontos_permanentes + pontos_volateis + pontos_indicacao`; trigger `trg_ranking_atualizar` mantém `ranking`; `services/liga_service.js` recalcula liga após eventos financeiros.

## 12. Rotinas agendadas (cron)

Todas em `controllers/rotinas/cron.js`, via `agendar(expr, fn)`, com tolerância de atraso de 10 min e alerta Telegram se um horário for perdido. Fuso: horário do servidor (America/Sao_Paulo).

| Expressão | Rotina | Observação |
|---|---|---|
| `01 00 * * *` | **Cadeia sequencial** ids 1→3→4→5→6→12→7→8→15→16→2→9→10→11→13 | Free float, sinistro, RF vencidos, recompras, emblema, rendimento, assinatura, Lulu, histórico, liga, sinistro usuários, compra de pins, planos. Cada uma marca sucesso/falha em `rotinas` |
| `58 23 * * *` | Reset `status_execucao` → Pendente (id 14) | |
| `*/10 * * * *` | Cancelar Pix de depósito expirado (id 18) | > 60 min |
| `30 07 * * *` | Pix Automático — criar cobranças (id 19) | |
| `5,35 * * * *` | Pix Automático — sincronizar (id 20) | |
| `00 07 25 * *` | Cobrança de metas no cartão | |
| `00 08 * * *` | Convite/lembrete WhatsApp (Nami) | |
| `15 * * * *` | Lembrete de saque pendente (Telegram) | |
| `25 8-21 * * *` | Avisos do módulo financeiro (Sona) | Push só para vencimento/atraso e resumo semana/mês |
| `00 09 1,15,25 * *` | Lembrete de meta mensal incompleta | |
| `00 10 11,25 * *` | Metas vencidas (Nami) | |
| `00 08 * * 0` | Resumo semanal (id 17) | |
| `00 03 * * *` | Limpeza de logs (> 60 dias) | |
| `05 03 * * *` | Limpeza de `replay_eventos` (> 7 dias) | |
| `10 03 * * *` | Expirar convites de família | |
| `00 04 * * *` | Menor → adulto | |
| `20 * * * *` | Rede de segurança (`startup_catchup.verificacaoPeriodica`) | Roda a cadeia das 00:01 / cobrança 07:30 se não rodaram |

Fora do Node: crontab do root `0 5 * * *` → `scripts/backup_mysql_drive.sh` (dump MySQL → Google Drive via rclone).

## 13. Integrações externas

| Sistema | Direção | Arquivo | Autenticação |
|---|---|---|---|
| Efí Pix / Pix Automático / cartão | Jinx → Efí | `services/efi_pix.js`, `efi_pix_automatico.js`, `efi_cartao.js` | OAuth + certificado (`EFI_*`) |
| Efí webhooks | Efí → Jinx | `controller_webhook_pix_efi.js`, `route_pix_automatico.js` | mTLS (nginx) + token/segredo + reconsulta |
| n8n (`n8n-n8n.rqkx8g.easypanel.host`) | Jinx → n8n | `saque_alerta_service` (`/webhook/nami-saque-alerta`), `infra_alerta_service` (`/nami-infra-alerta`), `erros_service` (`/nami-erro-analise`), `chat_service` (`/purg-chat`) | segredo de webhook |
| n8n / Nami / Sona | → Jinx | `route_webhook.js` | `x-api-key` |
| Sona (módulo financeiro) | Jinx → Sona | `services/sona_financeiro_service.js` (`https://sona.purg.com.br/fin/api/pf`) | `SONA_FIN_TOKEN` |
| Expo Push | Jinx → Expo | `services/push_service.js` (`exp.host`) | — |
| SMTP Hostinger | Jinx → SMTP | `mailer.js` | `EMAIL_*` |
| Nubank Pix | — | `services/nubank_pix.js` | **não usado** (código morto) |

## 14. Notificações

- **Push** (`push_service.js`): tokens em `push_tokens`; histórico em `push_notificacoes` (o app mostra a última não vista dos **últimos 7 dias**); textos editáveis em `push_templates` (painel).
- **Fila Nami/WhatsApp**: `notificacoes` (status, tentativas, prioridade), consumida pelo n8n via `/api/webhook/nami/pendentes`.
- **Telegram (equipe)**: sempre via webhooks do n8n — saque, infra, erros.
- **E-mail**: recuperação de senha e convites.

## 15. Observabilidade, logs e erros

- Logs em `/root/dados/logs/`: `server-%DATE%.log` (info) e `debug-%DATE%.log` (debug ligável no painel `POST /api/admin/debug/toggle`), retenção de 60 dias.
- **Nada sensível em log**: senha, tokens, CPF completo, chaves e segredos de URL são mascarados.
- Erros 5xx → `errorAlert` → `erros_ocorrencias`/`erros_tickets` (agrupados por assinatura) → análise pelo n8n e Telegram. Tickets resolvidos via `/api/webhook/nami/erros/:ticketId/resolver`.
- Erros do app: `POST /api/v1/erros/reportar`.
- **Replay**: `replay_eventos` guarda 7 dias de requisições por usuário; `scripts/clonar_usuario_sandbox.js` + `node scripts/replay_runner.js --ticket=<id>` reproduzem um bug real em conta sandbox.

## 16. Testes

- `npm test` (jest). `testMatch: **/__tests__/**/*.test.js`.
- 15 suites / 109 testes (2026-12-24). Cobrem saque, webhook Efí, cron, catch-up, Pix Automático, família, push do financeiro, pontos na edição de objetivos.
- Regra: **mockar os models** nos testes; importar um model real abre o pool MySQL e o jest não termina.

## 17. Operação

| Ação | Comando |
|---|---|
| Reiniciar | `sudo systemctl restart jinx` (desloga todos os usuários) |
| Status / logs | `systemctl status jinx`; `journalctl -u jinx`; `/root/dados/logs/` |
| Smoke test | `curl -s -o /dev/null -w '%{http_code}' https://jinx.purg.com.br/login` → 200 |
| Backup do banco | automático 05:00 (Drive); manual antes de alterar dados de cliente → `/root/dados/backups/` |
| Registrar webhook Efí | `node scripts/registrar_webhook_efi.js` |
| Reproduzir bug | clonar em sandbox + `replay_runner.js` |

Unit systemd: `WorkingDirectory=/root/dados/jinx`, `ExecStart=/usr/bin/npm start`, `Restart=always`, `After=mariadb.service`.
nginx (`/etc/nginx/sites-enabled/jinx.purg.com.br`): TLS, bloqueio de `/.env` e `/.git`, mTLS opcional com a CA da Efí em `/api/pix/webhook`, proxy para `localhost:3000`.

Firewall (iptables, persistido em `/etc/iptables/rules.v4|v6` via `netfilter-persistent`): política INPUT **DROP**. Só passam loopback, conexões estabelecidas, ICMP e TCP 22/80/443. A porta 3000 só é acessível localmente, via nginx. Script de referência: `/root/dados/purg-docs/rotinas/firewall_basico.sh`. SSH só por chave (`PasswordAuthentication no`). O Metabase (Docker, porta 4000), legado sem uso desde 21/05/2026, foi **removido** em 28/12/2026 (container, imagem, dados e usuário `metabase_ro`).

### Git
- Remoto `git@github.com:purgprod/jinx.git`. Branches `develop-N` (sequencial). Mensagem no padrão `jinx-develop-N: <resumo>`.
- Não versionar: `.env`, `certs/`, scripts temporários (`consulta_*_tmp*.js`, `patch_jinx_*.py`).

## 18. Convenções obrigatórias

1. Toda rota com `:id` de usuário passa por `verificarDono` (incluir em `ROTAS_DO_PROPRIO_USUARIO` ou `router.use`).
2. Toda rota de painel usa `checkIsAdmin`; nunca só `checkAuthenticated`.
3. Webhook de pagamento nunca credita/debita pelo corpo da requisição: reconsulta no provedor.
4. Movimentação de saldo: `withTransaction` + `FOR UPDATE` + `decimalToBigInt`.
5. Tesouro (usuário 1): incremento relativo.
6. Efeitos pós-commit em `setImmediate`, com try/catch próprio.
7. Nada sensível em log, commit, mensagem ou documentação.
8. Alteração manual em dado de cliente: backup antes, registro do que mudou.
9. Nova rotina: usar `agendar()`; se for diária e crítica, incluir na cadeia ou na rede de segurança.
10. Teste jest para regra de dinheiro/pontos alterada.
11. Conta 28 (revisão do Google Play) não pode ser alterada.

## 19. Dívida técnica conhecida

- Processo único: a trava de saque em memória não funciona com cluster.
- Restart apaga todas as sessões.
- Migrações manuais, sem controle de versão aplicado.
- `services/nubank_pix.js` e variáveis `NUBANK_*` sem uso.
- `/api/v1/ranking/dados/:usuario_id` e `/api/v1/ranking/resumo/:usuario_id` não usam `verificarDono` **por design** (dados públicos do ranking). Qualquer campo novo nessas respostas precisa ser não sensível. (`/api/v1/familia/permissoes-proprias/:userId` ignora o parâmetro e usa a sessão.)
- n8n: o workflow "Purg - Atendimento (cérebro na Sona)" ainda tem o token do bot do Telegram na URL do nó "Alerta Telegram Desconexão". Os demais 13 usam a credencial `Telegram - Bot Nami (alertas)`. Esse workflow não pode ser regravado pela API sem perder `binaryMode: separate`: a troca tem que ser feita pela tela do n8n.

## 20. Histórico deste documento

| Data | Versão | Alteração |
|---|---|---|
| 2026-12-27 | 1.0 | Criação a partir do código (branch develop-116) |
| 2026-12-27 | 1.2 | Firewall, SSH só por chave, Metabase parado; dependências atualizadas (develop-117) |
| 2026-12-27 | 1.1 | mTLS obrigatório no webhook do Pix Automático; alertas do n8n com credencial do Telegram |
