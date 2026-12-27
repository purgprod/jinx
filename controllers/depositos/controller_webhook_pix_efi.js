// controllers/depositos/controller_webhook_pix_efi.js
// Recebe todas as notificações Pix do Efí Bank:
//
//   • pix[]        → Pix RECEBIDO (depósito — usuário pagou para Purg)
//   • pagamentos[] → Pix ENVIADO  (saque — Purg pagou para usuário)
//
// Fluxo depósito (pix[]):
//   1. Valida token do webhook
//   2. Localiza depósito pelo txid
//   3. Confirma na Efí (valor real pago) — o corpo do webhook não é confiável
//   4. Credita saldo + marca Executado
//   (sem checagem de CPF do pagador — a Efí não informa; ver processarPixRecebido)
//
// Fluxo saque (pagamentos[]):
//   1. Localiza saque pelo endToEndId
//   2. REALIZADO     → marca Executado
//   3. NAO_REALIZADO → saque CONTINUA 'Processando' (débito mantido) e a Nami
//      avisa no Telegram pra transferência manual + baixa no portal. A conta
//      Efí da Purg não tem limite diário de Pix liberado, então a recusa por
//      limite é o caso normal — o saque nunca pode sumir do portal.

const logger = require('../../logger');
const { validarWebhook, consultarCobrancaPix, consultarPixEnviado } = require('../../services/efi_pix');
const { withTransaction } = require('../../database/transaction');
const { registrarErro } = require('../../services/erros_service');
const MarcarSaqueManualModel = require('../../models/saques/model_saque_aguardando_manual');
const DadosCadastraisModel   = require('../../models/endpoints/model_dados_cadastrais');
const { enviarAlertaSaque }  = require('../../services/saque_alerta_service');

// O corpo do webhook NÃO é confiável (sem token nem mTLS — ver
// services/efi_pix.js consultarCobrancaPix). Tudo que mexe em saldo é
// confirmado na Efí antes; quando a confirmação falha, nada é creditado/
// revertido e abre ticket pra conciliação manual (vai pro Telegram via n8n).
async function alertarConciliacao(mensagem, usuarioId) {
    logger.error(`[WebhookPix] CONCILIAÇÃO MANUAL: ${mensagem}`);
    try {
        await registrarErro({
            mensagemErro: `[Conciliação PIX] ${mensagem}`,
            rota:         '/api/pix/webhook',
            usuarioId:    usuarioId ?? null,
            operacao:     'Webhook PIX (recebimento)',
            impacto:      'Movimentação NÃO aplicada automaticamente — conferir no painel da Efí e ajustar manualmente.',
        });
    } catch (err) {
        logger.error('[WebhookPix] Falha ao abrir ticket de conciliação:', err.message);
    }
}

// Lê o saldo travando a linha (SELECT ... FOR UPDATE) dentro da transação —
// antes o saldo era lido FORA da transação e gravado como valor absoluto,
// então duas movimentações simultâneas do mesmo usuário se sobrescreviam.
async function lerSaldoTravado(conn, usuarioId) {
    const [rows] = await conn.execute('SELECT saldo FROM carteiras WHERE usuario_id = ? FOR UPDATE', [usuarioId]);
    if (!rows.length) throw new Error(`Carteira não encontrada para usuario_id=${usuarioId}`);
    return decimalToBigInt(String(rows[0].saldo ?? '0'));
}

/**
 * Confirma na Efí que a cobrança `txid` foi paga. Retorna o Pix pago
 * (valor/endToEndId segundo a Efí) ou null se a Efí não confirma.
 */
async function confirmarPixRecebidoNaEfi(txid, endToEndIdWebhook) {
    const cob = await consultarCobrancaPix(txid);
    if (cob?.status !== 'CONCLUIDA') return null;
    const lista = Array.isArray(cob.pix) ? cob.pix : [];
    const item = (endToEndIdWebhook && lista.find((p) => p.endToEndId === endToEndIdWebhook)) || lista[0];
    if (!item) return null;
    return {
        valor:      String(item.valor),
        endToEndId: item.endToEndId,
    };
}

