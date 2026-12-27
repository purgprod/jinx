# Banco de dados — Jinx

> Gerado de `information_schema` em 2026-12-27. Banco `purg` (MariaDB local, bind 127.0.0.1). Contagens de linhas são estimativas (`table_rows`).
> Para regenerar: consultar `information_schema.columns/triggers/routines`. Alterações de esquema entram como SQL em `migrations/` e devem atualizar este arquivo.

## Convenções
- Chave do usuário: `usuario_id` (em `users` é a PK, gerada pelo trigger `trg_users_before_insert` = MAX+1, não AUTO_INCREMENT).
- `usuario_id = 1`: conta-tesouro da Purg (dona dos Pins não vendidos). `29`: conta interna. Excluir ambos e `is_sandbox = 1` de relatórios.
- Valores monetários em `DECIMAL`; no Node, converter com `decimalToBigInt`.
- Status de depósito/saque: `Processando` (aguardando pagamento/banco), `Executado`, `Cancelado` (depósito legado também tem `Rejeitado`). Ver `migrations/padronizar_status_depositos_saques.sql`).

## Usuários e acesso

### `users` (~29 linhas)

`usuario_id int(11) PK; email varchar(255) UNI; password varchar(255); created_at timestamp; apelido text; data_ultima_alteracao datetime; nome_completo varchar(255); nome_da_mae varchar(255); data_nascimento date; adulto tinyint(1); cpf varchar(14); genero enum('Masculino','Feminino','Outro'); celular varchar(15); estado varchar(2); cidade varchar(255); cep varchar(10); bairro varchar(255); logradouro varchar(255); numero_da_rua int(11); complemento varchar(255); termos_de_uso tinyint(1); termos_de_privacidade tinyint(1); termos_de_riscos_da_plataforma tinyint(1); assinatura_eletronica varchar(255); assinatura varchar(255); data_ultima_alteracao_assinatura timestamp; pix_cpf varchar(11); pix_celular varchar(11); pix_email varchar(50); pix_chave varchar(100); status_ativo int(11); tema enum('claro','escuro'); avatar_id int(11); visualizacao_valores tinyint(1); preferencia_login enum('senha','biometria'); senha_negociacao varchar(255); senha_negociacao_tentativas int(11); senha_negociacao_bloqueio_ate datetime; codigo_indicacao varchar(8) UNI; nami_ativo tinyint(1); whatsapp_primeiro_contato_em datetime; onboarding_etapa varchar(30); onboarding_pulado tinyint(1); onboarding_concluido_em timestamp; is_sandbox tinyint(1); financeiro_habilitado tinyint(1)`

### `users_jinx` (~4 linhas)

`usuario_id int(11) PK; email varchar(255) UNI; password varchar(255); created_at timestamp; nome text; perm_market int(11); perm_users int(11); perm_resultados_financeiros int(11); perm_tokens int(11); perm_admin_users_console int(11)`

### `user_credentials` (~17 linhas)

`id bigint(20) unsigned PK; usuario_id int(11); credential_id varchar(1000) UNI; public_key text; counter bigint(20) unsigned; device_type varchar(50); data_criacao timestamp`

### `recuperacao_senha_codigos` (~0 linhas)

`id int(10) unsigned PK; usuario_id int(11); codigo_hash varchar(255); criado_em timestamp; expira_em datetime; tentativas tinyint(3) unsigned; usado_em datetime`

### `senha_negociacao_recuperacao` (~2 linhas)

`id int(11) PK; usuario_id int(11); token varchar(64) UNI; expira_em datetime; usado tinyint(1); criado_em timestamp`

### `indicacoes` (~18 linhas)

`id int(11) PK; indicador_id int(11); indicado_id int(11) UNI; criado_em datetime`

## Carteira e dinheiro

### `carteiras` (~29 linhas)

`id int(11) PK; usuario_id int(11) UNI; saldo decimal(20,8); investido decimal(20,8); data_criacao timestamp; ultima_alteracao timestamp; pontos int(11); liga varchar(50); sinistro decimal(10,2); status_ativo int(11); pontos_permanentes int(11); pontos_volateis int(11); pontos_indicacao int(11); is_sandbox tinyint(1)`

