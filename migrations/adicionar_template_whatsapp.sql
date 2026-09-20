-- Push "conheça o WhatsApp" — dispara 1x por usuário, 1 dia após o cadastro
-- (ver controllers/rotinas/controller_lembrete_whatsapp.js). Ao tocar, abre
-- o WhatsApp direto (não navega pra tela interna) — é a pessoa quem manda a
-- primeira mensagem pro Nami, de propósito.
INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES
    ('conheca_whatsapp', 'Só para te lembrar que dá para falar comigo pelo WhatsApp', 'Toque aqui e já manda um oi 👋', 'individual')
ON DUPLICATE KEY UPDATE tipo = tipo;
