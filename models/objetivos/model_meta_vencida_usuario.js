// models/objetivos/model_meta_vencida_usuario.js
// Leitura de "meta vencida" para o usuário logado (feature "Meta Vencida — Decisão").
//
// Reaproveita a MESMA condição de vencimento usada em
// models/webhook/model_meta_vencida.js (buscarMetasVencidas, usada pelo cron
// de push diário) — DATEDIFF(CURDATE(), data_limite) > 10, objetivo_completo = 0,
// status_ativo = 1 — mas filtrada para um único usuário e devolvendo os campos
// que a tela de decisão do app precisa.

'use strict';

const pool = require('../../database/database_purg');

async function query(sql, params) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

const MetaVencidaUsuarioModel = {
    /**
     * Retorna TODAS as metas vencidas do usuário (se houver alguma), já
     * somadas num único valor_pendente total — antes pegava só a mais antiga
     * (LIMIT 1), então um usuário com 2+ meses vencidos via a tela de
     * decisão mostrando só o valor do mês mais antigo, escondendo o resto.
     * Também devolve a lista de meses vencidos (meses_vencidos) pro texto
     * do app conseguir citar todos, não só um.
     *
     * @param {number} usuarioId
     * @returns {object|null}
     */
    async buscarMetaVencidaUsuario(usuarioId) {
        const sqlMetas = `
            SELECT
                o.objetivo_id,
                o.id                                    AS meta_id,
                (o.objetivo_investir - o.saldo_alocado)  AS valor_pendente,
                o.data_limite                            AS mes_referente
            FROM objetivos o
            INNER JOIN objetivos_descricao od
                ON od.objetivo_id = o.objetivo_id
                AND od.status_ativo = 1
            WHERE o.usuario_id = ?
              AND o.status_ativo = 1
              AND o.objetivo_completo = 0
              AND DATEDIFF(CURDATE(), o.data_limite) > 0
              AND (o.objetivo_investir - o.saldo_alocado) > 0.009
            ORDER BY o.data_limite ASC, o.objetivo_numero ASC
        `;
        // Todas as vencidas que ainda faltam pagar (entram no valor do "Pagar
        // agora", pra um PIX só resolver tudo). A tela só aparece se ao menos
        // uma passou da tolerância de 10 dias.
        const metas = await query(sqlMetas, [usuarioId]);
        const passouTolerancia = metas.some((m) => {
            const d = new Date(m.mes_referente);
            const hoje = new Date();
            const dias = Math.floor((Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
                - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
            return dias > 10;
        });
        if (metas.length === 0 || !passouTolerancia) return null;

        const objetivoId       = metas[0].objetivo_id;
        const valorPendenteSum = metas.reduce((soma, m) => soma + Number(m.valor_pendente), 0);
        const mesesVencidos    = metas.map((m) => m.mes_referente);

        const sqlPrazo = `
            SELECT MAX(data_limite) AS data_limite_objetivo
            FROM objetivos
            WHERE objetivo_id = ?
              AND status_ativo = 1
        `;
        const prazoRows = await query(sqlPrazo, [objetivoId]);

        return {
            objetivo_id:          objetivoId,
            meta_id:              metas[0].meta_id,
            valor_pendente:       valorPendenteSum,
            mes_referente:        metas[0].mes_referente,
            meses_vencidos:       mesesVencidos,
            quantidade_vencidas:  metas.length,
            data_limite_objetivo: prazoRows[0].data_limite_objetivo,
        };
    },
};

module.exports = MetaVencidaUsuarioModel;
