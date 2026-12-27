const SolicitacaoCancelamentoSaqueModel = require('../../models/endpoints/model_saque_registro_cancelamento');
const logger = require('../../logger');

const cancelarSaque = async (req, res) => {
    const { id } = req.params; 
    const { motivo } = req.body;

    // 1. Validação de presença do motivo
    // Semântica: Um cancelamento sem justificativa dificulta a auditoria e o suporte ao usuário.
    if (!motivo || typeof motivo !== 'string' || motivo.trim().length === 0) {
        return res.status(400).json({
            success: false,
            message: "O motivo do cancelamento é obrigatório."
        });
    }

    try {
        // 2. Chamada ao model atualizado com os dois parâmetros
        const result = await SolicitacaoCancelamentoSaqueModel.cancelarSolicitacao(id, motivo.trim(), req.session?.isStaff ? null : req.session.user.id);

        // 3. Verificação de efeito (State Machine Guard)
        // Se affectedRows === 0, significa que o ID não existe ou o status_saque != 'Processando'
        if (result.affectedRows === 0) {
            logger.warn(`Falha ao cancelar saque: ID ${id} não encontrado ou já processado.`);
            return res.status(409).json({ 
                success: false, 
                message: "A solicitação não pode ser cancelada. Verifique se o saque ainda está em análise ou se o ID está correto." 
            });
        }

        // 4. Log e Resposta de Sucesso
        logger.info(`Saque ID ${id} cancelado pelo sistema. Motivo: ${motivo}`);
        
        return res.status(200).json({ 
            success: true, 
            message: "Saque cancelado com sucesso." 
        });

    } catch (error) {
        logger.error(`[Controller] Erro ao cancelar saque ID ${id}:`, error);
        return res.status(500).json({ 
            success: false, 
            message: "Erro interno ao processar o cancelamento no servidor." 
        });
    }
};

module.exports = { cancelarSaque };
