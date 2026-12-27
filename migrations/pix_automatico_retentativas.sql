-- migrations/pix_automatico_retentativas.sql
-- Novas tentativas automáticas de débito do Pix Automático (04/11/2026).
--
-- pix_auto_retentativa: aviso ao cliente quando o débito não passou e a
-- Purg pediu nova tentativa ao banco dele.
-- pix_auto_falha: estava no migrations/criar_pix_automatico.sql mas NÃO
-- existia no banco — o aviso de falha nunca era enviado. Recriado aqui.
INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('pix_auto_retentativa', 'Vamos tentar o débito de novo',
     'Não conseguimos debitar R$ {{valor}} da parcela de {{objetivo}}. Vamos tentar de novo no dia {{data}} — confira se há saldo na conta.',
     'individual'),
    ('pix_auto_falha', 'Não conseguimos debitar sua parcela',
     'O débito de R$ {{valor}} de {{objetivo}} não foi concluído. Toque para resolver.',
     'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;
