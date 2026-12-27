// controllers/saques/controller_saque_executar.js
// Baixa manual de saque via painel Jinx.
//
// O Pix já foi enviado pelo admin por fora (ou via outro canal).
// Este controller apenas confirma a liquidação: muda o status de
// "Processando" para "Executado" sem acionar a Efí Bank.
//
// Importante: NÃO debita a carteira novamente — isso já foi feito
// pelo fluxo do usuário.

const logger = require('../../logger');
const BuscarSaqueParaEnvioModel   = require('../../models/saques/model_saque_buscar_para_envio');
const ExecutarSolicitacaoModel    = require('../../models/saques/model_saque_registro_executado');
const DadosCadastraisModel        = require('../../models/endpoints/model_dados_cadastrais');
const { enviarPushTemplate }      = require('../../services/push_service');
const { formatarValorReais }      = require('../../services/formatacao_service');
const { enviarAlertaSaque }       = require('../../services/saque_alerta_service');

const ExecutarSaqueController = {
    async execute(req, res) {
        const { id } = req.params; // usuario_id

        try {
            // 1. Verifica se existe saque "Processando" para o usuário
            const saque = await BuscarSaqueParaEnvioModel.getSaqueParaEnvio(id);

            if (!saque) {
                logger.warn('Nenhum saque "Processando" encontrado para baixa', { userId: id });
                return res.status(404).json({
                    error: 'Nenhum saque pendente encontrado para este usuário.'
                });
            }

            // 2. Marca o saque como "Executado" diretamente
            await ExecutarSolicitacaoModel.executarSolicitacao(id);

            logger.info('Saque baixado manualmente com sucesso', {
                userId:  id,
                saqueId: saque.id,
                valor:   saque.valor_saque
            });

            setImmediate(async () => {
                try {
                    await enviarPushTemplate('saque_confirmado', { valor: formatarValorReais(saque.valor_saque) }, { usuario_id: parseInt(id, 10) });
                } catch (err) {
                    logger.error('[Push] Falha ao enviar notificação de saque confirmado', { userId: id, erro: err.message });
                }
                const dadosCadastrais = await DadosCadastraisModel.getDadosCadastrais(id);
                const nomeUsuario = dadosCadastrais?.apelido || dadosCadastrais?.nome_completo || `usuário ${id}`;
                await enviarAlertaSaque(
                    `💸 *Saque solicitado*\n\n` +
                    `ID: ${id}\n` +
                    `Usuário: ${nomeUsuario}\n` +
                    `Pix: ${saque.chave_pix}\n` +
                    `Valor: R$ ${formatarValorReais(saque.valor_saque)}\n` +
                    `Saque ID: #${saque.id}\n` +
                    `Status: 🟢 Pago`
                );
            });

            return res.status(200).json({
                success: true,
                message: 'Saque baixado com sucesso.',
                data: {
                    usuario_id:    id,
                    saque_id:      saque.id,
                    valor_enviado: saque.valor_saque,
                    chave_pix:     saque.chave_pix,
                    status:        'Executado'
                }
            });

        } catch (err) {
            logger.error('Erro inesperado na baixa manual do saque', { userId: id, error: err.message });
            return res.status(500).json({ error: 'Erro interno ao baixar o saque.' });
        }
    }
};

module.exports = ExecutarSaqueController;
