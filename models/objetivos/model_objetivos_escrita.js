// models/objetivos/model_objetivos_escrita.js
// Queries de escrita para objetivos_descricao (cabeçalho dos objetivos).

const pool            = require('../../database/database_purg');
const logger          = require('../../logger');
const IndicacoesModel = require('../indicacoes/model_indicacoes');

async function execute(sql, params, conn) {
    if (conn) {
        const [result] = await conn.execute(sql, params);
        return result;
    }
    const [result] = await pool.promise().execute(sql, params);
    return result;
}

const ObjetivosEscrita = {
    /**
     * Insere um novo cabeçalho de objetivo.
     * Retorna o insertId; objetivo_id será igual ao id (atualizado logo após).
     */
    async criarObjetivo({ usuarioId, descricao, numeroTotal, valorTotal, pontosTotal, isPatrimonio }, conn) {
        const sql = `
            INSERT INTO objetivos_descricao
                (usuario_id, objetivo_descricao, objetivo_numero_total, objetivo_valor_total,
                 objetivo_pontos_total, is_patrimonio, objetivo_id)
            VALUES (?, ?, ?, ?, ?, ?, 0)
        `;
        const result = await execute(sql, [
            usuarioId, descricao, numeroTotal, valorTotal, pontosTotal, isPatrimonio ? 1 : 0
        ], conn);

        // objetivo_id espelha o id auto-increment
        const newId = result.insertId;
        await execute(
            'UPDATE objetivos_descricao SET objetivo_id = ? WHERE id = ?',
            [newId, newId],
            conn
        );
        return newId;
    },

    /**
     * Atualiza o saldo_alocado_total do objetivo.
     */
    async atualizarSaldoTotal(objetivoId, novoSaldoTotal, conn) {
        return execute(
            'UPDATE objetivos_descricao SET saldo_alocado_total = ? WHERE objetivo_id = ?',
            [novoSaldoTotal, objetivoId],
            conn
        );
    },

    /**
     * Marca o primeiro_aporte_feito = 1 (trava_inicial não será mais verificada).
     */
    async marcarPrimeiroAporte(objetivoId, conn) {
        return execute(
            'UPDATE objetivos_descricao SET primeiro_aporte_feito = 1 WHERE objetivo_id = ?',
            [objetivoId],
            conn
        );
    },

    /**
     * Marca o objetivo como concluído.
     */
    async concluirObjetivo(objetivoId, conn) {
        return execute(
            'UPDATE objetivos_descricao SET objetivo_completo = 1 WHERE objetivo_id = ?',
            [objetivoId],
            conn
        );
    },

    /**
     * Marca que a pessoa precisa decidir o que fazer após concluir o
     * objetivo (sacar ou criar um novo com o saldo como aporte).
     */
    async marcarDecisaoPosConclusaoPendente(objetivoId, conn) {
        return execute(
            'UPDATE objetivos_descricao SET decisao_pos_conclusao_pendente = 1 WHERE objetivo_id = ?',
            [objetivoId],
            conn
        );
    },

    /**
     * Zera a pendência de decisão pós-conclusão (ela escolheu sacar ou criar
     * um novo objetivo).
     */
    /**
     * Zera a pendência de decisão pós-conclusão (ela escolheu sacar ou criar
     * um novo objetivo). NÃO desativa o objetivo (status_ativo continua 1)
     * de propósito — ele precisa continuar aparecendo na lista "Meus
     * Objetivos" como histórico/conquista. Ver alocarSaldoEntreObjetivos()
     * em objetivos_service.js — ela já ignora objetivos com
     * objetivo_completo=1 ao dividir um depósito novo, então deixar esse
     * continuar "ativo" não desperdiça nenhuma fatia de depósito futuro.
     */
    async resolverDecisaoPosConclusao(objetivoId, conn) {
        return execute(
            'UPDATE objetivos_descricao SET decisao_pos_conclusao_pendente = 0 WHERE objetivo_id = ?',
            [objetivoId],
            conn
        );
    },

    /**
     * Cancela o objetivo (soft-delete).
     */
    async cancelarObjetivo(objetivoId, conn) {
        return execute(
            'UPDATE objetivos_descricao SET status_ativo = 0 WHERE objetivo_id = ?',
            [objetivoId],
            conn
        );
    },

    /**
     * Atualiza descricao, valor_total, numero_total e pontos_total de um objetivo (para edição/recalculo).
     */
    async editarObjetivo({ objetivoId, descricao, valorTotal, numeroTotal, pontosTotal }, conn) {
        return execute(
            `UPDATE objetivos_descricao
             SET objetivo_descricao = ?, objetivo_valor_total = ?,
                 objetivo_numero_total = ?, objetivo_pontos_total = ?,
                 objetivo_completo = 0
             WHERE objetivo_id = ?`,
            [descricao, valorTotal, numeroTotal, pontosTotal, objetivoId],
            conn
        );
    },

    /**
     * Registra um evento de recálculo no histórico.
     */
    async registrarRecalculo({ usuarioId, objetivoId, motivo, saldoNaData }, conn) {
        return execute(
            `INSERT INTO objetivos_recalculos_historico
                 (usuario_id, objetivo_id, motivo, saldo_na_data)
             VALUES (?, ?, ?, ?)`,
            [usuarioId, objetivoId, motivo, saldoNaData],
            conn
        );
    },

    /**
     * Adiciona pontos ao pontos_permanentes e recalcula carteiras.pontos.
     */
    async adicionarPontosPermanentes(usuarioId, delta, conn) {
        // Leitura dos valores atuais para calcular o novo total com segurança
        const [rows] = await (conn
            ? conn.execute('SELECT pontos_permanentes, pontos_volateis, pontos_indicacao FROM carteiras WHERE usuario_id = ? FOR UPDATE', [usuarioId])
            : pool.promise().execute('SELECT pontos_permanentes, pontos_volateis, pontos_indicacao FROM carteiras WHERE usuario_id = ?', [usuarioId]));

        if (!rows.length) {
            logger.warn(`[ObjetivosEscrita] Carteira não encontrada para usuário ${usuarioId}`);
            return;
        }

        const novoPermanentes = Number(rows[0].pontos_permanentes) + delta;
        const novoTotal = novoPermanentes + Number(rows[0].pontos_volateis) + Number(rows[0].pontos_indicacao);

        await execute(
            'UPDATE carteiras SET pontos_permanentes = ?, pontos = ? WHERE usuario_id = ?',
            [novoPermanentes, novoTotal, usuarioId],
            conn
        );

        // Crédito de 10% ao indicador — vai apenas para pontos_indicacao (não para pontos_permanentes)
        if (delta > 0) {
            const indicacao = await IndicacoesModel.buscarPorIndicado(usuarioId, conn);
            if (indicacao) {
                const bonus = Math.floor(delta * 0.10);
                if (bonus > 0) {
                    const [rowsInd] = await (conn
                        ? conn.execute('SELECT pontos_permanentes, pontos_volateis, pontos_indicacao FROM carteiras WHERE usuario_id = ? FOR UPDATE', [indicacao.indicador_id])
                        : pool.promise().execute('SELECT pontos_permanentes, pontos_volateis, pontos_indicacao FROM carteiras WHERE usuario_id = ?', [indicacao.indicador_id]));

                    if (rowsInd.length) {
                        const novoIndicInd = Number(rowsInd[0].pontos_indicacao) + bonus;
                        const novoTotInd   = Number(rowsInd[0].pontos_permanentes) + Number(rowsInd[0].pontos_volateis) + novoIndicInd;
                        await execute(
                            'UPDATE carteiras SET pontos_indicacao = ?, pontos = ? WHERE usuario_id = ?',
                            [novoIndicInd, novoTotInd, indicacao.indicador_id],
                            conn
                        );
                        logger.info(`[Indicacao] +${bonus} pts ao indicador ${indicacao.indicador_id} por meta do indicado ${usuarioId}`);
                    }
                }
            }
        }
    },

    /**
     * Atualiza pontos_volateis e recalcula carteiras.pontos.
     */
    async atualizarPontosVolateis(usuarioId, novoPontosVolateis, conn) {
        const [rows] = await (conn
            ? conn.execute('SELECT pontos_permanentes, pontos_indicacao FROM carteiras WHERE usuario_id = ?', [usuarioId])
            : pool.promise().execute('SELECT pontos_permanentes, pontos_indicacao FROM carteiras WHERE usuario_id = ?', [usuarioId]));

        if (!rows.length) return;

        const novoTotal = Number(rows[0].pontos_permanentes) + novoPontosVolateis + Number(rows[0].pontos_indicacao);

        return execute(
            'UPDATE carteiras SET pontos_volateis = ?, pontos = ? WHERE usuario_id = ?',
            [novoPontosVolateis, novoTotal, usuarioId],
            conn
        );
    },

    /**
     * Cria o objetivo Patrimônio automaticamente no cadastro do usuário.
     * Sem metas — o usuário deve configurá-las antes do primeiro depósito.
     */
    async criarPatrimonio(usuarioId, conn) {
        return ObjetivosEscrita.criarObjetivo({
            usuarioId,
            descricao: 'Patrimônio',
            numeroTotal: 0,
            valorTotal: 0,
            pontosTotal: 0,
            isPatrimonio: true,
        }, conn);
    },
};

module.exports = ObjetivosEscrita;
