-- migrations/recuperacao_senha_codigos.sql
-- Recuperação de senha de login com código separado da senha.
-- Antes: /api/v1/recuperar-senha TROCAVA a senha do usuário na hora pelo
-- código de 6 dígitos (qualquer um que soubesse o e-mail trancava a pessoa
-- fora da conta), e o código virava senha definitiva sem expirar — dava pra
-- tentar adivinhar pelo próprio /api/v1/login. Agora o código vive aqui,
-- expira em 15 minutos, aceita no máximo 5 tentativas e a senha só muda em
-- /api/v1/nova-senha (ver services/recuperacao_senha_service.js).
CREATE TABLE IF NOT EXISTS recuperacao_senha_codigos (
    id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
    usuario_id   INT NOT NULL,
    codigo_hash  VARCHAR(255) NOT NULL,
    criado_em    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_em    DATETIME NOT NULL,
    tentativas   TINYINT UNSIGNED NOT NULL DEFAULT 0,
    usado_em     DATETIME NULL,
    PRIMARY KEY (id),
    KEY idx_usuario_ativo (usuario_id, usado_em, expira_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
