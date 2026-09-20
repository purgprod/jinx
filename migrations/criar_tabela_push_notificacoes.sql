CREATE TABLE IF NOT EXISTS push_notificacoes (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id   INT NOT NULL,
    tipo         VARCHAR(64) NOT NULL,
    titulo       VARCHAR(255) NOT NULL,
    corpo        TEXT NOT NULL,
    criado_em    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    visto_em     TIMESTAMP NULL DEFAULT NULL,
    INDEX idx_push_notificacoes_usuario_criado (usuario_id, criado_em),
    FOREIGN KEY (usuario_id) REFERENCES users(usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
