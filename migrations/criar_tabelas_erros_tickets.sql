-- Sistema de tickets de erro: agrupa erros inesperados (5xx, falha de rede,
-- crash de tela) — NÃO erros de validação normais (senha errada, CPF
-- inválido) — pra avisar o usuário que a equipe foi notificada, e depois
-- avisar via push todo mundo que teve o mesmo erro quando for resolvido.

CREATE TABLE IF NOT EXISTS erros_tickets (
    id                     INT AUTO_INCREMENT PRIMARY KEY,
    assinatura             VARCHAR(255) NOT NULL,
    status                 ENUM('aberto','resolvido') NOT NULL DEFAULT 'aberto',
    primeira_ocorrencia_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolvido_em           DATETIME NULL,
    solucao_texto          TEXT NULL,
    INDEX idx_assinatura_status (assinatura, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS erros_ocorrencias (
    id                    INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id             INT NOT NULL,
    usuario_id            INT NULL,
    rota                  VARCHAR(255) NULL,
    mensagem_erro         TEXT NULL,
    contexto              TEXT NULL,
    criado_em             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notificado_resolucao  TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_ticket (ticket_id),
    INDEX idx_usuario (usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Template de push pro aviso de resolução — {{chave}} é substituído em tempo
-- de envio pelas variáveis passadas em enviarPushTemplate() (mesma sintaxe
-- dos templates existentes, ver criar_tabela_push_templates.sql).
INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('erro_resolvido', 'Problema resolvido!', 'O problema que você teve (Ticket #{{ticket_id}}) foi corrigido: {{solucao}}', 'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;
