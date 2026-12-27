const connection = require('../../database/database_purg');
const logger = require('../../logger');

const MetaVencidaModel = {
    // Retorna os usuários ativos com metas incompletas vencidas HÁ MAIS DE 10 DIAS (mesma regra do
    // aviso de decisão dentro do app, model_meta_vencida_usuario.js: DATEDIFF > 10) — o push diz
    // "vencido há mais de 10 dias / precisamos tomar uma decisão", então só faz sentido quando a
    // decisão já existe. Os dias do mês em que isso roda (11 e 25) estão no cron.
    async buscarMetasVencidas() {
        const query = `
            SELECT
                u.usuario_id,
                u.celular,
                od.objetivo_descricao  AS objetivo_nome,
                o.objetivo_numero      AS meta_numero,
                o.objetivo_investir    AS valor_meta,
                o.saldo_alocado        AS valor_alocado,
                o.data_limite,
                DATEDIFF(CURDATE(), o.data_limite) AS dias_atraso
            FROM users u
            INNER JOIN objetivos_descricao od
                ON od.usuario_id = u.usuario_id
                AND od.status_ativo = 1
                AND NOT EXISTS (
                    SELECT 1 FROM pix_automatico_recorrencias par
                    WHERE par.objetivo_id = od.objetivo_id AND par.status = 'ATIVA'
                )
            INNER JOIN objetivos o
                ON o.objetivo_id = od.objetivo_id
                AND o.status_ativo = 1
                AND o.objetivo_completo = 0
                AND (o.objetivo_investir - o.saldo_alocado) > 0.009
                AND DATEDIFF(CURDATE(), o.data_limite) > 10
            WHERE u.status_ativo = 1
              AND u.celular IS NOT NULL
            ORDER BY u.usuario_id ASC, od.objetivo_id ASC, o.objetivo_numero ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Nami] Erro ao buscar metas vencidas:', error);
                    return reject(new Error('Erro ao buscar metas vencidas.'));
                }
                resolve(results);
            });
        });
    },
};

module.exports = MetaVencidaModel;
