// controllers/familia/controller_saques_aprovacao.js
// Aprovação de saque por transação: guardião lista/decide, tutelado acompanha.

const { validationResult }  = require('express-validator');
const SaquesAprovacaoModel  = require('../../models/familia/model_saques_aprovacao');
const RelacionamentosModel  = require('../../models/familia/model_relacionamentos');
const EventosModel          = require('../../models/eventos/model_eventos');
const logger                = require('../../logger');

// GET /api/v1/familia/saques-aprovacao-pendentes — guardião lista solicitações à espera de decisão
async function listarPendentes(req, res) {
    const guardiaoId = req.session.user.id;
    try {
        const solicitacoes = await SaquesAprovacaoModel.listarPendentesPorGuardiao(guardiaoId);
        return res.status(200).json({ success: true, solicitacoes });
    } catch (err) {
        logger.error(`Erro ao listar saques pendentes de aprovação (guardião ${guardiaoId}): ${err.message}`);
        return res.status(500).json({ success: false, message: 'Erro no servidor.' });
    }
}

// GET /api/v1/familia/minhas-solicitacoes-saque — tutelado acompanha o status das próprias solicitações
async function listarProprias(req, res) {
    const tuteladoId = req.session.user.id;
    try {
        const solicitacoes = await SaquesAprovacaoModel.listarRecentesPorTutelado(tuteladoId);
        return res.status(200).json({ success: true, solicitacoes });
    } catch (err) {
        logger.error(`Erro ao listar solicitações de saque do tutelado ${tuteladoId}: ${err.message}`);
        return res.status(500).json({ success: false, message: 'Erro no servidor.' });
    }
}

// POST /api/v1/familia/saques-aprovacao/:id/aprovar
async function aprovar(req, res) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
    }

    const guardiaoId    = req.session.user.id;
    const aprovacaoId   = parseInt(req.params.id, 10);

    try {
        const solicitacao = await SaquesAprovacaoModel.buscarPorId(aprovacaoId);
        if (!solicitacao || solicitacao.status !== 'pendente') {
            return res.status(404).json({ success: false, message: 'Solicitação não encontrada ou já decidida.' });
        }

        const vinculo = await RelacionamentosModel.buscarPorPar(guardiaoId, solicitacao.tutelado_id);
        if (!vinculo) {
            return res.status(403).json({ success: false, message: 'Você não possui vínculo ativo com este usuário.' });
        }

        const ok = await SaquesAprovacaoModel.aprovar(aprovacaoId, guardiaoId);
        if (!ok) {
            return res.status(409).json({ success: false, message: 'Esta solicitação já foi decidida por outro responsável.' });
        }

        logger.info(`Guardião ${guardiaoId} aprovou saque pendente ${aprovacaoId} (tutelado ${solicitacao.tutelado_id})`);

        try {
            await EventosModel.criar({
                tipo:       'informativo',
                titulo:     'Saque aprovado',
                mensagem:   `Seu responsável aprovou o saque de R$ ${Number(solicitacao.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}. Volte à tela de saque para concluir.`,
                usuario_id: solicitacao.tutelado_id,
            });
        } catch (err) {
            logger.error(`Erro ao notificar tutelado sobre aprovação de saque ${aprovacaoId}: ${err.message}`);
        }

        return res.status(200).json({ success: true, message: 'Saque aprovado.' });
    } catch (err) {
        logger.error(`Erro ao aprovar saque pendente ${aprovacaoId}: ${err.message}`);
        return res.status(500).json({ success: false, message: 'Erro no servidor.' });
    }
}

// POST /api/v1/familia/saques-aprovacao/:id/rejeitar
async function rejeitar(req, res) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
    }

    const guardiaoId  = req.session.user.id;
    const aprovacaoId = parseInt(req.params.id, 10);
    const motivo       = req.body.motivo || null;

    try {
        const solicitacao = await SaquesAprovacaoModel.buscarPorId(aprovacaoId);
        if (!solicitacao || solicitacao.status !== 'pendente') {
            return res.status(404).json({ success: false, message: 'Solicitação não encontrada ou já decidida.' });
        }

        const vinculo = await RelacionamentosModel.buscarPorPar(guardiaoId, solicitacao.tutelado_id);
        if (!vinculo) {
            return res.status(403).json({ success: false, message: 'Você não possui vínculo ativo com este usuário.' });
        }

        const ok = await SaquesAprovacaoModel.rejeitar(aprovacaoId, guardiaoId, motivo);
        if (!ok) {
            return res.status(409).json({ success: false, message: 'Esta solicitação já foi decidida por outro responsável.' });
        }

        logger.info(`Guardião ${guardiaoId} rejeitou saque pendente ${aprovacaoId} (tutelado ${solicitacao.tutelado_id})`);

        try {
            await EventosModel.criar({
                tipo:       'informativo',
                titulo:     'Saque não aprovado',
                mensagem:   motivo
                    ? `Seu responsável não aprovou o saque solicitado. Motivo: ${motivo}`
                    : 'Seu responsável não aprovou o saque solicitado.',
                usuario_id: solicitacao.tutelado_id,
            });
        } catch (err) {
            logger.error(`Erro ao notificar tutelado sobre rejeição de saque ${aprovacaoId}: ${err.message}`);
        }

        return res.status(200).json({ success: true, message: 'Saque rejeitado.' });
    } catch (err) {
        logger.error(`Erro ao rejeitar saque pendente ${aprovacaoId}: ${err.message}`);
        return res.status(500).json({ success: false, message: 'Erro no servidor.' });
    }
}

module.exports = { listarPendentes, listarProprias, aprovar, rejeitar };
