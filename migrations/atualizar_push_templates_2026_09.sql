-- Ajustes dos pushes (2026-09-20). Já aplicados em produção.

-- Depósito confirmado + meta atingida num push só (ver services/push_service.js: enviarPushDepositoConfirmado).
INSERT INTO push_templates (tipo, titulo, corpo, escopo, screen) VALUES
    ('deposito_confirmado_meta', 'Depósito confirmado e meta atingida! 🎉',
     'Seu depósito de R$ {{valor}} foi concluído e atingimos a meta {{concluidas}}/{{total}} de “{{objetivo}}”.',
     'individual', 'Objetivos')
ON DUPLICATE KEY UPDATE tipo = tipo;

-- Textos mais curtos.
UPDATE push_templates SET corpo = 'Você tem {{quantidade}} meta(s) que ainda não bateram esse mês. Bora dar uma olhada?'
 WHERE tipo = 'meta_mensal_incompleta';
UPDATE push_templates SET corpo = 'Você tem {{quantidade}} meta(s) com prazo vencido há mais de 10 dias. Precisamos tomar uma decisão...'
 WHERE tipo = 'meta_vencida';

-- Telas de destino ao tocar.
UPDATE push_templates SET screen = 'Objetivos' WHERE tipo = 'objetivo_concluido';
UPDATE push_templates SET screen = 'Home'      WHERE tipo = 'erro_resolvido';

-- Pushes que não fazem sentido para o produto.
DELETE FROM push_templates WHERE tipo IN ('novo_objetivo', 'sem_objetivo');
