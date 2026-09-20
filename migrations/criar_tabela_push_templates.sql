CREATE TABLE IF NOT EXISTS push_templates (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    tipo             VARCHAR(64) NOT NULL,
    titulo           VARCHAR(255) NOT NULL,
    corpo            TEXT NOT NULL,
    escopo           ENUM('individual','broadcast') NOT NULL DEFAULT 'individual',
    ativo            TINYINT(1) NOT NULL DEFAULT 1,
    data_criacao     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    data_atualizacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_push_templates_tipo (tipo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Templates que já existiam hardcoded no código (controllers de depósito/saque) —
-- migrados pra cá pra ficarem editáveis no painel admin sem precisar mexer em código.
-- {{chave}} é substituído em tempo de envio pelas variáveis passadas em enviarPushTemplate().
INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('deposito_confirmado', 'Depósito confirmado', 'Seu depósito de R$ {{valor}} foi confirmado.', 'individual'),
    ('saque_confirmado', 'Saque confirmado', 'Seu saque de R$ {{valor}} foi confirmado.', 'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;