### `depositos` (~72 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); valor_deposito decimal(20,2); valor_unico decimal(10,2); txid varchar(35) UNI; qr_code text; pix_copia_cola text; status_deposito enum('Processando','Executado','Cancelado','Rejeitado'); data_status datetime; motivo text`

### `saques` (~8 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); valor_saque decimal(20,2); chave_pix varchar(100); e2e_id varchar(100) UNI; status_saque enum('Processando','Executado','Cancelado','Rejeitado'); data_status datetime; motivo text`

### `rendimentos` (~3724 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); rendimento_diario decimal(20,8)`

### `usuarios_dados_financeiros_diarios` (~3802 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); carteira_dia decimal(15,2); rendimento_dia decimal(15,8); emblemas_dia decimal(15,8)`

### `cartoes_usuario` (~0 linhas)

`id int(11) PK; usuario_id int(11); payment_token varchar(500); bandeira varchar(20); ultimos_digitos varchar(4); nome_titular varchar(255); mes_validade varchar(2); ano_validade varchar(4); ativo tinyint(1); criado_em timestamp`

### `cobrancas_cartao` (~0 linhas)

`id int(11) PK; usuario_id int(11); charge_id int(11); valor decimal(10,2); status varchar(50); motivo text; referencia_mes date; criado_em timestamp; atualizado_em timestamp`

## Pins (investimento)

### `resultados_financeiros` (~12 linhas)

`id_resultado int(11) PK; data_criacao timestamp; razao_social text; cnpj varchar(18); tipo_de_sociedade text; cnae_principal text; capital_social decimal(20,2); data_de_fundacao date; valor_financiamento_total decimal(20,2); valor_financiado_purg decimal(20,2); juros_a_a decimal(5,2); vencimento date; risco text; prazo int(11); resultado_financeiro decimal(20,2); ir decimal(20,2); motivo_da_captacao text; descritivo text; garantias_oferecidas text; historico_com_nexoos text; capital_e_capacidade text; carater text; credito text; condicoes text; conexoes text; colateral text; controle text; crescimento_12_meses decimal(5,2); perfil_das_receitas text; site text; facebook text; instagram text; cobertura_sinistro int(11); flag_sinistro int(11); data_sinistro date; status_ativo int(11)`

### `tokens` (~12 linhas)

`id_token int(11) PK; id_resultado int(11); razao_social text; data_criacao timestamp; vencimento date; dias_vencimento int(11); valor_token decimal(15,2); quantidade_tokens int(11); rendimento_token decimal(15,8); risco text; flag_sinistro int(11); data_sinistro date; status_ativo int(11)`

### `tokens_historico` (~2731 linhas)

`id bigint(20) unsigned PK; data date; token_id int(11); token_ipo int(11); token_freefloat int(11)`

### `usuario_tokens` (~170 linhas)

`id int(11) PK; usuario_id int(11); token_id int(11); quantidade_tokens int(11); rendimento_token decimal(15,8); flag_sinistro int(11); is_sandbox tinyint(1)`

### `transacoes` (~7975 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); id_token int(11); quantidade_token int(11); valor_transacao decimal(20,2); tipo_transacao text`

### `emblemas` (~3191 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); pagamento_emblemas decimal(10,8)`

### `porcentagem_emblemas` (~1 linhas)

`id int(11) PK; porcentagem_emblemas decimal(5,2); ultima_alteracao timestamp; taxa_ir decimal(5,4)`

### `assinatura` (~3446 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); pagamento_assinatura decimal(10,8)`

### `porcentagem_assinatura` (~0 linhas)

`id int(11); porcentagem_assinatura decimal(5,2); ultima_alteracao timestamp`

### `planos_historico` (~354 linhas)

`id int(11) PK; data_criacao timestamp; poppy_basic int(11); poppy_pro int(11)`

### `taxa_cdi` (~1 linhas)

`id tinyint(4) PK; valor decimal(6,4); atualizado_em timestamp; proxima_reuniao_copom date`

