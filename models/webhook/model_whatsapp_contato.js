// models/webhook/model_whatsapp_contato.js
// Rastreia se o usuário já mandou a primeira mensagem de verdade pro Nami no
// WhatsApp — nunca somos nós que mandamos primeiro (ver serviço de lembrete,
// controller_lembrete_whatsapp.js). Chamado por controller_nami.js
// (logMensagem) toda vez que o n8n reporta uma troca de mensagem no
// WhatsApp — não precisa de um webhook novo, aquela chamada já existe.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const WhatsappContatoModel = {
    // Só grava na PRIMEIRA vez (WHERE ... IS NULL) — chamadas seguintes são
    // no-op, o campo guarda o primeiro contato, não o último.
    async marcarPrimeiroContato(usuario_id) {
        const query = `
            UPDATE users SET whatsapp_primeiro_contato_em = NOW()
            WHERE usuario_id = ? AND whatsapp_primeiro_contato_em IS NULL
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) {
                    logger.error(`[WhatsappContato] Erro ao marcar primeiro contato usuario_id=${usuario_id}:`, error);
                    return reject(error);
                }
                resolve(results.affectedRows > 0);
            });
        });
    },
};

module.exports = WhatsappContatoModel;
