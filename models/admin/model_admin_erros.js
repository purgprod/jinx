// models/admin/model_admin_erros.js
// Leitura pro painel de administração do sistema de tickets de erro (ver
// services/erros_service.js pra lógica de agrupamento/resolução).

'use strict';

const pool = require('../../database/database_purg');
const ErrosTicketsModel = require('../erros/model_erros_tickets');

async function query(sql, params) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

const AdminErrosModel = {
    /**
     * Lista tickets com contagem de ocorrências, usuários distintos afetados
     * e primeira/última ocorrência — tudo que a tabela do painel precisa
     * sem precisar de uma consulta por ticket.
     */
    async listarTickets({ status = 'aberto', limit = 50, offset = 0 }) {
        const filtroStatus = status === 'todos' ? '' : 'WHERE t.status = ?';
        const params = status === 'todos' ? [limit, offset] : [status, limit, offset];

        // "mensagem"/"rota" vêm da ocorrência mais recente do ticket — o
        // truque MAX(CONCAT(criado_em, separador, campo)) pega o campo da
        // linha com o maior criado_em dentro do GROUP BY, sem precisar de
        // subquery correlacionada por ticket. CHAR(31) (separador de unidade
        // ASCII) é o delimitador — praticamente impossível de aparecer numa
        // mensagem de erro de verdade, ao contrário de "|".
        const rows = await query(
            `SELECT
                t.id, t.status, t.primeira_ocorrencia_em,
                t.resolvido_em, t.solucao_texto,
                COUNT(o.id)                                                              AS total_ocorrencias,
                COUNT(DISTINCT o.usuario_id)                                              AS usuarios_afetados,
                MAX(o.criado_em)                                                          AS ultima_ocorrencia_em,
                SUBSTRING_INDEX(MAX(CONCAT(o.criado_em, CHAR(31), o.mensagem_erro)), CHAR(31), -1) AS mensagem,
                SUBSTRING_INDEX(MAX(CONCAT(o.criado_em, CHAR(31), o.rota)), CHAR(31), -1)          AS rota
             FROM erros_tickets t
             LEFT JOIN erros_ocorrencias o ON o.ticket_id = t.id
             ${filtroStatus}
             GROUP BY t.id
             ORDER BY ultima_ocorrencia_em DESC
             LIMIT ? OFFSET ?`,
            params
        );
        return rows;
    },

    async contarTickets(status = 'aberto') {
        const filtroStatus = status === 'todos' ? '' : 'WHERE status = ?';
        const params = status === 'todos' ? [] : [status];
        const rows = await query(`SELECT COUNT(*) AS total FROM erros_tickets ${filtroStatus}`, params);
        return Number(rows[0].total);
    },

    async buscarTicketComOcorrencias(ticketId) {
        const tickets = await query(`SELECT * FROM erros_tickets WHERE id = ?`, [ticketId]);
        if (!tickets.length) return null;

        const ocorrencias = await query(
            `SELECT id, usuario_id, rota, mensagem_erro, contexto, criado_em, notificado_resolucao
             FROM erros_ocorrencias
             WHERE ticket_id = ?
             ORDER BY criado_em DESC
             LIMIT 100`,
            [ticketId]
        );

        // Replay (passo a passo do que o usuário fez) só das 10 ocorrências
        // mais recentes — uma consulta por ocorrência, então limitado pra não
        // pesar em ticket com centenas de repetições do mesmo erro.
        for (const o of ocorrencias.slice(0, 10)) {
            o.replay = await ErrosTicketsModel.buscarReplayDaOcorrencia(o);
        }

        return { ticket: tickets[0], ocorrencias };
    },

    /** Quantidade de tickets ATUALMENTE abertos — KPI do dashboard. */
    async contarAbertos() {
        const rows = await query(`SELECT COUNT(*) AS total FROM erros_tickets WHERE status = 'aberto'`);
        return Number(rows[0].total);
    },

    /** Tickets NOVOS por dia (primeira_ocorrencia_em), últimos `dias` dias — gráfico do dashboard. */
    async abertosPorDia(dias) {
        const rows = await query(
            `SELECT DATE(primeira_ocorrencia_em) AS dia, COUNT(*) AS qtd
             FROM erros_tickets
             WHERE primeira_ocorrencia_em >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
             GROUP BY DATE(primeira_ocorrencia_em)
             ORDER BY dia ASC`,
            [dias]
        );
        return rows;
    },
};

module.exports = AdminErrosModel;
