// services/saque_alerta_service.js
// Avisa no Telegram (via n8n) sempre que um saque é solicitado.
//
// Mesmo padrão do services/infra_alerta_service.js: webhook fixo do n8n,
// nunca lança erro pro chamador (uma falha ao avisar não pode travar o
// fluxo de saque do usuário).

'use strict';

const axios = require('axios');
const logger = require('../logger');

const N8N_SAQUE_ALERTA_WEBHOOK = 'https://n8n-n8n.rqkx8g.easypanel.host/webhook/nami-saque-alerta';

async function enviarAlertaSaque(texto) {
    try {
        await axios.post(N8N_SAQUE_ALERTA_WEBHOOK, { text: texto }, { timeout: 5000 });
    } catch (err) {
        logger.warn('[SaqueAlerta] Falha ao notificar n8n:', err.message);
    }
}

module.exports = { enviarAlertaSaque };
