// controllers/rotinas/controller_lembrete_saque_pendente.js
// POST /api/rotinas/lembrete-saque-pendente — dispara pelo cron de hora em
// hora (controllers/rotinas/cron.js). Lembra no Telegram todo saque que
// ainda está 'Processando' — fica pendente até o admin confirmar a baixa
// manual (controller_saque_executar.js) ou a Efí conseguir enviar o Pix.

const BuscarTodosSaquesPendentesModel = require('../../models/endpoints/model_saque_buscar_todos_pendentes');
const { enviarAlertaSaque }           = require('../../services/saque_alerta_service');
const { formatarValorReais }          = require('../../services/formatacao_service');
const logger                          = require('../../logger');

// Sempre com a chave Pix pedida pelo cliente — é com ela que o admin faz a
// transferência manual.
function montarMensagem(saque, horasPendente) {
    const nome = saque.nome_completo || saque.apelido || `usuário ${saque.usuario_id}`;
    return `⏳ *Saque ainda pendente*\n\n` +
        `ID: ${saque.usuario_id}\n` +
        `Usuário: ${nome}\n` +
        `Pix: ${saque.chave_pix || '⚠️ chave não registrada no saque'}\n` +
        `Valor: R$ ${formatarValorReais(saque.valor_saque)}\n` +
        `Saque ID: #${saque.id}\n` +
        `Pendente há ${horasPendente}h`;
}

const LembreteSaquePendenteController = {
    async executar(_req, res) {
        try {
            const pendentes = await BuscarTodosSaquesPendentesModel.getTodosPendentes();

            for (const saque of pendentes) {
                const horasPendente = Math.max(1, Math.round((Date.now() - new Date(saque.data_criacao).getTime()) / 3600000));
                await enviarAlertaSaque(montarMensagem(saque, horasPendente));
            }

            logger.info(`[LembreteSaquePendente] ${pendentes.length} saque(s) pendente(s) lembrado(s).`);
            return res.json({ enviados: pendentes.length });
        } catch (error) {
            logger.error('[LembreteSaquePendente] Erro ao executar rotina:', error);
            return res.status(500).json({ error: 'Erro interno ao executar lembrete de saque pendente.' });
        }
    },
};

module.exports = LembreteSaquePendenteController;
module.exports.montarMensagem = montarMensagem;
