// models/erros/model_erros_tickets.js
// Persistência do sistema de tickets de erro (ver services/erros_service.js
// pra lógica de agrupamento — este arquivo é só acesso a dados).

'use strict';

const pool = require('../../database/database_purg');

async function query(sql, params) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

const ErrosTicketsModel = {
    async buscarTicketAbertoPorAssinatura(assinatura) {
        const rows = await query(
            `SELECT id FROM erros_tickets WHERE assinatura = ? AND status = 'aberto' LIMIT 1`,
            [assinatura]
        );
        return rows[0] || null;
    },

    async criarTicket(assinatura) {
        const result = await query(
            `INSERT INTO erros_tickets (assinatura) VALUES (?)`,
            [assinatura]
        );
        return result.insertId;
    },

    async registrarOcorrencia({ ticketId, usuarioId, rota, mensagemErro, contexto }) {
        return query(
            `INSERT INTO erros_ocorrencias (ticket_id, usuario_id, rota, mensagem_erro, contexto)
             VALUES (?, ?, ?, ?, ?)`,
            [ticketId, usuarioId ?? null, rota ?? null, mensagemErro ?? null, contexto ?? null]
        );
    },

    async resolverTicket(ticketId, solucaoTexto) {
        return query(
            `UPDATE erros_tickets SET status = 'resolvido', resolvido_em = NOW(), solucao_texto = ?
             WHERE id = ?`,
            [solucaoTexto, ticketId]
        );
    },

    async buscarTicketPorId(ticketId) {
        const rows = await query(`SELECT * FROM erros_tickets WHERE id = ?`, [ticketId]);
        return rows[0] || null;
    },

    /**
     * Tickets abertos de um usuário (pode ter mais de um, de assinaturas
     * diferentes) — usado pelo n8n pra responder no chat sobre um problema
     * em aberto. Traz a mensagem/rota da ocorrência mais recente daquele
     * usuário em cada ticket, pra dar contexto sem precisar de outra consulta.
     */
    async buscarTicketsAbertosPorUsuario(usuarioId) {
        return query(
            `SELECT t.id, t.assinatura, t.primeira_ocorrencia_em,
                    o.rota, o.mensagem_erro, o.criado_em AS ultima_ocorrencia_do_usuario_em
             FROM erros_tickets t
             INNER JOIN erros_ocorrencias o ON o.ticket_id = t.id
             WHERE t.status = 'aberto' AND o.usuario_id = ?
             ORDER BY o.criado_em DESC`,
            [usuarioId]
        );
    },

    /** usuario_id distintos de um ticket ainda não avisados da resolução. */
    async buscarUsuariosNaoNotificados(ticketId) {
        const rows = await query(
            `SELECT DISTINCT usuario_id FROM erros_ocorrencias
             WHERE ticket_id = ? AND notificado_resolucao = 0 AND usuario_id IS NOT NULL`,
            [ticketId]
        );
        return rows.map((r) => r.usuario_id);
    },

    async marcarNotificado(ticketId, usuarioId) {
        return query(
            `UPDATE erros_ocorrencias SET notificado_resolucao = 1
             WHERE ticket_id = ? AND usuario_id = ?`,
            [ticketId, usuarioId]
        );
    },
};

module.exports = ErrosTicketsModel;
