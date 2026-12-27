// models/analytics/model_analytics_aquisicao.js
// Funil de aquisição (cadastro -> tour -> 1º depósito) pra tela Analytics > Aquisição.
//
// Cuidado que existe aqui e em nenhum outro lugar do painel: o tour guiado só existe
// desde 15/08/2026 — todo usuário criado antes disso foi marcado onboarding_etapa=
// 'concluido' numa migração em lote (pra não forçar quem já usava o app a fazer o
// tour do zero), com o MESMO onboarding_concluido_em pra todo mundo. Contar isso como
// "completou o tour" infla o funil pra 100% sem significar nada — qualquer timestamp
// de conclusão compartilhado por mais de 1 usuário é esse lote, não conclusão real.

'use strict';

const pool = require('../../database/database_purg');
const { CLAUSULA_EXCLUSAO } = require('./model_contas_internas');
const CLAUSULA_U = CLAUSULA_EXCLUSAO; // já usa "usuario_id", bate com o alias da tabela users

async function run(sql, params = []) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

async function buscarUsuariosComOnboarding() {
    return run(`
        SELECT usuario_id, created_at, apelido, onboarding_etapa, onboarding_concluido_em
        FROM users WHERE ${CLAUSULA_U}
    `);
}

/** Timestamp(s) de conclusão compartilhados por mais de 1 usuário = migração em lote, não tour real. */
function timestampsDeLote(usuarios) {
    const contagem = new Map();
    for (const u of usuarios) {
        if (!u.onboarding_concluido_em) continue;
        const t = new Date(u.onboarding_concluido_em).getTime();
        contagem.set(t, (contagem.get(t) || 0) + 1);
    }
    return new Set([...contagem.entries()].filter(([, n]) => n > 1).map(([t]) => t));
}

function completouTourDeVerdade(u, lote) {
    if (u.onboarding_etapa !== 'concluido' || !u.onboarding_concluido_em) return false;
    return !lote.has(new Date(u.onboarding_concluido_em).getTime());
}

const AnalyticsAquisicaoModel = {
    /** Funil geral (todo o histórico): quantos passam por cada etapa. */
    async funil() {
        const usuarios = await buscarUsuariosComOnboarding();
        const depositantes = new Set((await run(`
            SELECT DISTINCT usuario_id FROM depositos
            WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}
        `)).map((d) => d.usuario_id));

        const lote = timestampsDeLote(usuarios);
        const cadastrados = usuarios.length;
        const escolheramApelido = usuarios.filter((u) => u.apelido != null).length;
        const completaramTourReal = usuarios.filter((u) => completouTourDeVerdade(u, lote)).length;
        const depositaram = usuarios.filter((u) => depositantes.has(u.usuario_id)).length;
        const marcadosEmLote = usuarios.filter((u) => u.onboarding_concluido_em && lote.has(new Date(u.onboarding_concluido_em).getTime())).length;

        const pct = (n, base = cadastrados) => (base > 0 ? Number((n / base * 100).toFixed(1)) : 0);
        return {
            etapas: [
                { nome: 'Cadastro',        n: cadastrados,        pct: 100 },
                { nome: 'Escolheu apelido', n: escolheramApelido,  pct: pct(escolheramApelido) },
                { nome: 'Completou o tour', n: completaramTourReal, pct: pct(completaramTourReal) },
                { nome: '1º depósito',      n: depositaram,         pct: pct(depositaram) },
            ],
            nota_tour: marcadosEmLote > 0
                ? `O tour guiado só existe desde 15/08/2026 — ${marcadosEmLote} conta(s) de antes disso foram marcadas como "concluído" numa migração em lote e não entram nesta contagem; só conclusão genuína conta.`
                : null,
        };
    },

    /**
     * Coorte por mês de cadastro: de quem se cadastrou naquele mês, quantos
     * completaram o tour DE VERDADE e quantos JÁ depositaram (em qualquer
     * momento depois, não só naquele mês).
     */
    async coortesPorMes(meses = 12) {
        const todos = await buscarUsuariosComOnboarding();
        const lote = timestampsDeLote(todos);
        const hojeLimite = new Date();
        hojeLimite.setDate(1);
        hojeLimite.setMonth(hojeLimite.getMonth() - (meses - 1));
        const usuarios = todos.filter((u) => new Date(u.created_at) >= hojeLimite);

        const depositantes = await run(`
            SELECT DISTINCT usuario_id FROM depositos
            WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}
        `);
        const jaDepositou = new Set(depositantes.map((d) => d.usuario_id));

        const ym = (dt) => `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        const porMes = new Map();
        for (const u of usuarios) {
            const mes = ym(new Date(u.created_at));
            if (!porMes.has(mes)) porMes.set(mes, { cadastrados: 0, tour: 0, depositaram: 0 });
            const bucket = porMes.get(mes);
            bucket.cadastrados += 1;
            if (completouTourDeVerdade(u, lote)) bucket.tour += 1;
            if (jaDepositou.has(u.usuario_id)) bucket.depositaram += 1;
        }

        const hoje = new Date();
        const serie = [];
        for (let i = meses - 1; i >= 0; i--) {
            const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
            const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const b = porMes.get(mes) || { cadastrados: 0, tour: 0, depositaram: 0 };
            serie.push({
                mes,
                cadastrados: b.cadastrados,
                completaram_tour: b.tour,
                depositaram: b.depositaram,
                conversao_pct: b.cadastrados > 0 ? Number((b.depositaram / b.cadastrados * 100).toFixed(1)) : null,
            });
        }
        return serie;
    },

    /** Tempo entre cadastro e 1º depósito — mediana e distribuição simples. */
    async tempoAteConversao() {
        const rows = await run(`
            SELECT DATEDIFF(MIN(d.data_criacao), u.created_at) AS dias
            FROM depositos d
            INNER JOIN users u ON u.usuario_id = d.usuario_id
            WHERE d.status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO.replace('usuario_id', 'd.usuario_id')}
            GROUP BY d.usuario_id
        `);
        const dias = rows.map((r) => Math.max(0, Number(r.dias))).sort((a, b) => a - b);
        if (!dias.length) return { mediana_dias: 0, amostras: 0, mesmo_dia_pct: 0 };
        const meio = Math.floor(dias.length / 2);
        const mediana = dias.length % 2 ? dias[meio] : (dias[meio - 1] + dias[meio]) / 2;
        const mesmoDia = dias.filter((d) => d === 0).length;
        return {
            mediana_dias: mediana,
            amostras: dias.length,
            mesmo_dia_pct: Number((mesmoDia / dias.length * 100).toFixed(1)),
        };
    },
};

module.exports = AnalyticsAquisicaoModel;