// --- Models depósito ---
const BuscarDepositoPorTxidModel       = require('../../models/depositos/model_deposito_buscar_por_txid');
const SolicitacaoExecutarDepositoModel = require('../../models/depositos/model_deposito_registro_executado');

// --- Models saque ---
const BuscarSaquePorE2eModel = require('../../models/saques/model_saque_buscar_por_e2e');
const ConfirmarSaqueModel    = require('../../models/saques/model_saque_confirmar');

// --- Models carteira ---
const AtualizarCarteiraModel = require('../../models/endpoints/model_atualizar_saldo_carteira');

// --- Engine de Objetivos ---
const { alocarSaldoEntreObjetivos } = require('../../services/objetivos_service');

// --- Liga ---
const { sincronizarLigaUsuario } = require('../../services/liga_service');

// --- Assinatura ---
const UpdateAssinaturaClienteModel = require('../../models/assinaturas/model_update_assinatura_cliente');

// --- Compra automática de pins pós-depósito ---
const BuscarUsuariosCarteirasModel = require('../../models/rotinas/model_poppy_buscar_usuarios_e_carteiras');
const { processarUsuario } = require('../../services/compra_pins_usuario_service');

// --- Nami ---
const NotificacoesModel = require('../../models/webhook/model_notificacoes');
const { enviarPushTemplate, enviarPushDepositoConfirmado } = require('../../services/push_service');
const { formatarValorReais } = require('../../services/formatacao_service');

// --- Lulu ---
const LuluTaxaInserirModel  = require('../../models/lulu/model_lulu_taxa_inserir');
const LuluConfigBuscarModel = require('../../models/lulu/model_lulu_config_buscar');

// ---------------------------------------------------------------------------
// Utilitários BigInt
// ---------------------------------------------------------------------------
const SCALE   = 8;
const TEN_POW = 10n ** BigInt(SCALE);

function decimalToBigInt(value) {
    if (value === null || value === undefined) return 0n;
    let s = typeof value === 'number' ? value.toString() : String(value);
    s = s.trim();
    if (s === '') return 0n;
    const [intPart, fracPart = ''] = s.split('.');
    return BigInt(intPart) * TEN_POW + BigInt(fracPart.slice(0, SCALE).padEnd(SCALE, '0'));
}

function bigIntToDecimalString(bi) {
    const abs      = bi < 0n ? -bi : bi;
    const intPart  = abs / TEN_POW;
    const fracNum  = abs % TEN_POW;
    const fracPart = fracNum.toString().padStart(SCALE, '0').replace(/0+$/, '');
    return (bi < 0n ? '-' : '') + (fracPart ? `${intPart}.${fracPart}` : `${intPart}`);
}


