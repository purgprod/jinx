const connection = require('../../database/database_purg');
const logger = require('../../logger');

const PushTemplatesModel = {
    async listar() {
        const query = 'SELECT * FROM push_templates ORDER BY tipo';
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Push] Erro ao listar templates:', error);
                    return reject(new Error('Erro ao listar templates de push.'));
                }
                resolve(results);
            });
        });
    },

    async buscarPorTipo(tipo) {
        const query = 'SELECT * FROM push_templates WHERE tipo = ?';
        return new Promise((resolve, reject) => {
            connection.query(query, [tipo], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao buscar template tipo=${tipo}:`, error);
                    return reject(new Error('Erro ao buscar template de push.'));
                }
                resolve(results[0] ?? null);
            });
        });
    },

    async criar({ tipo, titulo, corpo, escopo }) {
        const query = 'INSERT INTO push_templates (tipo, titulo, corpo, escopo) VALUES (?, ?, ?, ?)';
        return new Promise((resolve, reject) => {
            connection.query(query, [tipo, titulo, corpo, escopo], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao criar template tipo=${tipo}:`, error);
                    return reject(error);
                }
                resolve(results.insertId);
            });
        });
    },

    async atualizar(tipo, { titulo, corpo, ativo, screen = null }) {
        const query = 'UPDATE push_templates SET titulo = ?, corpo = ?, screen = ?, ativo = ? WHERE tipo = ?';
        return new Promise((resolve, reject) => {
            connection.query(query, [titulo, corpo, screen ?? null, ativo ? 1 : 0, tipo], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao atualizar template tipo=${tipo}:`, error);
                    return reject(new Error('Erro ao atualizar template de push.'));
                }
                resolve(results.affectedRows);
            });
        });
    },
};

module.exports = PushTemplatesModel;
