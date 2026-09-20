CREATE TABLE IF NOT EXISTS push_tokens (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id       INT NOT NULL,
    token            VARCHAR(255) NOT NULL,
    plataforma       ENUM('android','ios') NOT NULL,
    data_criacao     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    data_atualizacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_push_tokens_token (token),
    INDEX idx_push_tokens_usuario_id (usuario_id),
    FOREIGN KEY (usuario_id) REFERENCES users(usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
