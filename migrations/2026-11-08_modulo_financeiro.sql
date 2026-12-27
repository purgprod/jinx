-- migrations/2026-11-08_modulo_financeiro.sql
-- Módulo Financeiro (Sona Financeiro Pro/Basic): controle de gastos do
-- usuário, repassado pelo Jinx pra API da Sona (sona.purg.com.br/fin/api/pf).
--
-- financeiro_habilitado: gate de visibilidade controlado manualmente pelo
-- painel Jinx (rollout por usuário, Fase 1).
--
-- financeiro_assinaturas: fonte única de verdade de quem é "Pro" (linha com
-- status='ativo') ou "Basic" (nenhuma linha ativa), independente de ter
-- pago via Google Play (Android) ou via Sona/Pagar.me (web) — billing
-- unificado entre plataformas.

ALTER TABLE users ADD COLUMN financeiro_habilitado TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS financeiro_assinaturas (
    id            INT           AUTO_INCREMENT PRIMARY KEY,
    usuario_id    INT           NOT NULL,
    origem        VARCHAR(20)   NOT NULL, -- 'google_play' ou 'web_pagarme'
    status        VARCHAR(20)   NOT NULL DEFAULT 'ativo', -- 'ativo', 'cancelado', 'inadimplente'
    iniciado_em   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    renovado_em   TIMESTAMP     NULL,
    cancelado_em  TIMESTAMP     NULL,
    criado_em     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_usuario (usuario_id),
    INDEX idx_status  (status),
    CONSTRAINT fk_financeiro_assinaturas_usuario FOREIGN KEY (usuario_id)
        REFERENCES users(usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
