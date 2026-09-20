// controllers/pix_automatico/controller_webhook_pix_automatico.js
// Webhooks da Efí para o Pix Automático (/rec e /cobr).
//
// Camadas de segurança (a Efí não permite header customizado, e não usamos mTLS):
//   1. segredo longo no caminho da URL (comparação em tempo constante);
//   2. IP de origem da Efí (auditado sempre; bloqueia se PIX_AUTOMATICO_WEBHOOK_ENFORCE_IP=true);
//   3. o corpo NUNCA é fonte de verdade — o service reconsulta o estado na API da Efí.
// Responde 200 logo (a Efí reenvia até 9 vezes se não for 2xx) e processa em seguida.

'use strict';

const crypto  = require('crypto');
const logger  = require('../../logger');
const Service = require('../../services/pix_automatico_service');
const Model   = require('../../models/pix_automatico/model_pix_automatico');
const { registrarErro } = require('../../services/erros_service');

const IPS_EFI = (process.env.PIX_AUTOMATICO_WEBHOOK_IPS || '34.193.116.226').split(',').map((s) => s.trim()).filter(Boolean);

function segredoValido(recebido) {
    const esperado = process.env.PIX_AUTOMATICO_WEBHOOK_SECRET || '';
    if (esperado.length < 32 || !recebido) return false;
    const a = Buffer.from(String(recebido));
    const b = Buffer.from(esperado);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function ipDaRequisicao(req) {
    return (req.ip || '').replace(/^::ffff:/, '');
}

function criarHandler(tipo, processar) {
    return async function (req, res) {
        if (!segredoValido(req.params.segredo)) {
            logger.warn(`[PixAutoWebhook] Segredo inválido (${tipo}) de ${ipDaRequisicao(req)}`);
            return res.status(404).json({ error: 'Not found' });
        }

        const ip = ipDaRequisicao(req);
        const ipConhecido = IPS_EFI.includes(ip);
        if (!ipConhecido) {
            logger.warn(`[PixAutoWebhook] IP fora da allowlist da Efí (${tipo}): ${ip}`);
            await Model.registrarEvento({ origem: 'webhook', tipo: 'webhook_ip_desconhecido', nivel: 'warn', detalhe: { ip, tipo } });
            if (process.env.PIX_AUTOMATICO_WEBHOOK_ENFORCE_IP === 'true') return res.status(403).json({ error: 'Forbidden' });
        }

        res.status(200).json({ recebido: true });

        setImmediate(async () => {
            try {
                await Model.registrarEvento({ origem: 'webhook', tipo: 'webhook_recebido', detalhe: { tipo, ip, itens: (req.body?.recs || req.body?.cobsr || []).length } });
                if (!Service.ativo()) return;
                await processar(req.body);
            } catch (err) {
                logger.error(`[PixAutoWebhook] Erro ao processar ${tipo}`, { erro: err.message, stack: err.stack });
                await Model.registrarEvento({ origem: 'webhook', tipo: 'webhook_erro', nivel: 'error', detalhe: `${tipo}: ${err.message}` });
                try { await registrarErro({ mensagemErro: `[PixAuto] Webhook ${tipo}: ${err.message}`, rota: `pix_automatico:webhook_${tipo}`, contexto: { stack: err.stack } }); } catch (_) { /* segue */ }
            }
        });
    };
}

module.exports = {
    receberTeste: criarHandler('teste', async () => {}),
    receberRec:  criarHandler('rec',  (b) => Service.processarWebhookRec(b)),
    receberCobr: criarHandler('cobr', (b) => Service.processarWebhookCobr(b)),
};
