-- Marca quando o usuário mandou a PRIMEIRA mensagem de verdade pro Nami no
-- WhatsApp (nunca somos nós que mandamos primeiro — ver conversa sobre a
-- extensão via WhatsApp). NULL = nunca contatou. Preenchido pelo
-- controller_nami.js (logMensagem) quando canal='whatsapp' chega do n8n.
-- Usado pra: (1) parar de repetir o lembrete assim que a pessoa contata,
-- (2) acompanhamento no Dashboard do painel Jinx.
ALTER TABLE users
  ADD COLUMN whatsapp_primeiro_contato_em DATETIME NULL AFTER nami_ativo;
