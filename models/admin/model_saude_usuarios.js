// models/admin/model_saude_usuarios.js
// Agregados usados pela tela de Saúde dos Usuários: esperado (metas) x realizado
// (saldo alocado nas metas / depósitos reais), agrupados por mês.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

function query(sql, params = []) {
    return new Promise((resolve, reject) => {
        connection.query(sql, params, (error, results) => {
            if (error) return reject(error);
            resolve(results);
        });
    });
}

const SaudeUsuariosModel = {
    /**
     * Esperado: soma de objetivo_investir (valor esperado da parcela) por mês
     * de vencimento (data_limite), considerando metas ativas, passadas e futuras.
     */
    async esperadoPorMes() {
        const sql = `
            SELECT DATE_FORMAT(data_limite, '%Y-%m') AS mes, SUM(objetivo_investir) AS valor
            FROM objetivos
            WHERE status_ativo = 1
            GROUP BY mes
            ORDER BY mes
        `;
        try {
            return await query(sql);
        } catch (error) {
            logger.error('[SaudeUsuarios] Erro ao buscar esperado por mês:', error);
            throw new Error('Erro ao buscar esperado por mês.');
        }
    },

    /**
     * Realizado (via metas): soma de saldo_alocado nas mesmas metas/mesmo
     * agrupamento por mês de vencimento.
     */
    async realizadoMetasPorMes() {
        const sql = `
            SELECT DATE_FORMAT(data_limite, '%Y-%m') AS mes, SUM(saldo_alocado) AS valor
            FROM objetivos
            WHERE status_ativo = 1
            GROUP BY mes
            ORDER BY mes
        `;
        try {
            return await query(sql);
        } catch (error) {
            logger.error('[SaudeUsuarios] Erro ao buscar realizado (metas) por mês:', error);
            throw new Error('Erro ao buscar realizado (metas) por mês.');
        }
    },

    /**
     * Realizado (via depósitos reais): soma de valor_deposito confirmado
     * (status_deposito = 'Executado'), agrupado pelo mês do depósito.
     * Mesma convenção de model_relatorio_gerencial.js / model_resumo_semanal.js.
     */
    async realizadoDepositosPorMes() {
        const sql = `
            SELECT DATE_FORMAT(data_criacao, '%Y-%m') AS mes, SUM(valor_deposito) AS valor
            FROM depositos
            WHERE status_deposito = 'Executado' AND usuario_id != 1
            GROUP BY mes
            ORDER BY mes
        `;
        try {
            return await query(sql);
        } catch (error) {
            logger.error('[SaudeUsuarios] Erro ao buscar realizado (depósitos) por mês:', error);
            throw new Error('Erro ao buscar realizado (depósitos) por mês.');
        }
    },
};

module.exports = SaudeUsuariosModel;
