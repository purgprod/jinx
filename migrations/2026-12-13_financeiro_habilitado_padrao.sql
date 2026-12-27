-- migrations/2026-12-13_financeiro_habilitado_padrao.sql
-- Módulo Financeiro liberado para todos: habilita quem já existe e faz todo
-- cadastro novo nascer habilitado (os INSERTs de users não informam a coluna).
-- Estado anterior salvo em /root/dados/backups/financeiro_habilitado_antes_20261213.tsv
ALTER TABLE users ALTER COLUMN financeiro_habilitado SET DEFAULT 1;
UPDATE users SET financeiro_habilitado = 1 WHERE financeiro_habilitado = 0;
