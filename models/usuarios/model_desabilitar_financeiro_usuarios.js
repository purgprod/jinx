// models/usuarios/model_desabilitar_financeiro_usuarios.js
const connection = require('../../database/database_purg');
const logger = require('../../logger');

class UsersDesabilitarFinanceiroModel {

    // Método para desabilitar o módulo Financeiro de um usuário
    static async desabilitarFinanceiro(id) {
        const sqlQuery = `UPDATE users SET financeiro_habilitado = 0 WHERE usuario_id = ?`;
        logger.info(`Desabilitando o módulo Financeiro para o usuário com ID: ${id}`);

        return new Promise((resolve, reject) => {
            connection.query(sqlQuery, [id], (error, results) => {
                if (error) {
                    logger.error(`Erro ao desabilitar o Financeiro para o usuário com ID: ${id} - ${error.message}`);
                    reject(error);
                } else {
                    if (results.affectedRows > 0) {
                        logger.info(`Módulo Financeiro desabilitado para o usuário com ID: ${id}.`);
                    } else {
                        logger.warn(`Nenhum usuario foi atualizado para o ID: ${id}. Verifique se este ID existe.`);
                    }
                    resolve(results);
                }
            });
        });
    }
}

module.exports = UsersDesabilitarFinanceiroModel;
