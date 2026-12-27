// services/efi_pix_automatico.js
// Cliente fino da API Pix Automático da Efí (rec / locrec / cobr / webhooks).
// Só fala com a Efí — nenhuma regra de negócio aqui (ver pix_automatico_service.js).
//
// Todo erro da Efí vira um Error com .efi (corpo original) e .status; a
// mensagem NUNCA inclui CPF nem o payload de autorização.

'use strict';

const logger = require('../logger');
const { comTokenValido } = require('./efi_pix');

function extrairDetalhe(e) {
    if (!e) return 'erro desconhecido';
    // A Efí devolve a causa real em `violacoes` (propriedade + razão); sem isso o log só mostra o título genérico.
    const violacoes = Array.isArray(e.violacoes) && e.violacoes.length
        ? ' | violações: ' + e.violacoes.map((v) => `${v.propriedade || '?'}: ${v.razao || v.mensagem || JSON.stringify(v)}`).join('; ')
        : '';
    const base = e.detail || e.mensagem || e.error_description || e.message || (typeof e === 'string' ? e : JSON.stringify(e).slice(0, 300));
    return base + violacoes;
}

async function chamar(nome, fn) {
    const inicio = Date.now();
    try {
        // comTokenValido: se o token da Efí venceu, recria a conexão e tenta de novo
        // (antes isso falhava ~40x por dia na sincronização — "Expired access token").
        const r = await comTokenValido(fn);
        logger.info(`[EfiPixAuto] ${nome} ok (${Date.now() - inicio}ms)`);
        return r;
    } catch (e) {
        const err = new Error(`Efí ${nome}: ${extrairDetalhe(e)}`);
        err.efi = e;
        err.status = e && (e.status || e.code);
        logger.warn(`[EfiPixAuto] ${nome} falhou (${Date.now() - inicio}ms): ${err.message}`);
        throw err;
    }
}

// Agência/conta do recebedor: só enviados se configurados (a Efí completa
// nome/CNPJ sozinha). Ver EFI_RECEBEDOR_* no .env.
function recebedor() {
    const { EFI_RECEBEDOR_AGENCIA: agencia, EFI_RECEBEDOR_CONTA: conta, EFI_RECEBEDOR_TIPO_CONTA: tipo } = process.env;
    if (!agencia || !conta) return undefined;
    return { agencia, conta, tipoConta: tipo || 'CORRENTE' };
}

const EfiPixAutomatico = {
    criarLocalizacao() {
        return chamar('criarLocalizacao', (efi) => efi.pixCreateLocationRecurrenceAutomatic({}));
    },

    /**
     * Jornada 2: recorrência de valor variável (mínimo definido por nós; o
     * máximo o pagador define no banco dele), com 3 retentativas em 7 dias.
     */
    criarRecorrencia({ contrato, cpf, nome, objeto, dataInicial, valorMinimo, locId }) {
        return chamar('criarRecorrencia', (efi) => efi.pixCreateRecurrenceAutomatic({}, {
            vinculo: { contrato, devedor: { cpf, nome }, objeto },
            calendario: { dataInicial, periodicidade: 'MENSAL' },
            valor: { valorMinimoRecebedor: valorMinimo },
            politicaRetentativa: 'PERMITE_3R_7D',
            loc: locId,
        }));
    },

    detalharRecorrencia(idRec) {
        return chamar('detalharRecorrencia', (efi) => efi.pixDetailRecurrenceAutomatic({ idRec }));
    },

    cancelarRecorrencia(idRec) {
        return chamar('cancelarRecorrencia', (efi) => efi.pixUpdateRecurrenceAutomatic({ idRec }, { status: 'CANCELADA' }));
    },

    /** PUT com txid nosso: idempotente — repetir a chamada não duplica a cobrança. */
    criarCobranca({ txid, idRec, valor, dataVencimento, infoAdicional, devedor }) {
        // A Efí exige o bloco `devedor` (endereço + e-mail) na cobrança — sem ele a requisição é
        // recusada como "não respeita o schema" (causa do ERRO_CRIACAO de 05/10/2026).
        const body = {
            idRec,
            infoAdicional,
            calendario: { dataDeVencimento: dataVencimento },
            valor: { original: valor },
            devedor,
            ajusteDiaUtil: true,
        };
        const rec = recebedor();
        if (rec) body.recebedor = rec;
        return chamar('criarCobranca', (efi) => efi.pixCreateAutomaticChargeTxid({ txid }, body));
    },

    detalharCobranca(txid) {
        return chamar('detalharCobranca', (efi) => efi.pixDetailAutomaticCharge({ txid }));
    },

    cancelarCobranca(txid) {
        return chamar('cancelarCobranca', (efi) => efi.pixUpdateAutomaticCharge({ txid }, { status: 'CANCELADA' }));
    },

    /**
     * Pede à Efí uma nova tentativa de débito de uma cobrança cuja tentativa
     * anterior não liquidou (POST /v2/cobr/:txid/retentativa/:data). Só vale
     * pra cobrança criada com politicaRetentativa PERMITE_3R_7D: até 3 novas
     * tentativas, em até 7 dias corridos depois do vencimento. `data` =
     * 'YYYY-MM-DD' do dia em que o banco do pagador deve tentar debitar.
     */
    solicitarRetentativa(txid, data) {
        return chamar('solicitarRetentativa', (efi) => efi.pixRetryRequestAutomaticCharge({ txid, data }));
    },

    /**
     * Registra os dois webhooks (recorrência e cobrança). A Efí acrescenta
     * /rec e /cobr ao final da URL. Sem mTLS (nosso servidor não valida
     * certificado de cliente): a segurança é o segredo na URL + allowlist de
     * IP + conferência do estado direto na API da Efí (ver o webhook).
     */
    configurarWebhooks(baseUrl) {
        const EfiPay = require('sdk-node-apis-efi');
        const efiSemMtls = new EfiPay({
            client_id:     process.env.EFI_CLIENT_ID,
            client_secret: process.env.EFI_CLIENT_SECRET,
            sandbox:       process.env.EFI_SANDBOX === 'true',
            certificate:   process.env.EFI_CERT_PATH,
            validateMtls:  false,
        });
        return Promise.all([
            chamar('webhookRec', () => efiSemMtls.pixConfigWebhookRecurrenceAutomatic({}, { webhookUrl: baseUrl })),
            chamar('webhookCobr', () => efiSemMtls.pixConfigWebhookAutomaticCharge({}, { webhookUrl: baseUrl })),
        ]);
    },
};

module.exports = EfiPixAutomatico;
