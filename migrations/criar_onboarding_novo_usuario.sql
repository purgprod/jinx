ALTER TABLE users
  ADD COLUMN onboarding_etapa VARCHAR(30) NOT NULL DEFAULT 'boas_vindas',
  ADD COLUMN onboarding_pulado TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN onboarding_concluido_em TIMESTAMP NULL;

-- Usuários que já existiam antes desse recurso não podem ver o tour do zero.
UPDATE users SET onboarding_etapa = 'concluido', onboarding_concluido_em = NOW();
