const connection = require('../../database/database_purg');
const logger = require('../../logger');

const MetasVencidasUsuarioModel = {
    async buscarPorUsuario(usuario_id) {
        const query = `
            SELECT
                od.objetivo_descricao          AS objetivo_nome,
                o.objetivo_numero              AS meta_numero,
                o.objetivo_investir            AS valor_meta,
                o.saldo_alocado                AS valor_alocado,
                o.data_limite,
                DATEDIFF(CURDATE(), o.data_limite) AS dias_atraso
            FROM objetivos_descricao od
            INNER JOIN objetivos o
                ON o.objetivo_id = od.objetivo_id
                AND o.status_ativo    = 1
                AND o.objetivo_completo = 0
                AND (o.objetivo_investir - o.saldo_alocado) > 0.009
                AND DATEDIFF(CURDATE(), o.data_limite) > 0
            WHERE od.usuario_id  = ?
              AND od.status_ativo = 1
            ORDER BY od.objetivo_id ASC, o.objetivo_numero ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) {
                    logger.error('[Webhook] Erro ao buscar metas vencidas do usuário:', error);
                    return reject(new Error('Erro ao buscar metas vencidas.'));
                }
                resolve(results);
            });
        });
    },

    // Fallback: retorna as metas do payload da notificação pendente mais recente
    // de meta_vencida para o usuário. Usado quando a query ao vivo retorna vazio
    // (ex: meta foi concluída depois da notificação ser criada).
    async buscarPayloadNotificacaoPendente(usuario_id) {
        const query = `
            SELECT payload
            FROM notificacoes
            WHERE usuario_id = ?
              AND tipo = 'meta_vencida'
              AND status = 'pendente'
            ORDER BY data_criacao DESC
            LIMIT 1
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) {
                    logger.error('[Webhook] Erro ao buscar payload de notificação meta_vencida:', error);
                    return reject(new Error('Erro ao buscar payload de notificação.'));
                }
                if (!results.length) return resolve(null);
                const payload = typeof results[0].payload === 'string'
                    ? JSON.parse(results[0].payload)
                    : results[0].payload;
                resolve(payload?.metas ?? null);
            });
        });
    },
};

module.exports = MetasVencidasUsuarioModel;
