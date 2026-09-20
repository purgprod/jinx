-- Decisão de meta vencida (Diluir / Alongar): novos motivos no histórico de recálculos.
-- (Já aplicado em produção em 2026-09-18.)
ALTER TABLE objetivos_recalculos_historico
    MODIFY motivo ENUM('trava_inicial','alteracao_alvo','alteracao_prazo','diluicao_meta_vencida','alongamento_meta_vencida') NOT NULL;
