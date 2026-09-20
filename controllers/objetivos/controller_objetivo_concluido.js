'use strict';

const logger                          = require('../../logger');
const { withTransaction }             = require('../../database/transaction');
const ObjetivosLeitura                = require('../../models/objetivos/model_objetivos_leitura');
const ObjetivosEscrita                = require('../../models/objetivos/model_objetivos_escrita');
const { criarObjetivoComAporteTravado } = require('../../services/objetivos_service');

const ObjetivoConcluidoController = {
    /**
     * GET /api/v1/objetivos/:id/objetivo-concluido
     * Objetivo concluído aguardando decisão (se houver).
     */
    async buscar(req, res) {
        const usuarioId = parseInt(req.params.id, 10);
        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const pendente = await ObjetivosLeitura.buscarObjetivoConcluidoPendente(usuarioId);
            if (!pendente) {
                return res.status(200).json({ objetivo_concluido: null });
            }
            return res.status(200).json({
                objetivo_concluido: {
                    objetivo_id:      pendente.objetivo_id,
                    descricao:        pendente.objetivo_descricao,
                    valor_total:      Number(pendente.objetivo_valor_total),
                    saldo_disponivel: Number(pendente.saldo_alocado_total),
                },
            });
        } catch (err) {
            logger.error('[ObjetivoConcluido] Erro ao buscar', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar objetivo concluído.' });
        }
    },

    /**
     * POST /api/v1/objetivos/:id/objetivo-concluido/:objetivoId/sacar
     * Escolheu sacar — só resolve a pendência, o saque em si é o fluxo
     * normal de Withdraw (o app navega pra lá).
     */
    async sacar(req, res) {
        const usuarioId  = parseInt(req.params.id, 10);
        const objetivoId = parseInt(req.params.objetivoId, 10);
        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const pendente = await ObjetivosLeitura.buscarObjetivoConcluidoPendente(usuarioId);
            if (!pendente || pendente.objetivo_id !== objetivoId) {
                return res.status(404).json({ error: 'Nenhuma decisão pendente para esse objetivo.' });
            }
            await ObjetivosEscrita.resolverDecisaoPosConclusao(objetivoId);
            return res.status(200).json({ success: true });
        } catch (err) {
            logger.error('[ObjetivoConcluido] Erro ao resolver (sacar)', { usuarioId, objetivoId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao resolver decisão.' });
        }
    },

    /**
     * POST /api/v1/objetivos/:id/objetivo-concluido/:objetivoId/criar-novo
     * Escolheu criar novo objetivo — body { descricao, valor_alvo, prazo }.
     * O aporte inicial NUNCA vem do cliente: é lido direto do
     * saldo_alocado_total do objetivo concluído, no servidor.
     */
    async criarNovo(req, res) {
        const usuarioId  = parseInt(req.params.id, 10);
        const objetivoId = parseInt(req.params.objetivoId, 10);
        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        const { descricao, valor_alvo, prazo } = req.body;
        const valorAlvoNum = Number(valor_alvo);
        const prazoNum     = parseInt(prazo, 10);

        if (!descricao || typeof descricao !== 'string' || !descricao.trim()) {
            return res.status(400).json({ error: 'descricao é obrigatória.' });
        }
        if (!Number.isFinite(valorAlvoNum) || valorAlvoNum <= 0) {
            return res.status(400).json({ error: 'valor_alvo deve ser > 0.' });
        }
        if (!Number.isInteger(prazoNum) || prazoNum <= 0 || prazoNum > 600) {
            return res.status(400).json({ error: 'prazo deve ser entre 1 e 600 meses.' });
        }

        try {
            const pendente = await ObjetivosLeitura.buscarObjetivoConcluidoPendente(usuarioId);
            if (!pendente || pendente.objetivo_id !== objetivoId) {
                return res.status(404).json({ error: 'Nenhuma decisão pendente para esse objetivo.' });
            }

            const aporteInicialNum = Number(pendente.saldo_alocado_total);
            if (aporteInicialNum >= valorAlvoNum) {
                return res.status(400).json({
                    error: `valor_alvo deve ser maior que o saldo atual (R$ ${aporteInicialNum.toFixed(2)}).`,
                });
            }

            let novoObjetivoId;
            await withTransaction(async (conn) => {
                novoObjetivoId = await criarObjetivoComAporteTravado(conn, usuarioId, {
                    descricao: descricao.trim(),
                    valorAlvo: valorAlvoNum,
                    prazo: prazoNum,
                    aporteInicial: aporteInicialNum,
                    objetivoAnteriorId: objetivoId,
                });
            });

            logger.info('[ObjetivoConcluido] Novo objetivo criado com aporte travado', {
                usuarioId, objetivoAnteriorId: objetivoId, novoObjetivoId, aporteInicialNum,
            });
            return res.status(201).json({ success: true, objetivo_id: novoObjetivoId });
        } catch (err) {
            logger.error('[ObjetivoConcluido] Erro ao criar novo objetivo', { usuarioId, objetivoId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao criar novo objetivo.' });
        }
    },
};

module.exports = ObjetivoConcluidoController;