// ---------------------------------------------------------------------------
// Processa Pix RECEBIDO (depósito)
// ---------------------------------------------------------------------------
async function processarPixRecebido(pix) {
    // Valores do webhook só servem pra LOCALIZAR o depósito — o que é
    // creditado vem da confirmação na Efí (mais abaixo).
    const { txid, endToEndId: endToEndIdWebhook, valor: valorWebhook } = pix;

    if (!txid) {
        if (endToEndIdWebhook) {
            // Efí envia confirmação de PIX enviado (saque) dentro de pix[] sem txid.
            // O handler de pagamento enviado confere o status real na Efí.
            logger.info(`[WebhookPix] Pix sem txid — confirmação de saque via Efí. endToEndId=${endToEndIdWebhook}`);
            await processarPagamentoEnviado({
                endToEndId: endToEndIdWebhook,
                status:     pix.status || 'REALIZADO',
                valor:      valorWebhook,
                motivo:     pix.gnExtras?.erro?.motivo,
            });
        } else {
            logger.warn('[WebhookPix] Pix sem txid nem endToEndId — ignorado. Payload completo:', { pix });
        }
        return;
    }

    const deposito = await BuscarDepositoPorTxidModel.getDepositoPorTxid(txid);

    if (!deposito) {
        logger.warn(`[WebhookPix] Nenhum depósito encontrado para txid=${txid}.`);
        return;
    }

    if (deposito.status_deposito !== 'Processando') {
        logger.info(`[WebhookPix] Depósito txid=${txid} já processado (${deposito.status_deposito}). Ignorado.`);
        return;
    }

    // Confirmação na fonte (Efí) — sem isso um webhook forjado creditava
    // qualquer valor.
    let confirmado;
    try {
        confirmado = await confirmarPixRecebidoNaEfi(txid, endToEndIdWebhook);
    } catch (err) {
        await alertarConciliacao(`não foi possível confirmar na Efí o depósito txid=${txid} (usuário ${deposito.usuario_id}, R$ ${deposito.valor_deposito}): ${err.message}. NÃO creditado — conferir no painel da Efí e executar manualmente se foi pago (a rotina de expiração cancela em ~60 min).`, deposito.usuario_id);
        return;
    }
    if (!confirmado) {
        logger.warn(`[WebhookPix] Webhook diz que txid=${txid} foi pago, mas a Efí NÃO confirma (cobrança não concluída). Ignorado — possível webhook forjado. valorWebhook=${valorWebhook}`);
        return;
    }
    if (decimalToBigInt(confirmado.valor) !== decimalToBigInt(String(deposito.valor_deposito))) {
        await alertarConciliacao(`depósito txid=${txid} (usuário ${deposito.usuario_id}): Efí confirma pagamento de R$ ${confirmado.valor}, mas o depósito era de R$ ${deposito.valor_deposito}. NÃO creditado automaticamente.`, deposito.usuario_id);
        return;
    }
    const valor = confirmado.valor;

    // Sem checagem "pagador = titular da conta" (decisão de 19/10/2026): a Efí
    // não informa o CPF do pagador nesta conta — nem no webhook nem na API
    // (/v2/cob, /v2/pix/:e2e) — então a regra que existia aqui nunca chegou a
    // rodar e só dava falsa sensação de proteção. Qualquer pessoa pode pagar
    // o QR Code do depósito de um usuário; o txid amarra o pagamento ao
    // depósito certo. Se um dia a Efí liberar os dados do pagador (gnExtras),
    // dá pra reintroduzir a regra a partir do histórico do git.
    logger.info(`[WebhookPix] Depósito confirmado na Efí. txid=${txid}, userId=${deposito.usuario_id}, valor=${valor}`);

    // Credita saldo e marca depósito como Executado (atômico)
    const eventosMeta = [];
    await withTransaction(async (conn) => {
        const saldoAtual = await lerSaldoTravado(conn, deposito.usuario_id);
        const novoSaldo  = bigIntToDecimalString(saldoAtual + decimalToBigInt(String(valor)));
        await AtualizarCarteiraModel.updateCarteira(novoSaldo, deposito.usuario_id, conn);
        const resultado = await SolicitacaoExecutarDepositoModel.executarSolicitacao(deposito.id, conn);
        if (resultado.affectedRows === 0) {
            throw new Error(`Depósito txid=${txid} não estava em 'Processando' — possível reprocessamento duplicado`);
        }
        await alocarSaldoEntreObjetivos(conn, deposito.usuario_id, valor, eventosMeta);
        await UpdateAssinaturaClienteModel.promoverParaPro(deposito.usuario_id, conn);
    });

    logger.info(`[WebhookPix] Depósito executado. txid=${txid}, userId=${deposito.usuario_id}, valor=${valor}`);

    setImmediate(async () => {
        try {
            await enviarPushDepositoConfirmado(deposito.usuario_id, formatarValorReais(valor), eventosMeta);
        } catch (err) {
            logger.error('[Push] Falha ao enviar notificação de depósito', { userId: deposito.usuario_id, erro: err.message });
        }

        try {
            const luluConfig = await LuluConfigBuscarModel.getConfig();
            const valorTaxa  = (parseFloat(valor) * parseFloat(luluConfig.taxa_pix_percentual) / 100).toFixed(2);
            if (parseFloat(valorTaxa) > 0) {
                await LuluTaxaInserirModel.inserir({ usuarioId: deposito.usuario_id, depositoId: deposito.id, valorTaxa, tipo: 'pix' });
                logger.info(`[Lulu] Taxa PIX registrada. userId=${deposito.usuario_id}, valorTaxa=${valorTaxa}`);
            }
        } catch (errLulu) {
            logger.error(`[Lulu] Erro ao registrar taxa PIX. userId=${deposito.usuario_id}`, { erro: errLulu.message });
        }

        try {
            await sincronizarLigaUsuario(deposito.usuario_id);
            logger.info(`[WebhookPix] Liga/pontos sincronizados pós-depósito. userId=${deposito.usuario_id}`);
        } catch (errLiga) {
            logger.error(`[WebhookPix] Erro ao sincronizar liga pós-depósito. userId=${deposito.usuario_id}`, { erro: errLiga.message });
        }

        try {
            const usuario = await BuscarUsuariosCarteirasModel.getUsuarioCarteiraPorId(deposito.usuario_id);
            if (usuario) {
                logger.info(`[WebhookPix] Iniciando compra automática de pins. userId=${deposito.usuario_id}`);
                await processarUsuario(usuario);
                logger.info(`[WebhookPix] Compra automática de pins concluída. userId=${deposito.usuario_id}`);
            } else {
                logger.warn(`[WebhookPix] Usuário inativo ou não encontrado para compra automática. userId=${deposito.usuario_id}`);
            }
        } catch (errCompra) {
            logger.error(`[WebhookPix] Erro na compra automática de pins. userId=${deposito.usuario_id}`, { erro: errCompra.message });
        }
    });
}

