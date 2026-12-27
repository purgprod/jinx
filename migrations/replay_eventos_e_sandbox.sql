-- migrations/replay_eventos_e_sandbox.sql
-- Item 4 do backlog: (1) gravação de uso por usuário pra "replay" de bugs
-- reais, com retenção de 7 dias; (2) flag is_sandbox pra permitir clonar um
-- usuário real num usuário de teste sem esse teste contaminar agregados
-- globais (ranking de liga, free float de tokens, relatório gerencial etc).

-- 1) Log de uso — toda requisição autenticada é gravada aqui (ver
-- middleware/replay_recorder.js). Limpeza diária mantém só os últimos 7
-- dias (ver controllers/rotinas/cron.js).
CREATE TABLE IF NOT EXISTS replay_eventos (
    id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    usuario_id      INT NOT NULL,
    criado_em       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    metodo          VARCHAR(10) NOT NULL,
    rota            VARCHAR(255) NOT NULL,
    status_code     SMALLINT UNSIGNED NOT NULL,
    body_request    MEDIUMTEXT NULL,
    body_response   MEDIUMTEXT NULL,
    ip              VARCHAR(45) NULL,
    PRIMARY KEY (id),
    KEY idx_usuario_criado (usuario_id, criado_em),
    KEY idx_criado_em (criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2) Flag de sandbox — usuário de teste clonado a partir de um usuário real
-- (ver scripts/clonar_usuario_sandbox.js). Agregados GLOBAIS (soma entre
-- todos os usuários — ranking de liga, free float de tokens, relatório
-- gerencial etc) precisam excluir is_sandbox=1 explicitamente; consultas
-- por usuário (WHERE usuario_id = ?) não precisam de nenhuma mudança.
ALTER TABLE users      ADD COLUMN IF NOT EXISTS is_sandbox TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE carteiras  ADD COLUMN IF NOT EXISTS is_sandbox TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE usuario_tokens ADD COLUMN IF NOT EXISTS is_sandbox TINYINT(1) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_users_is_sandbox ON users (is_sandbox);
