// services/infra_alerta_service.js
// Avisa no Telegram (via n8n) eventos de infraestrutura do próprio Jinx —
// hoje só "voltei ao ar" + resultado do catch-up das rotinas da madrugada
// (ver controllers/rotinas/startup_catchup.js). O "caiu" já é cobrado pelo
// workflow n8n "Nami - Health Check Servicos" (poll a cada 5 min no
// backend) — não duplicar essa responsabilidade aqui.
//
// Mesmo padrão do services/erros_service.js: webhook fixo do n8n, nunca
// lança erro pro chamador (uma falha ao avisar não pode quebrar o startup
// do servidor).

'use strict';

const axios = require('axios');
const logger = require('../logger');

const N8N_INFRA_ALERTA_WEBHOOK = 'https://n8n-n8n.rqkx8g.easypanel.host/webhook/nami-infra-alerta';

async function enviarAlertaInfra(texto) {
    try {
        await axios.post(N8N_INFRA_ALERTA_WEBHOOK, { text: texto }, { timeout: 5000 });
    } catch (err) {
        logger.warn('[InfraAlerta] Falha ao notificar n8n:', err.message);
    }
}

module.exports = { enviarAlertaInfra };