// ---------------------------------------------------------------------------
// Processa Pix ENVIADO — confirmação ou falha (saque)
// ---------------------------------------------------------------------------
async function processarPagamentoEnviado(pagamento) {
    const { endToEndId, status, valor, motivo: motivoEfi } = pagamento;

    if (!endToEndId) {
        logger.warn('[WebhookPix] Pagamento enviado sem endToEndId — ignorado.');
        return;
    }

    const saque = await BuscarSaquePorE2eModel.getSaquePorE2e(endToEndId);

    if (!saque) {
        logger.warn(`[WebhookPix] Nenhum saque encontrado para endToEndId=${endToEndId}.`);
        return;
    }

    if (saque.status_saque !== 'Processando') {
        logger.info(`[WebhookPix] Saque e2e=${endToEndId} já processado (${saque.status_saque}). Ignorado.`);
        return;
    }

    // Status REAL vem da Efí — um "NAO_REALIZADO" forjado devolvia o valor
    // do saque pra carteira de quem já tinha recebido o Pix.
    let statusEfi;
    try {
        const enviado = await consultarPixEnviado(endToEndId);
        statusEfi = enviado?.status;
    } catch (err) {
        await alertarConciliacao(`não foi possível confirmar na Efí o status do saque e2e=${endToEndId} (usuário ${saque.usuario_id}, R$ ${saque.valor_saque}); webhook dizia ${status}: ${err.message}. Saque segue 'Processando' — conferir no painel da Efí.`, saque.usuario_id);
        return;
    }
    if (statusEfi !== status) {
        logger.warn(`[WebhookPix] Saque e2e=${endToEndId}: webhook diz ${status}, Efí diz ${statusEfi}. Seguindo o status da Efí.`);
    }
    if (statusEfi !== 'REALIZADO' && statusEfi !== 'NAO_REALIZADO') {
        logger.info(`[WebhookPix] Saque e2e=${endToEndId} ainda ${statusEfi || 'sem status'} na Efí — aguardando próxima notificação.`);
        return;
    }

    // REALIZADO → confirma
    if (statusEfi === 'REALIZADO') {
        await ConfirmarSaqueModel.confirmarPorE2e(endToEndId);
        logger.info(`[WebhookPix] Saque confirmado. endToEndId=${endToEndId}, userId=${saque.usuario_id}, valor=${valor}`);
        setImmediate(async () => {
            try {
                await enviarPushTemplate('saque_confirmado', { valor: formatarValorReais(saque.valor_saque) }, { usuario_id: saque.usuario_id });
            } catch (err) {
                logger.error('[Push] Falha ao enviar notificação de saque confirmado', { userId: saque.usuario_id, erro: err.message });
            }
        });
        return;
    }

    // NAO_REALIZADO → fica pendente pra transferência MANUAL (não reverte).
    // O valor já saiu da carteira do cliente; o admin paga por fora e dá
    // baixa no portal (POST /api/saques/executar/:id). Marcar o motivo é
    // atômico e só acontece uma vez: notificação repetida não reenvia alerta.
    const motivoEfiTexto = motivoEfi || 'Pix não realizado pelo Efí Bank.';
    const resultado = await MarcarSaqueManualModel.marcarAguardandoManual(saque.id);
    if (!resultado || resultado.affectedRows === 0) {
        logger.info(`[WebhookPix] Saque #${saque.id} já estava aguardando transferência manual. Ignorado.`);
        return;
    }
    logger.warn(`[WebhookPix] Efí recusou o saque #${saque.id} (userId=${saque.usuario_id}) — aguardando transferência manual. Motivo: ${motivoEfiTexto}`);

    let nomeUsuario = `usuário ${saque.usuario_id}`;
    try {
        const dados = await DadosCadastraisModel.getDadosCadastrais(saque.usuario_id);
        nomeUsuario = dados?.nome_completo || dados?.apelido || nomeUsuario;
    } catch (_) { /* alerta sai mesmo sem o nome */ }

    await enviarAlertaSaque(
        `⚠️ *Saque precisa de transferência manual*\n\n` +
        `A Efí não enviou o Pix automático.\n` +
        `Motivo: ${motivoEfiTexto}\n\n` +
        `ID: ${saque.usuario_id}\n` +
        `Usuário: ${nomeUsuario}\n` +
        `Pix: ${saque.chave_pix}\n` +
        `Valor: R$ ${formatarValorReais(saque.valor_saque)}\n` +
        `Saque ID: #${saque.id}\n` +
        `Status: 🟠 Aguardando transferência manual\n\n` +
        `Depois de transferir, dê baixa no portal (Saques).`
    );
}

