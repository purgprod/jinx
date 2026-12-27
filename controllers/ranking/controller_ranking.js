// controllers/ranking/controller_ranking.js
// Retorna o ranking de usuários por pontos, lido diretamente da tabela
// ranking (mantida atualizada por trigger no banco de dados).

'use strict';

const { validationResult } = require('express-validator');
const logger       = require('../../logger');
const RankingModel = require('../../models/ranking/model_ranking');

// Normaliza um telefone recebido do app (que manda com "55" na frente,
// vindo dos contatos do celular) para o formato salvo no banco (sem código
// do país, só DDD+número — 10 ou 11 dígitos).
function removerCodigoPais(telefone) {
    const digits = String(telefone).replace(/\D/g, '');
    if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
        return digits.slice(2);
    }
    return digits;
}

const LIMIT_PADRAO = 20;
const LIMIT_MAXIMO = 100;

// Converte um valor de query string em inteiro dentro de [min, max],
// caindo no padrão se vier ausente/inválido — evita repassar lixo pro LIMIT/OFFSET do SQL.
function intQuery(valor, padrao, min, max) {
    const n = parseInt(valor, 10);
    if (!Number.isFinite(n)) return padrao;
    return Math.min(Math.max(n, min), max);
}

const RankingController = {
    /**
     * GET /api/v1/ranking?limit=20&offset=0
     * `limit`/`offset` são opcionais — sem eles, devolve o ranking inteiro
     * (compatibilidade com uso interno). A tela de Ranking do app sempre manda
     * os dois, carregando mais conforme o usuário rola a lista.
     */
    async getRanking(req, res) {
        try {
            const temPaginacao = req.query.limit !== undefined || req.query.offset !== undefined;
            if (!temPaginacao) {
                const ranking = await RankingModel.getRanking();
                return res.status(200).json(ranking);
            }

            const limit  = intQuery(req.query.limit, LIMIT_PADRAO, 1, LIMIT_MAXIMO);
            const offset = intQuery(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
            const ranking = await RankingModel.getRanking(limit, offset);
            return res.status(200).json(ranking);
        } catch (err) {
            logger.error('[Ranking] Erro ao buscar ranking de pontos', { erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar ranking.' });
        }
    },

    /**
     * GET /api/v1/ranking/resumo/:usuario_id
     * Ranking "resumido" da aba Global: top 3 + ~2 acima e ~2 abaixo do
     * usuário (mínimo 7 no total). Ver RankingModel.getRankingResumido pra
     * regra completa.
     */
    async getRankingResumo(req, res) {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ errors: errors.array() });
        }

        const usuarioId = parseInt(req.params.usuario_id, 10);

        try {
            const ranking = await RankingModel.getRankingResumido(usuarioId);
            return res.status(200).json(ranking);
        } catch (err) {
            logger.error('[Ranking] Erro ao buscar ranking resumido', { erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar ranking resumido.' });
        }
    },

    /**
     * POST /api/v1/ranking/contatos
     * Body: { telefones: string[] } — números lidos dos contatos do celular
     * do usuário (app nativo). Retorna o ranking de quem está nessa lista,
     * sempre incluindo o próprio usuário logado (ele raramente tem o próprio
     * número salvo nos contatos do celular, mas deve aparecer no ranking
     * de qualquer forma).
     */
    async getRankingContatos(req, res) {
        const { telefones } = req.body;
        if (!Array.isArray(telefones) || telefones.length === 0) {
            return res.status(400).json({ error: 'Campo "telefones" deve ser uma lista não vazia.' });
        }

        const usuarioId = req.session.user.id;
        const celulares = [...new Set(telefones.map(removerCodigoPais).filter(c => c.length === 10 || c.length === 11))];

        try {
            const ranking = await RankingModel.getRankingPorCelulares(celulares, usuarioId);
            return res.status(200).json(ranking);
        } catch (err) {
            logger.error('[Ranking] Erro ao buscar ranking de contatos', { erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar ranking de contatos.' });
        }
    },
};

module.exports = RankingController;