## Pix Automático

### `pix_automatico_recorrencias` (~3 linhas)

`id int(11) PK; usuario_id int(11); objetivo_id int(11); dia_pagamento tinyint(4); status enum('PENDENTE','ATIVA','REJEITADA','EXPIRADA','CANCELADA','INATIVA'); motivo_status varchar(255); contrato varchar(40) UNI; id_rec varchar(64) UNI; loc_id bigint(20); pix_copia_e_cola text; valor_referencia decimal(20,2); data_inicial date; autorizada_em datetime; encerrada_em datetime; criado_em timestamp; atualizado_em timestamp; ativo_flag tinyint(4)`

### `pix_automatico_cobrancas` (~6 linhas)

`id int(11) PK; recorrencia_id int(11); usuario_id int(11); objetivo_id int(11); meta_id int(11); ciclo date; txid varchar(35) UNI; valor decimal(20,2); data_vencimento date; status enum('CRIANDO','ATIVA','LIQUIDADA','FALHA','CANCELADA','ERRO_CRIACAO','DIVERGENTE'); status_efi varchar(40); end_to_end_id varchar(40); tentativas int(11); deposito_id int(11); motivo varchar(255); creditado_em datetime; criado_em timestamp; atualizado_em timestamp`

### `pix_automatico_eventos` (~14618 linhas)

`id bigint(20) PK; criado_em timestamp(3); recorrencia_id int(11); cobranca_id int(11); usuario_id int(11); origem varchar(20); tipo varchar(50); nivel enum('info','warn','error'); detalhe text`

## Objetivos, pontos e ranking

### `objetivos` (~310 linhas)

`id int(11) PK; usuario_id int(11); objetivo_id int(11); objetivo_numero int(11); objetivo_investir decimal(10,2); objetivo_pontos int(11); data_limite date; objetivo_completo tinyint(1); status_ativo tinyint(1); saldo_alocado decimal(20,8)`

### `objetivos_descricao` (~18 linhas)

`id int(11) UNI; data_criacao datetime; usuario_id int(11); objetivo_id int(11) PK; objetivo_descricao text; objetivo_numero_total int(11); objetivo_valor_total float; objetivo_pontos_total int(11); objetivo_completo int(11); decisao_pos_conclusao_pendente tinyint(1); status_ativo tinyint(1); is_patrimonio tinyint(1); primeiro_aporte_feito tinyint(1); percentual_distribuicao decimal(5,4); saldo_alocado_total decimal(20,8)`

### `objetivos_recalculos_historico` (~21 linhas)

`id int(10) unsigned PK; data_criacao timestamp; usuario_id int(11); objetivo_id int(11); motivo enum('trava_inicial','alteracao_alvo','alteracao_prazo','diluicao_meta_vencida','alongamento_meta_vencida'); saldo_na_data decimal(20,8)`

### `ranking` (~15 linhas)

`posicao int(10) unsigned UNI; usuario_id int(11) PK; apelido varchar(255); pontos int(11); liga varchar(50); avatar_id int(11); atualizado_em datetime`

## Lulu (taxas de cartão/Pix)

### `lulu_config` (~1 linhas)

`id int(11) PK; percentual_deducao decimal(5,2); taxa_cartao_percentual decimal(5,2); percentual_deducao_pix decimal(5,2); taxa_pix_percentual decimal(5,2); taxa_pix_automatico_valor decimal(10,2); atualizado_em timestamp`

### `lulu_deducoes` (~2093 linhas)

`id int(11) PK; taxa_id int(11); usuario_id int(11); valor_deduzido decimal(20,8); criado_em timestamp`

### `lulu_historico_diario` (~253 linhas)

`id int(11) PK; data date UNI; total_pendente decimal(20,8); total_usuarios int(11); criado_em timestamp`

### `lulu_taxas` (~50 linhas)

`id int(11) PK; usuario_id int(11); cobranca_cartao_id int(11); deposito_id int(11); tipo enum('cartao','pix','pix_automatico'); valor_taxa decimal(10,2); valor_recuperado decimal(20,8); status varchar(20); criado_em timestamp`

