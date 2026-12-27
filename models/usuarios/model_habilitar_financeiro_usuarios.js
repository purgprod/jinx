// models/usuarios/model_habilitar_financeiro_usuarios.js
const connection = require('../../database/database_purg');
const logger = require('../../logger');

class UsersHabilitarFinanceiroModel {

    // Método para habilitar o módulo Financeiro de um usuário
    static async habilitarFinanceiro(id) {
        const sqlQuery = `UPDATE users SET financeiro_habilitado = 1 WHERE usuario_id = ?`;
        logger.info(`Habilitando o módulo Financeiro para o usuário com ID: ${id}`);

        return new Promise((resolve, reject) => {
            connection.query(sqlQuery, [id], (error, results) => {
                if (error) {
                    logger.error(`Erro ao habilitar o Financeiro para o usuário com ID: ${id} - ${error.message}`);
                    reject(error);
                } else {
                    if (results.affectedRows > 0) {
                        logger.info(`Módulo Financeiro habilitado para o usuário com ID: ${id}.`);
                    } else {
                        logger.warn(`Nenhum usuario foi atualizado para o ID: ${id}. Verifique se este ID existe.`);
                    }
                    resolve(results);
                }
            });
        });
    }

    // Lista os usuario_id de quem está com o módulo Financeiro habilitado —
    // usado pela rotina de avisos (controller_financeiro_avisos.js) pra saber
    // quem consultar na Sona.
    static async listarUsuariosHabilitados() {
        const sqlQuery = `SELECT usuario_id FROM users WHERE financeiro_habilitado = 1`;

        return new Promise((resolve, reject) => {
            connection.query(sqlQuery, (error, results) => {
                if (error) {
                    logger.error(`Erro ao listar usuários habilitados no Financeiro: ${error.message}`);
                    return reject(error);
                }
                resolve(results.map((r) => r.usuario_id));
            });
        });
    }
}

module.exports = UsersHabilitarFinanceiroModel;
