// models/endpoints/model_saque_buscar_todos_pendentes.js
const connection = require('../../database/database_purg');
const logger = require('../../logger');

const BuscarTodosSaquesPendentesModel = {
    async getTodosPendentes() {
        // Nome junto: o lembrete no Telegram serve pra fazer a transferência
        // manual sem abrir o portal (nome + chave Pix + valor).
        const sqlQuery = `SELECT s.*, u.nome_completo, u.apelido
        FROM saques s
        LEFT JOIN users u ON u.usuario_id = s.usuario_id
        WHERE s.status_saque = 'Processando'
        ;`
        return new Promise((resolve, reject) => {
            connection.query(sqlQuery, (error, results) => {
                if (error) {
                    logger.error('Erro ao buscar saques pendentes:', error);
                    reject(new Error('Erro ao buscar saques pendentes'));
                } else {
                    resolve(results);
                }
            });
        });
    }
};

module.exports = BuscarTodosSaquesPendentesModel;
