-- migrations/adicionar_aprovacao_saque_familia.sql
-- Modo Família: aprovação de saque por transação.
--
-- Quando familia_permissoes.exige_aprovacao_saque = 1 para um tutelado, toda
-- solicitação de saque dele fica pendente em familia_saques_aprovacao até um
-- guardião aprovar ou rejeitar — em vez de ser executada direto como hoje
-- (que só depende de pode_sacar + chave Pix autorizada).

ALTER TABLE familia_permissoes
    ADD COLUMN exige_aprovacao_saque TINYINT(1) NOT NULL DEFAULT 0 AFTER pode_sacar;

CREATE TABLE familia_saques_aprovacao (
    id                     INT NOT NULL AUTO_INCREMENT,
    tutelado_id            INT NOT NULL,
    guardiao_aprovador_id  INT DEFAULT NULL,
    valor                  DECIMAL(20,2) NOT NULL,
    chave_pix              VARCHAR(100) NOT NULL,
    status                 ENUM('pendente','aprovado','rejeitado','expirado') NOT NULL DEFAULT 'pendente',
    motivo_rejeicao        TEXT DEFAULT NULL,
    saque_id               INT DEFAULT NULL,
    criado_em              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decidido_em            DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_tutelado (tutelado_id),
    KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