## Modo família

### `familia_relacionamentos` (~2 linhas)

`id int(11) PK; guardiao_id int(11); tutelado_id int(11); status enum('ativo','revogado'); token_acesso_hash varchar(128); criado_em datetime; atualizado_em datetime`

### `familia_permissoes` (~1 linhas)

`id int(11) PK; tutelado_id int(11) UNI; pode_sacar tinyint(1); exige_aprovacao_saque tinyint(1); chaves_pix_autorizadas longtext; pode_depositar tinyint(1); pode_criar_objetivos tinyint(1); pode_alterar_perfil tinyint(1); pode_alterar_pix tinyint(1); atualizado_em datetime`

### `familia_convites` (~4 linhas)

`id int(11) PK; guardiao_id int(11); email_convidado varchar(255); token_convite varchar(128) UNI; status enum('pendente','aceito','expirado','cancelado'); expira_em datetime; criado_em datetime`

### `familia_convites_guardiao` (~6 linhas)

`id int(11) PK; tutelado_id int(11); email_convidado varchar(255); token_convite varchar(128) UNI; status enum('pendente','aceito','expirado','cancelado'); expira_em datetime; criado_em datetime`

### `familia_acessos_log` (~45 linhas)

`id int(11) PK; guardiao_id int(11); tutelado_id int(11); acao varchar(100); criado_em datetime`

### `familia_saques_aprovacao` (~1 linhas)

`id int(11) PK; tutelado_id int(11); guardiao_aprovador_id int(11); valor decimal(20,2); chave_pix varchar(100); status enum('pendente','aprovado','rejeitado','expirado'); motivo_rejeicao text; saque_id int(11); criado_em datetime; decidido_em datetime`

## Notificações e Nami

### `notificacoes` (~1265 linhas)

`id int(11) PK; data_criacao timestamp; usuario_id int(11); tipo enum('deposito_confirmado','saque_confirmado','saque_falhou','meta_atingida','meta_mensal_incompleta','resumo_semanal','meta_vencida','novo_usuario','novo_objetivo','sem_objetivo'); payload longtext; status enum('pendente','enviado','falhou'); data_envio datetime; tentativas tinyint(4); prioridade varchar(7)`

### `nami_mensagens` (~497 linhas)

`id int(11) PK; canal enum('chat','whatsapp'); usuario_id int(11); telefone varchar(20); sessao_id varchar(100); mensagem text; resposta text; created_at datetime`

### `push_notificacoes` (~1081 linhas)

`id int(11) PK; usuario_id int(11); tipo varchar(64); titulo varchar(255); corpo text; criado_em timestamp; visto_em timestamp`

### `push_templates` (~18 linhas)

`id int(11) PK; tipo varchar(64) UNI; titulo varchar(255); corpo text; screen varchar(100); escopo enum('individual','broadcast'); ativo tinyint(1); data_criacao timestamp; data_atualizacao timestamp`

### `push_tokens` (~9 linhas)

`id int(11) PK; usuario_id int(11); token varchar(255) UNI; plataforma enum('android','ios'); data_criacao timestamp; data_atualizacao timestamp`

### `eventos` (~6 linhas)

`id int(11) PK; tipo enum('informativo','interativo'); titulo varchar(255); mensagem text; acao varchar(100); payload longtext; usuario_id int(11); criado_em datetime; expira_em datetime; ativo tinyint(1)`

### `eventos_usuarios` (~6 linhas)

`id int(11) PK; evento_id int(11); usuario_id int(11); interagiu tinyint(1); interagido_em datetime`

## Operação e observabilidade

### `rotinas` (~20 linhas)

`id int(11) PK; data_criacao timestamp; hora_agendada time; frequencia enum('diaria','semanal'); dia_semana tinyint(3) unsigned; ultima_execucao timestamp; descricao text; status_execucao enum('SUCESSO','FALHA','PENDENTE'); usuario text; status_ativo int(11)`

### `erros_ocorrencias` (~29 linhas)

