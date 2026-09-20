-- migrations/criar_tabela_nami_mensagens.sql
-- Registro das mensagens trocadas no chat da Purg (app e WhatsApp), enviadas pelo n8n.

CREATE TABLE IF NOT EXISTS nami_mensagens (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  canal       ENUM('chat', 'whatsapp') NOT NULL,
  usuario_id  INT NULL,
  telefone    VARCHAR(20) NULL,
  sessao_id   VARCHAR(100) NULL,
  mensagem    TEXT NOT NULL,
  resposta    TEXT NOT NULL,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_canal (canal),
  INDEX idx_usuario_id (usuario_id),
  INDEX idx_telefone (telefone),
  INDEX idx_created_at (created_at)
);