// ---------------------------------------------------------------------------
// Handler HTTP do webhook
// ---------------------------------------------------------------------------
const WebhookPixEfiController = {
    async receberWebhook(req, res) {
        // ACK imediato — Efí não reenvia se receber 200 rapidamente
        res.status(200).json({ recebido: true });

        // Valida token de segurança
        const token = req.headers['x-efi-webhook-token'] || '';
        if (!validarWebhook(token)) {
            logger.warn('[WebhookPix] Token inválido. Requisição ignorada.');
            return;
        }

        // Pix recebidos (depósitos)
        const pixList = req.body?.pix;
        if (Array.isArray(pixList)) {
            for (const pix of pixList) {
                try {
                    await processarPixRecebido(pix);
                } catch (err) {
                    logger.error('[WebhookPix] Erro ao processar Pix recebido:', { txid: pix.txid, erro: err.message });
                }
            }
        }

        // Pagamentos enviados (saques)
        const pagamentosList = req.body?.pagamentos;
        if (Array.isArray(pagamentosList)) {
            for (const pagamento of pagamentosList) {
                try {
                    await processarPagamentoEnviado(pagamento);
                } catch (err) {
                    logger.error('[WebhookPix] Erro ao processar pagamento enviado:', { endToEndId: pagamento.endToEndId, erro: err.message });
                }
            }
        }
    }
};

module.exports = WebhookPixEfiController;
