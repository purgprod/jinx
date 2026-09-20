-- migrations/adicionar_decisao_pos_conclusao.sql
-- Feature: quando o objetivo é concluído (todas as metas pagas), a pessoa
-- precisa decidir entre sacar o dinheiro ou criar um novo objetivo com o
-- saldo atual como aporte inicial. Esse campo marca essa decisão como
-- pendente no momento da conclusão (ver services/objetivos_service.js,
-- _concluirObjetivo) e é zerado quando ela escolhe uma das duas opções.

ALTER TABLE objetivos_descricao
  ADD COLUMN decisao_pos_conclusao_pendente TINYINT(1) NOT NULL DEFAULT 0 AFTER objetivo_completo;

-- Template de push pro aviso de objetivo concluído — reaproveitar
-- 'meta_atingida' seria confuso (nome/texto sugerem uma parcela, não o
-- objetivo inteiro, apesar de ele já só disparar na conclusão total hoje).
INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('objetivo_concluido', 'Objetivo concluído!', 'Você concluiu seu objetivo "{{objetivo}}"! Toque pra decidir o próximo passo.', 'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;
