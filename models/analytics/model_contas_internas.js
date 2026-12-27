// models/analytics/model_contas_internas.js
// Lista única de contas excluídas de TODA métrica de Analytics (sistema, testes) —
// existe pra nenhuma tela precisar hardcodar um ID de usuário. Editável pelo painel.

'use strict';

const pool = require('../../database/database_purg');

/** Subquery reaproveitada em toda query de Analytics — sempre a mesma definição de "cliente real". */
const CLAUSULA_EXCLUSAO = 'usuario_id NOT IN (SELECT usuario_id FROM contas_internas_analytics)';

async function run(sql, params = []) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

const ContasInternasModel = {
    CLAUSULA_EXCLUSAO,

    async listar() {
        return run(
            `SELECT ci.usuario_id, ci.motivo, ci.criado_em, u.apelido, u.email
             FROM contas_internas_analytics ci
             INNER JOIN users u ON u.usuario_id = ci.usuario_id
             ORDER BY ci.usuario_id ASC`
        );
    },

    async adicionar(usuarioId, motivo) {
        await run(
            `INSERT INTO contas_internas_analytics (usuario_id, motivo) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)`,
            [usuarioId, motivo]
        );
    },

    async remover(usuarioId) {
        const r = await run('DELETE FROM contas_internas_analytics WHERE usuario_id = ?', [usuarioId]);
        return r.affectedRows > 0;
    },
};

module.exports = ContasInternasModel;
