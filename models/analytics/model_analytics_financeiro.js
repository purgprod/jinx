// models/analytics/model_analytics_financeiro.js
// Métricas de depósitos/saques pra tela Analytics > Financeiro — mesma conta que o
// estudo manual feito em 2026-09-26, só que viva (atualiza sozinha) e sempre
// excluindo as mesmas contas internas (ver model_contas_internas.js).

'use strict';

const pool = require('../../database/database_purg');
const { CLAUSULA_EXCLUSAO } = require('./model_contas_internas');

async function run(sql, params = []) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

function mediana(valores) {
    if (!valores.length) return 0;
    const s = [...valores].sort((a, b) => a - b);
    const meio = Math.floor(s.length / 2);
    return s.length % 2 ? s[meio] : (s[meio - 1] + s[meio]) / 2;
}

const AnalyticsFinanceiroModel = {
    /** Cartões de resumo do topo da tela. */
    async resumo() {
        const [[geral]] = await Promise.all([
            run(`
                SELECT
                    (SELECT COUNT(*) FROM users WHERE ${CLAUSULA_EXCLUSAO}) AS usuarios_reais,
                    (SELECT COUNT(*) FROM depositos WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}) AS n_depositos,
                    (SELECT COALESCE(SUM(valor_deposito), 0) FROM depositos WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}) AS total_depositado,
                    (SELECT COUNT(DISTINCT usuario_id) FROM depositos WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}) AS depositantes_unicos,
                    (SELECT COUNT(*) FROM saques WHERE status_saque = 'Executado' AND ${CLAUSULA_EXCLUSAO}) AS n_saques,
                    (SELECT COALESCE(SUM(valor_saque), 0) FROM saques WHERE status_saque = 'Executado' AND ${CLAUSULA_EXCLUSAO}) AS total_sacado
            `),
        ]);

        const [repeticao] = await run(`
            SELECT COUNT(*) AS n
            FROM (
                SELECT usuario_id FROM depositos
                WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}
                GROUP BY usuario_id HAVING COUNT(*) > 1
            ) t
        `);

        const usuariosReais = Number(geral.usuarios_reais);
        const depositantes = Number(geral.depositantes_unicos);
        const totalDep = Number(geral.total_depositado);
        const nDep = Number(geral.n_depositos);

        return {
            usuarios_reais: usuariosReais,
            depositantes_unicos: depositantes,
            conversao_pct: usuariosReais > 0 ? Number((depositantes / usuariosReais * 100).toFixed(1)) : 0,
            n_depositos: nDep,
            total_depositado: totalDep.toFixed(2),
            ticket_medio: nDep > 0 ? (totalDep / nDep).toFixed(2) : '0.00',
            depositantes_que_repetem: Number(repeticao.n),
            repeticao_pct: depositantes > 0 ? Number((Number(repeticao.n) / depositantes * 100).toFixed(1)) : 0,
            n_saques: Number(geral.n_saques),
            total_sacado: Number(geral.total_sacado).toFixed(2),
        };
    },

    /** Série mensal (depósitos, saques, acumulado) dos últimos `meses` meses. */
    async porMes(meses = 12) {
        const rows = await run(`
            SELECT DATE_FORMAT(data_criacao, '%Y-%m') AS mes,
                   COUNT(*) AS n_dep,
                   COALESCE(SUM(valor_deposito), 0) AS total
            FROM depositos
            WHERE status_deposito = 'Executado'
              AND ${CLAUSULA_EXCLUSAO}
              AND data_criacao >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL ? MONTH)
            GROUP BY mes ORDER BY mes ASC
        `, [meses - 1]);

        const saques = await run(`
            SELECT DATE_FORMAT(data_criacao, '%Y-%m') AS mes, COALESCE(SUM(valor_saque), 0) AS total
            FROM saques
            WHERE status_saque = 'Executado'
              AND ${CLAUSULA_EXCLUSAO}
              AND data_criacao >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL ? MONTH)
            GROUP BY mes
        `, [meses - 1]);
        const saquesPorMes = Object.fromEntries(saques.map((s) => [s.mes, Number(s.total)]));

        // Preenche todos os meses do intervalo, mesmo os sem nenhum depósito (mês
        // "morto" é informação, não ausência de linha).
        const porMes = new Map(rows.map((r) => [r.mes, r]));
        const hoje = new Date();
        const serie = [];
        for (let i = meses - 1; i >= 0; i--) {
            const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
            const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const r = porMes.get(mes);
            serie.push({
                mes,
                n_depositos: r ? Number(r.n_dep) : 0,
                total_depositado: r ? Number(r.total) : 0,
                total_sacado: saquesPorMes[mes] || 0,
            });
        }
        let acumulado = 0;
        return serie.map((s) => {
            acumulado += s.total_depositado;
            return { ...s, acumulado: Number(acumulado.toFixed(2)) };
        });
    },

    /** Novos depositantes por mês (1ª vez que cada cliente deposita) — o funil de aquisição em ação. */
    async novosDepositantesPorMes(meses = 12) {
        // Uma linha por USUÁRIO (não por depósito) — cada linha é "1 novo depositante",
        // não a contagem de todos os depósitos que ele fez depois. Bug real encontrado
        // testando contra produção (2026-09-26): a versão anterior somava COUNT(*) de
        // TODOS os depósitos do usuário no mês do PRIMEIRO depósito dele, inflando o
        // número (ex.: usuário com 6 depósitos ao longo do ano contava como "6 novos
        // depositantes" no mês do primeiro).
        const rows = await run(`
            SELECT DATE_FORMAT(MIN(data_criacao), '%Y-%m') AS mes
            FROM depositos
            WHERE status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO}
            GROUP BY usuario_id
        `);
        const agrupado = new Map();
        for (const r of rows) agrupado.set(r.mes, (agrupado.get(r.mes) || 0) + 1);

        const hoje = new Date();
        const serie = [];
        for (let i = meses - 1; i >= 0; i--) {
            const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
            const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            serie.push({ mes, novos_depositantes: agrupado.get(mes) || 0 });
        }
        return serie;
    },

    /**
     * Cenários de projeção — não é regressão estatística (a base é pequena demais
     * pra isso mentir com precisão), são 3 médias presas a períodos que já
     * aconteceram, pro leitor decidir qual é realista. Ver o estudo de 2026-09-26.
     */
    async cenarios() {
        const serie = await this.porMes(12);
        const hoje = new Date();
        const mesAtualStr = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
        const fechados = serie.filter((s) => s.mes !== mesAtualStr);

        const media = (lista) => lista.length
            ? lista.reduce((acc, s) => acc + s.total_depositado, 0) / lista.length
            : 0;

        const ultimos3 = fechados.slice(-3);
        const ultimos6 = fechados.slice(-6);
        // O 1º mês com QUALQUER depósito (não o 1º elemento da janela de 12 meses, que
        // costuma começar em meses vazios antes do lançamento) é sempre atípico — é
        // quando os primeiros clientes abrem conta e fazem o aporte inicial de uma vez,
        // não um ritmo que se repete todo mês. Não conta como candidato a "melhor mês".
        const primeiroMesComDeposito = fechados.find((s) => s.total_depositado > 0)?.mes ?? null;
        const candidatosMelhorMes = fechados.filter((s) => s.mes !== primeiroMesComDeposito);
        const melhorMes = candidatosMelhorMes.reduce((max, s) => (s.total_depositado > (max?.total_depositado ?? -1) ? s : max), null);

        const projetar = (mensal) => ({
            mensal: Number(mensal.toFixed(2)),
            proximos_3_meses: Number((mensal * 3).toFixed(2)),
            proximos_6_meses: Number((mensal * 6).toFixed(2)),
            proximos_12_meses: Number((mensal * 12).toFixed(2)),
        });

        return {
            aquisicao_parada:  { premissa: 'Média dos últimos 3 meses fechados', ...projetar(media(ultimos3)) },
            ritmo_recente:     { premissa: 'Média dos últimos 6 meses fechados', ...projetar(media(ultimos6)) },
            recupera_pico:     { premissa: melhorMes ? `Repete o melhor mês (${melhorMes.mes})` : 'Sem dados suficientes', ...projetar(melhorMes?.total_depositado ?? 0) },
        };
    },

    /** Dias entre cadastro e 1º depósito, por cliente — pra mediana de tempo-até-conversão. */
    async diasAteConversao() {
        const rows = await run(`
            SELECT DATEDIFF(MIN(d.data_criacao), u.created_at) AS dias
            FROM depositos d
            INNER JOIN users u ON u.usuario_id = d.usuario_id
            WHERE d.status_deposito = 'Executado' AND ${CLAUSULA_EXCLUSAO.replace('usuario_id', 'd.usuario_id')}
            GROUP BY d.usuario_id
        `);
        const dias = rows.map((r) => Math.max(0, Number(r.dias)));
        return { mediana_dias: mediana(dias), amostras: dias.length };
    },
};

module.exports = AnalyticsFinanceiroModel;
