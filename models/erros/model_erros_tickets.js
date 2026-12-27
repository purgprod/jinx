// models/erros/model_erros_tickets.js
// Persistência do sistema de tickets de erro (ver services/erros_service.js
// pra lógica de agrupamento — este arquivo é só acesso a dados).

'use strict';

const pool = require('../../database/database_purg');

async function query(sql, params) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

// Replay atrelado a cada ocorrência = eventos de replay_eventos do MESMO
// usuário dentro dessa janela em volta do erro (o que ele fez antes + a
// requisição que falhou + uma eventual nova tentativa logo depois). Por
// janela e não por id porque o replay_recorder grava a requisição DEPOIS
// da resposta — no momento em que o ticket é registrado, a requisição que
// falhou ainda não está na tabela. Mesma janela usada pela limpeza de 7
// dias (controllers/rotinas/cron.js) pra não apagar replay de ticket
// aberto, e pelo scripts/replay_runner.js --ticket.
const REPLAY_JANELA_ANTES_MIN  = 30;
const REPLAY_JANELA_DEPOIS_MIN = 2;
// Depois de resolvido, o replay do ticket ainda fica guardado esse tempo
// (pra conferir se a correção funcionou) antes de voltar pra regra de 7 dias.
const REPLAY_RETENCAO_POS_RESOLUCAO_DIAS = 30;

const ErrosTicketsModel = {
    REPLAY_JANELA_ANTES_MIN,
    REPLAY_JANELA_DEPOIS_MIN,
    REPLAY_RETENCAO_POS_RESOLUCAO_DIAS,

    async buscarOcorrenciaPorId(ocorrenciaId) {
        const rows = await query(`SELECT * FROM erros_ocorrencias WHERE id = ?`, [ocorrenciaId]);
        return rows[0] || null;
    },

    /** Ocorrência mais recente do ticket que tenha usuário (sem usuário não há replay). */
    async buscarUltimaOcorrenciaComUsuario(ticketId) {
        const rows = await query(
            `SELECT * FROM erros_ocorrencias
             WHERE ticket_id = ? AND usuario_id IS NOT NULL
             ORDER BY criado_em DESC LIMIT 1`,
            [ticketId]
        );
        return rows[0] || null;
    },

    /**
     * Passo a passo do que o usuário fez em volta de uma ocorrência.
     * `ate` opcional corta a janela antes do fim (o n8n recebe o replay no
     * momento do erro, quando o "depois" ainda nem aconteceu).
     */
    async buscarReplayDaOcorrencia({ usuario_id, criado_em }, { completo = false } = {}) {
        if (!usuario_id) return [];
        const campos = completo
            ? 'id, criado_em, metodo, rota, status_code, body_request, body_response'
            : 'id, criado_em, metodo, rota, status_code, body_request';
        return query(
            `SELECT ${campos}
             FROM replay_eventos
             WHERE usuario_id = ?
               AND criado_em BETWEEN ? - INTERVAL ${REPLAY_JANELA_ANTES_MIN} MINUTE
                                 AND ? + INTERVAL ${REPLAY_JANELA_DEPOIS_MIN} MINUTE
             ORDER BY criado_em ASC, id ASC`,
            [usuario_id, criado_em, criado_em]
        );
    },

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
