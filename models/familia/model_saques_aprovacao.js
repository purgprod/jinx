// models/familia/model_saques_aprovacao.js
// Aprovação de saque por transação no Modo Família: quando
// familia_permissoes.exige_aprovacao_saque = 1, cada solicitação de saque do
// tutelado vira uma linha aqui, pendente até um guardião decidir.

const pool = require('../../database/database_purg');

class SaquesAprovacaoModel {

    static async criar({ tutelado_id, valor, chave_pix }) {
        const [result] = await pool.promise().execute(
            `INSERT INTO familia_saques_aprovacao (tutelado_id, valor, chave_pix) VALUES (?, ?, ?)`,
            [tutelado_id, valor, chave_pix]
        );
        return result.insertId;
    }

    static async buscarPorId(id) {
        const [rows] = await pool.promise().execute(
            `SELECT * FROM familia_saques_aprovacao WHERE id = ? LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    }

    // Solicitações pendentes de qualquer tutelado vinculado a este guardião
    static async listarPendentesPorGuardiao(guardiao_id) {
        const [rows] = await pool.promise().execute(
            `SELECT fsa.*, u.apelido AS tutelado_nome
             FROM familia_saques_aprovacao fsa
             JOIN familia_relacionamentos fr ON fr.tutelado_id = fsa.tutelado_id AND fr.status = 'ativo'
             JOIN users u ON u.usuario_id = fsa.tutelado_id
             WHERE fr.guardiao_id = ? AND fsa.status = 'pendente'
             ORDER BY fsa.criado_em ASC`,
            [guardiao_id]
        );
        return rows;
    }

    // Solicitações recentes do próprio tutelado (para ele acompanhar o status)
    static async listarRecentesPorTutelado(tutelado_id, limite = 10) {
        const [rows] = await pool.promise().execute(
            `SELECT * FROM familia_saques_aprovacao
             WHERE tutelado_id = ?
             ORDER BY criado_em DESC
             LIMIT ?`,
            [tutelado_id, limite]
        );
        return rows;
    }

    static async aprovar(id, guardiao_id) {
        const [result] = await pool.promise().execute(
            `UPDATE familia_saques_aprovacao
             SET status = 'aprovado', guardiao_aprovador_id = ?, decidido_em = NOW()
             WHERE id = ? AND status = 'pendente'`,
            [guardiao_id, id]
        );
        return result.affectedRows > 0;
    }

    static async rejeitar(id, guardiao_id, motivo) {
        const [result] = await pool.promise().execute(
            `UPDATE familia_saques_aprovacao
             SET status = 'rejeitado', guardiao_aprovador_id = ?, motivo_rejeicao = ?, decidido_em = NOW()
             WHERE id = ? AND status = 'pendente'`,
            [guardiao_id, motivo || null, id]
        );
        return result.affectedRows > 0;
    }

    // Chamado depois que o saque real foi executado com sucesso usando uma
    // aprovação já concedida — vincula o saque criado e "consome" a aprovação.
    static async marcarConsumidaPeloUltimoSaque(aprovacao_id, tutelado_id) {
        const [rows] = await pool.promise().execute(
            `SELECT id FROM saques WHERE usuario_id = ? ORDER BY id DESC LIMIT 1`,
            [tutelado_id]
        );
        const saqueId = rows[0]?.id;
        if (!saqueId) return;
        await pool.promise().execute(
            `UPDATE familia_saques_aprovacao SET saque_id = ? WHERE id = ?`,
            [saqueId, aprovacao_id]
        );
    }
}

module.exports = SaquesAprovacaoModel;
