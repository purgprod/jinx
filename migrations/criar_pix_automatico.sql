-- Pix Automático (Efí) — débito mensal da parcela de cada objetivo.
-- Ver services/pix_automatico_service.js.

CREATE TABLE IF NOT EXISTS pix_automatico_recorrencias (
    id                 INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id         INT NOT NULL,
    objetivo_id        INT NOT NULL,
    dia_pagamento      TINYINT NOT NULL COMMENT '1, 10, 15 ou 20',
    status             ENUM('PENDENTE','ATIVA','REJEITADA','EXPIRADA','CANCELADA','INATIVA') NOT NULL DEFAULT 'PENDENTE',
    motivo_status      VARCHAR(255) NULL,
    contrato           VARCHAR(40) NOT NULL,
    id_rec             VARCHAR(64) NULL,
    loc_id             BIGINT NULL,
    pix_copia_e_cola   TEXT NULL,
    valor_referencia   DECIMAL(20,2) NOT NULL COMMENT 'Parcela no momento da autorização',
    data_inicial       DATE NOT NULL,
    autorizada_em      DATETIME NULL,
    encerrada_em       DATETIME NULL,
    criado_em          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    -- 1 enquanto a recorrência está viva; NULL depois. Com o UNIQUE abaixo,
    -- garante no banco no máximo UMA recorrência viva por objetivo.
    ativo_flag         TINYINT AS (IF(status IN ('PENDENTE','ATIVA'), 1, NULL)) STORED,
    UNIQUE KEY uq_par_contrato (contrato),
    UNIQUE KEY uq_par_id_rec (id_rec),
    UNIQUE KEY uq_par_objetivo_vivo (objetivo_id, ativo_flag),
    KEY idx_par_usuario (usuario_id, status),
    KEY idx_par_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pix_automatico_cobrancas (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    recorrencia_id   INT NOT NULL,
    usuario_id       INT NOT NULL,
    objetivo_id      INT NOT NULL,
    meta_id          INT NULL,
    ciclo            DATE NOT NULL COMMENT 'Primeiro dia do mês da meta cobrada',
    txid             VARCHAR(35) NOT NULL,
    valor            DECIMAL(20,2) NOT NULL,
    data_vencimento  DATE NOT NULL,
    status           ENUM('CRIANDO','ATIVA','LIQUIDADA','FALHA','CANCELADA','ERRO_CRIACAO','DIVERGENTE') NOT NULL DEFAULT 'CRIANDO',
    status_efi       VARCHAR(40) NULL,
    end_to_end_id    VARCHAR(40) NULL,
    tentativas       INT NOT NULL DEFAULT 0,
    deposito_id      INT NULL,
    motivo           VARCHAR(255) NULL,
    creditado_em     DATETIME NULL,
    criado_em        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_pac_txid (txid),
    UNIQUE KEY uq_pac_ciclo (recorrencia_id, ciclo),
    KEY idx_pac_status (status, data_vencimento),
    KEY idx_pac_usuario (usuario_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Trilha de auditoria: TUDO que acontece (chamadas à Efí, webhooks, crons,
-- ações do usuário). Nunca guarda CPF completo nem o copia e cola.
CREATE TABLE IF NOT EXISTS pix_automatico_eventos (
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    criado_em       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    recorrencia_id  INT NULL,
    cobranca_id     INT NULL,
    usuario_id      INT NULL,
    origem          VARCHAR(20) NOT NULL COMMENT 'usuario|cron|webhook|efi|sistema|admin',
    tipo            VARCHAR(50) NOT NULL,
    nivel           ENUM('info','warn','error') NOT NULL DEFAULT 'info',
    detalhe         TEXT NULL,
    KEY idx_pae_criado (criado_em),
    KEY idx_pae_rec (recorrencia_id),
    KEY idx_pae_cob (cobranca_id),
    KEY idx_pae_nivel (nivel, criado_em),
    KEY idx_pae_tipo (tipo, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('pix_auto_ativado',   'Débito automático ativado ✅', 'Sua parcela de {{objetivo}} será cobrada todo mês no dia {{dia}}.', 'individual'),
    ('pix_auto_cobranca',  'Cobrança automática a caminho', 'Vamos debitar R$ {{valor}} da parcela de {{objetivo}} no dia {{data}}. Deixe saldo na conta.', 'individual'),
    ('pix_auto_falha',     'Não conseguimos debitar sua parcela', 'O débito de R$ {{valor}} de {{objetivo}} não foi concluído. Toque para resolver.', 'individual'),
    ('pix_auto_cancelado', 'Débito automático desativado', 'O débito automático de {{objetivo}} foi desativado. {{motivo}}', 'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;

-- Rotinas monitoradas no painel (ver cron.js)
INSERT INTO rotinas (id, hora_agendada, frequencia, descricao, status_execucao, usuario, status_ativo) VALUES
    (19, '07:30:00', 'diaria', '[PixAuto] Criar cobranças do dia', 'PENDENTE', 'Sistema', 1),
    (20, '00:05:00', 'diaria', '[PixAuto] Sincronizar recorrências e cobranças (a cada 30 min)', 'PENDENTE', 'Sistema', 1)
ON DUPLICATE KEY UPDATE id = id;
