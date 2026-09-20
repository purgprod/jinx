const connection = require('../../database/database_purg');
const logger = require('../../logger');

const PushTokensModel = {
    async registrar(usuario_id, token, plataforma) {
        const query = `
            INSERT INTO push_tokens (usuario_id, token, plataforma)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE usuario_id = VALUES(usuario_id), plataforma = VALUES(plataforma)
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id, token, plataforma], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao registrar token usuario_id=${usuario_id}:`, error);
                    return reject(new Error('Erro ao registrar token de push.'));
                }
                resolve(results);
            });
        });
    },

    async buscarPorUsuario(usuario_id) {
        const query = `SELECT token FROM push_tokens WHERE usuario_id = ?`;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao buscar tokens usuario_id=${usuario_id}:`, error);
                    return reject(new Error('Erro ao buscar tokens de push.'));
                }
                resolve(results.map(r => r.token));
            });
        });
    },

    async buscarTodos() {
        const query = `SELECT token FROM push_tokens`;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Push] Erro ao buscar todos os tokens:', error);
                    return reject(new Error('Erro ao buscar tokens de push.'));
                }
                resolve(results.map(r => r.token));
            });
        });
    },

    // Usado no broadcast pra registrar a notificação no histórico de cada usuário
    // (histórico é por usuário, não por dispositivo/token).
    async buscarTodosComUsuario() {
        const query = `SELECT token, usuario_id FROM push_tokens`;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Push] Erro ao buscar todos os tokens com usuário:', error);
                    return reject(new Error('Erro ao buscar tokens de push.'));
                }
                resolve(results);
            });
        });
    },

    async remover(token) {
        const query = `DELETE FROM push_tokens WHERE token = ?`;
        return new Promise((resolve, reject) => {
            connection.query(query, [token], (error, results) => {
                if (error) {
                    logger.error('[Push] Erro ao remover token:', error);
                    return reject(new Error('Erro ao remover token de push.'));
                }
                resolve(results.affectedRows);
            });
        });
    },
};

module.exports = PushTokensModel;
