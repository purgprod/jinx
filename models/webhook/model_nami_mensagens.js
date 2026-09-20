const connection = require('../../database/database_purg');
const logger = require('../../logger');

const NamiMensagensModel = {
    async registrar({ canal, usuario_id, telefone, sessao_id, mensagem, resposta }) {
        const query = `
            INSERT INTO nami_mensagens (canal, usuario_id, telefone, sessao_id, mensagem, resposta)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [canal, usuario_id ?? null, telefone ?? null, sessao_id ?? null, mensagem, resposta], (error, results) => {
                if (error) {
                    logger.error('[Nami] Erro ao registrar mensagem:', error);
                    return reject(new Error('Erro ao registrar mensagem.'));
                }
                resolve(results.insertId);
            });
        });
    },
};

module.exports = NamiMensagensModel;
