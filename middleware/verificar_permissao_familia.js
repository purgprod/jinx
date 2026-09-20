const PermissoesModel        = require('../models/familia/model_permissoes');
const SaquesAprovacaoModel   = require('../models/familia/model_saques_aprovacao');
const RelacionamentosModel   = require('../models/familia/model_relacionamentos');
const EventosModel           = require('../models/eventos/model_eventos');
const logger                 = require('../logger');

const MENSAGENS = {
    pode_sacar:          'Saque não autorizado pelo seu responsável.',
    pode_depositar:      'Depósito não autorizado pelo seu responsável.',
    pode_alterar_perfil: 'Alteração de perfil não autorizada pelo seu responsável.',
    pode_alterar_pix:    'Alteração de chaves Pix não autorizada pelo seu responsável.',
};

/**
 * Cria um middleware que bloqueia a operação caso o usuário seja tutelado
 * e a permissão correspondente não esteja habilitada.
 *
 * Uso: verificarPermissaoFamilia('pode_sacar')
 */
function verificarPermissaoFamilia(permissao) {
    return async (req, res, next) => {
        const userId = req.session.user.id;

        try {
            const permissoes = await PermissoesModel.buscarPorTutelado(userId);

            if (!permissoes) return next();

            if (!permissoes[permissao]) {
                logger.warn(`Tutelado ${userId} bloqueado por permissão '${permissao}'`);
                return res.status(403).json({ error: MENSAGENS[permissao] || 'Operação não autorizada pelo responsável.' });
            }

            next();
        } catch (err) {
            logger.error(`Erro ao verificar permissão familiar '${permissao}': ${err.message}`);
            return res.status(500).json({ error: 'Erro ao verificar permissões.' });
        }
    };
}

/**
 * Middleware específico para saque: verifica 'pode_sacar', valida que a
 * chave Pix escolhida está autorizada e, se o tutelado exigir aprovação por
 * transação, intercepta o pedido em vez de deixar o saque real acontecer:
 *
 * - Sem `aprovacao_id` no body: cria uma solicitação pendente em
 *   familia_saques_aprovacao, notifica os guardiões e responde 202 (não
 *   chega a executar o saque).
 * - Com `aprovacao_id` referenciando uma solicitação já aprovada (mesmo
 *   tutelado, mesmo valor, mesma chave, ainda não usada): deixa passar para
 *   o controller de saque de verdade e, se ele responder com sucesso, marca
 *   a aprovação como consumida vinculando o saque criado.
 */
function verificarPermissaoSaqueFamilia() {
    return async (req, res, next) => {
        const userId = req.session.user.id;

        try {
            const permissoes = await PermissoesModel.buscarPorTutelado(userId);

            if (!permissoes) return next();

            if (!permissoes.pode_sacar) {
                return res.status(403).json({ error: MENSAGENS.pode_sacar });
            }

            const chaveSolicitada = req.body.chave_pix;
            const chavesAutorizadas = permissoes.chaves_pix_autorizadas || [];

            if (!chavesAutorizadas.includes(chaveSolicitada)) {
                logger.warn(`Tutelado ${userId} tentou sacar para chave não autorizada: ${chaveSolicitada}`);
                return res.status(403).json({ error: 'A chave Pix selecionada não foi autorizada pelo seu responsável.' });
            }

            if (!permissoes.exige_aprovacao_saque) {
                return next();
            }

            const aprovacaoId = req.body.aprovacao_id ? parseInt(req.body.aprovacao_id, 10) : null;

            if (aprovacaoId) {
                const aprovacao = await SaquesAprovacaoModel.buscarPorId(aprovacaoId);
                const valorSolicitado = Number(req.body.amount);

                const valida = aprovacao
                    && aprovacao.tutelado_id === userId
                    && aprovacao.status === 'aprovado'
                    && aprovacao.saque_id === null
                    && aprovacao.chave_pix === chaveSolicitada
                    && Number(aprovacao.valor) === valorSolicitado;

                if (!valida) {
                    return res.status(403).json({ error: 'Solicitação de aprovação inválida, expirada ou já utilizada.' });
                }

                // Vincula o saque criado por este request assim que ele for concluído com sucesso,
                // sem alterar o corpo da resposta que o controller de saque já envia.
                const originalJson = res.json.bind(res);
                res.json = (body) => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque(aprovacaoId, userId).catch((err) => {
                            logger.error(`Erro ao vincular aprovação de saque ${aprovacaoId} ao saque executado: ${err.message}`);
                        });
                    }
                    return originalJson(body);
                };

                return next();
            }

            // Sem aprovação referenciada: registra a solicitação e não executa o saque agora.
            const novaAprovacaoId = await SaquesAprovacaoModel.criar({
                tutelado_id: userId,
                valor:       req.body.amount,
                chave_pix:   chaveSolicitada,
            });

            try {
                const guardioes = await RelacionamentosModel.listarGuardioesPorTutelado(userId);
                const valorFormatado = Number(req.body.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                for (const g of guardioes) {
                    await EventosModel.criar({
                        tipo:       'interativo',
                        titulo:     'Saque aguardando aprovação',
                        mensagem:   `${req.session.user.nome_completo || 'Um dependente'} solicitou um saque de R$ ${valorFormatado} e precisa da sua aprovação.`,
                        acao:       'aprovar_saque',
                        payload:    { aprovacao_id: novaAprovacaoId },
                        usuario_id: g.id,
                    });
                }
            } catch (err) {
                logger.error(`Erro ao notificar guardiões sobre solicitação de saque pendente (tutelado ${userId}): ${err.message}`);
            }

            return res.status(202).json({
                pendente_aprovacao: true,
                aprovacao_id:       novaAprovacaoId,
                message:            'Sua solicitação de saque foi enviada para aprovação do seu responsável.',
            });

        } catch (err) {
            logger.error(`Erro ao verificar permissão de saque familiar: ${err.message}`);
            return res.status(500).json({ error: 'Erro ao verificar permissões.' });
        }
    };
}

module.exports = { verificarPermissaoFamilia, verificarPermissaoSaqueFamilia };
