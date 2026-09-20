// controllers/objetivos/controller_meta_vencida.js
// Feature "Meta Vencida — Decisão": quando uma meta vence sem pagamento há
// mais de 10 dias, o usuário precisa decidir entre diluir, pagar via PIX
// específico ou editar o objetivo. Este controller expõe:
//
//   GET  /api/v1/objetivos/:id/meta-vencida          -> consulta o estado atual
//   POST /api/v1/objetivos/:id/meta-vencida/diluir   -> aplica a diluição automática
//
//   POST /api/v1/objetivos/:id/meta-vencida/alongar  -> refaz as metas a partir de hoje
//
// Diluir  = inativa a(s) meta(s) vencida(s) e soma o valor às parcelas futuras
//           (data final e valor alvo não mudam).
// Alongar = refaz todas as metas em aberto a partir deste mês, mesma quantidade
//           de parcelas (a data final avança).

'use strict';

const logger                             = require('../../logger');
const { withTransaction }                = require('../../database/transaction');
const ObjetivosLeitura                   = require('../../models/objetivos/model_objetivos_leitura');
const { simularDiluicao, simularAlongamento, diluirMetasVencidas, alongarMetasVencidas } = require('../../services/objetivos_service');
const MetaVencidaUsuarioModel            = require('../../models/objetivos/model_meta_vencida_usuario');
const MetasLeitura                       = require('../../models/objetivos/model_metas_leitura');
const BuscarDepositoPendenteModel        = require('../../models/endpoints/model_deposito_buscar_deposito_pendente_usuario');
const BuscarDepositoPorTxidModel         = require('../../models/depositos/model_deposito_buscar_por_txid');

const MetaVencidaController = {
    async buscar(req, res) {
        const usuarioId = parseInt(req.params.id, 10);

        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const metaVencida = await MetaVencidaUsuarioModel.buscarMetaVencidaUsuario(usuarioId);
            if (!metaVencida) {
                return res.status(200).json({ meta_vencida: null });
            }

            // Mesmo critério de "pendente" usado em getBuscarDepositosPendentes:
            // tabela depositos, status_deposito = 'Processando'.
            const depositosPendentes = await BuscarDepositoPendenteModel.getDepositoPendente(usuarioId);
            const jaTemDepositoPendente = depositosPendentes.some(
                (d) => Number(d.valor_deposito) >= metaVencida.valor_pendente
            );

            const objetivoPrevia = await ObjetivosLeitura.buscarObjetivoPorId(usuarioId, metaVencida.objetivo_id);
            const metasPrevia    = await MetasLeitura.buscarMetasAtivas(metaVencida.objetivo_id, 'ASC');

            return res.status(200).json({
                meta_vencida: {
                    previa: {
                        diluir:  simularDiluicao(metasPrevia),
                        alongar: simularAlongamento(metasPrevia, objetivoPrevia),
                    },
                    objetivo_id:              metaVencida.objetivo_id,
                    meta_id:                  metaVencida.meta_id,
                    valor_pendente:           metaVencida.valor_pendente,
                    mes_referente:            metaVencida.mes_referente,
                    meses_vencidos:           metaVencida.meses_vencidos,
                    data_limite_objetivo:     metaVencida.data_limite_objetivo,
                    quantidade_vencidas:      metaVencida.quantidade_vencidas,
                    ja_tem_deposito_pendente: jaTemDepositoPendente,
                },
            });
        } catch (err) {
            logger.error('[MetaVencida] Erro ao buscar meta vencida do usuário', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar meta vencida.' });
        }
    },

    async diluir(req, res) {
        const usuarioId = parseInt(req.params.id, 10);

        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const metaVencida = await MetaVencidaUsuarioModel.buscarMetaVencidaUsuario(usuarioId);
            if (!metaVencida) {
                return res.status(404).json({ error: 'Nenhuma meta vencida encontrada.' });
            }

            const objetivo = await ObjetivosLeitura.buscarObjetivoPorId(usuarioId, metaVencida.objetivo_id);
            if (!objetivo) {
                return res.status(404).json({ error: 'Objetivo não encontrado.' });
            }
            if (!objetivo.status_ativo) {
                return res.status(409).json({ error: 'Objetivo inativo não pode ser editado.' });
            }

            const depositoRecente = await BuscarDepositoPorTxidModel.temDepositoRecenteExecutado(usuarioId);
            if (depositoRecente) {
                return res.status(409).json({
                    error: 'Aguarde 10 minutos após um depósito antes de editar seus objetivos.',
                });
            }

            await withTransaction(async (conn) => {
                await diluirMetasVencidas(conn, usuarioId, objetivo);
            });

            logger.info('[MetaVencida] Diluição aplicada', {
                usuarioId, objetivoId: objetivo.objetivo_id, quantidadeVencidas: metaVencida.quantidade_vencidas,
            });

            return res.status(200).json({
                success: true,
                message: 'Meta vencida diluída nas próximas parcelas.',
            });
        } catch (err) {
            if (err.validationError) {
                return res.status(400).json({ error: err.message });
            }
            logger.error('[MetaVencida] Erro ao diluir meta vencida', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao diluir meta vencida.' });
        }
    },

    async alongar(req, res) {
        const usuarioId = parseInt(req.params.id, 10);

        if (req.session.user.id !== usuarioId) {
            return res.status(403).json({ error: 'Acesso negado.' });
        }

        try {
            const metaVencida = await MetaVencidaUsuarioModel.buscarMetaVencidaUsuario(usuarioId);
            if (!metaVencida) {
                return res.status(404).json({ error: 'Nenhuma meta vencida encontrada.' });
            }

            const objetivo = await ObjetivosLeitura.buscarObjetivoPorId(usuarioId, metaVencida.objetivo_id);
            if (!objetivo) {
                return res.status(404).json({ error: 'Objetivo não encontrado.' });
            }
            if (!objetivo.status_ativo) {
                return res.status(409).json({ error: 'Objetivo inativo não pode ser editado.' });
            }

            const depositoRecente = await BuscarDepositoPorTxidModel.temDepositoRecenteExecutado(usuarioId);
            if (depositoRecente) {
                return res.status(409).json({
                    error: 'Aguarde 10 minutos após um depósito antes de editar seus objetivos.',
                });
            }

            await withTransaction(async (conn) => {
                await alongarMetasVencidas(conn, usuarioId, objetivo);
            });

            logger.info('[MetaVencida] Alongamento aplicado', {
                usuarioId, objetivoId: objetivo.objetivo_id, quantidadeVencidas: metaVencida.quantidade_vencidas,
            });

            return res.status(200).json({
                success: true,
                message: 'Metas refeitas a partir de hoje; prazo final estendido.',
            });
        } catch (err) {
            if (err.validationError) {
                return res.status(400).json({ error: err.message });
            }
            logger.error('[MetaVencida] Erro ao alongar meta vencida', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao alongar meta vencida.' });
        }
    },
};

module.exports = MetaVencidaController;
