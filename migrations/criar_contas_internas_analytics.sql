-- Analytics: lista única de contas que NÃO são clientes reais (sistema, testes),
-- pra toda tela de Analytics excluir da mesma forma — sem IDs espalhados/hardcoded
-- pelo código. Editável pelo painel (Analytics > Financeiro > "Contas internas").
CREATE TABLE IF NOT EXISTS contas_internas_analytics (
    usuario_id  INT NOT NULL PRIMARY KEY,
    motivo      VARCHAR(255) NOT NULL,
    criado_em   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (usuario_id) REFERENCES users(usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed: só a conta de sistema (criada em 2024, antes de qualquer cliente, nunca
-- fez um depósito de verdade) e a conta de teste usada pra QA. Usuários que são
-- da equipe mas usam a conta como cliente de verdade (com dinheiro próprio) NÃO
-- entram aqui — são clientes como qualquer outro.
INSERT INTO contas_internas_analytics (usuario_id, motivo) VALUES
    (1,  'Conta sistema/demo — criada em 2024, mais de um ano antes de qualquer cliente; nunca aparece em um depósito real'),
    (25, 'Conta de teste — usada pra validar funcionalidades novas (resetada periodicamente)')
ON DUPLICATE KEY UPDATE motivo = motivo;