`id int(11) PK; ticket_id int(11); usuario_id int(11); rota varchar(255); mensagem_erro text; contexto text; criado_em datetime; notificado_resolucao tinyint(1)`

### `erros_tickets` (~5 linhas)

`id int(11) PK; assinatura varchar(255); status enum('aberto','resolvido'); primeira_ocorrencia_em datetime; resolvido_em datetime; solucao_texto text`

### `replay_eventos` (~462 linhas)

`id bigint(20) unsigned PK; usuario_id int(11); criado_em timestamp; metodo varchar(10); rota varchar(255); status_code smallint(5) unsigned; body_request mediumtext; body_response mediumtext; ip varchar(45)`

### `contas_internas_analytics` (~4 linhas)

`usuario_id int(11) PK; motivo varchar(255); criado_em timestamp`

## Módulo financeiro

### `financeiro_assinaturas` (~0 linhas)

`id int(11) PK; usuario_id int(11); origem varchar(20); status varchar(20); iniciado_em timestamp; renovado_em timestamp; cancelado_em timestamp; criado_em timestamp; atualizado_em timestamp`

## Views

- `ranking_dados` — dados agregados do ranking (ver `migrations/criar_view_ranking_dados.sql`).
## Triggers (lógica de negócio no banco)

> Qualquer alteração nas tabelas abaixo precisa considerar estes triggers. Eles rodam dentro da mesma transação do comando que os disparou.

| Trigger | Tabela / evento | Efeito |
|---|---|---|
| `trg_users_before_insert` | users BEFORE INSERT | Gera `usuario_id = MAX + 1` |
| `trg_users_before_insert_adulto` | users BEFORE INSERT | `adulto = idade >= 18` |
| `trg_users_after_insert_carteira` | users AFTER INSERT | Cria a linha em `carteiras` |
| `trg_users_before_update_assinatura` | users BEFORE UPDATE | Atualiza `data_ultima_alteracao_assinatura` |
| `trg_users_before_update_adulto` | users BEFORE UPDATE | Recalcula `adulto` se mudar a data de nascimento |
| `trg_users_after_update_status` | users AFTER UPDATE | `CALL sp_atualizar_status_ativo` (propaga status) |
| `trg_users_after_update_apelido` / `_avatar_id` | users AFTER UPDATE | Sincroniza `ranking` |
| `trg_resultados_financeiros_after_insert` | resultados_financeiros AFTER INSERT | Emite os `tokens` (Pins): `FLOOR(valor_financiado_purg/1000)*100000` unidades |
| `trg_resultados_financeiros_after_update_tokens` | resultados_financeiros AFTER UPDATE | Propaga sinistro para `tokens` |
| `trg_resultados_financeiros_after_update_status` | resultados_financeiros AFTER UPDATE | Propaga `status_ativo` para `tokens` |
| `trg_tokens_after_insert` | tokens AFTER INSERT | Cria o estoque inicial em `usuario_tokens` do usuário 1 (tesouro) |
| `trg_usuario_tokens_before_insert_rendimento` / `before_update_rendimento` | usuario_tokens | `rendimento_token = tokens.rendimento_token * quantidade` |
| `trg_usuario_tokens_after_insert_investido` / `after_update_investido` | usuario_tokens | `carteiras.investido = SUM(quantidade) * 0,01` |
| `trg_carteiras_before_update` | carteiras BEFORE UPDATE | Em mudança de saldo/investido recalcula `pontos_permanentes` (metas concluídas) e `pontos_volateis` → `pontos` |
| `trg_ranking_atualizar` | carteiras AFTER UPDATE | Se `pontos`/`liga` mudam, **recria a tabela `ranking` inteira** (DELETE + INSERT com ROW_NUMBER) |

## Procedures

| Procedure | Uso |
|---|---|
| `sp_atualizar_status_ativo(usuario_id, status)` | Chamada pelo trigger de status de `users`; propaga para carteira/posições |
| `sp_inserir_tokens_historico` | Snapshot diário do free float (rotina id 1) |

## Events
Nenhum event do MySQL. Todo agendamento é feito no Node (`controllers/rotinas/cron.js`).
