// models/admin/model_chat_ia.js
// Uso do chat com IA (Nami) — app e WhatsApp — para a tela de Chat IA e o Dashboard.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const ChatIaModel = {
    async estatisticas() {
        const query = `
            SELECT
                COUNT(*) AS total_mensagens,
                SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) AS mensagens_hoje,
                SUM(CASE WHEN canal = 'chat' THEN 1 ELSE 0 END) AS total_chat,
                SUM(CASE WHEN canal = 'whatsapp' THEN 1 ELSE 0 END) AS total_whatsapp,
                COUNT(DISTINCT usuario_id) AS usuarios_unicos,
                COUNT(DISTINCT telefone) AS telefones_unicos
            FROM nami_mensagens
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar estatísticas do chat IA:', error);
                    return reject(new Error('Erro ao buscar estatísticas do chat IA.'));
                }
                resolve(results[0]);
            });
        });
    },

    async mensagensPorMes(meses) {
        const query = `
            SELECT
                DATE_FORMAT(created_at, '%Y-%m') AS mes,
                SUM(CASE WHEN canal = 'chat' THEN 1 ELSE 0 END) AS chat,
                SUM(CASE WHEN canal = 'whatsapp' THEN 1 ELSE 0 END) AS whatsapp
            FROM nami_mensagens
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? MONTH)
            GROUP BY DATE_FORMAT(created_at, '%Y-%m')
            ORDER BY mes ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [meses], (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar mensagens do chat IA por mês:', error);
                    return reject(new Error('Erro ao buscar mensagens do chat IA por mês.'));
                }
                resolve(results);
            });
        });
    },

    async listar({ canal, busca, limit, offset }) {
        const condicoes = [];
        const params = [];

        if (canal === 'chat' || canal === 'whatsapp') {
            condicoes.push('m.canal = ?');
            params.push(canal);
        }
        if (busca) {
            condicoes.push('(m.telefone LIKE ? OR m.mensagem LIKE ? OR u.apelido LIKE ?)');
            const termo = `%${busca}%`;
            params.push(termo, termo, termo);
        }

        const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
        const query = `
            SELECT
                m.id, m.canal, m.usuario_id, u.apelido, m.telefone, m.sessao_id,
                m.mensagem, m.resposta, m.created_at
            FROM nami_mensagens m
            LEFT JOIN users u ON u.usuario_id = m.usuario_id
            ${where}
            ORDER BY m.created_at DESC
            LIMIT ? OFFSET ?
        `;
        params.push(limit, offset);

        return new Promise((resolve, reject) => {
            connection.query(query, params, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao listar mensagens do chat IA:', error);
                    return reject(new Error('Erro ao listar mensagens do chat IA.'));
                }
                resolve(results);
            });
        });
    },
};

module.exports = ChatIaModel;
