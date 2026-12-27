// services/replay_resumo.js
// Transforma os eventos crus de replay_eventos (rota/método/status) num
// passo a passo legível — "08:32 · Depósito via PIX → erro do servidor (500)
// [enviou: {"valor":50}]". Usado pela Nami: na análise de erro que vai pro
// time (services/erros_service.js) e no contexto do atendimento ao usuário
// (controllers/webhook/controller_dados_usuario.js), pra ela saber o que o
// usuário tentou fazer quando deu problema.
'use strict';

const { buscarImpacto } = require('../errors/businessCatalog');

function hhmm(data) {
    const d = new Date(data);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function descreverStatus(status) {
    if (status >= 500) return `erro do servidor (${status})`;
    if (status === 401 || status === 403) return `acesso negado (${status})`;
    if (status >= 400) return `recusado (${status})`;
    return 'ok';
}

/**
 * @param {object[]} eventos - linhas de replay_eventos (criado_em, metodo, rota, status_code, body_request)
 * @param {object} [opts]
 * @param {number} [opts.max=15] - só os N últimos passos (os mais próximos do erro)
 * @returns {string[]}
 */
function resumirReplay(eventos, { max = 15 } = {}) {
    return (eventos || []).slice(-max).map((e) => {
        const entrada = buscarImpacto(e.rota);
        // Fallback do catálogo é genérico demais — aí mostra a rota crua.
        const oQue = entrada.pattern === '/' ? `${e.metodo} ${e.rota}` : entrada.operacao;
        const body = e.body_request && e.body_request !== '{}' && e.metodo !== 'GET'
            ? ` [enviou: ${String(e.body_request).substring(0, 150)}]`
            : '';
        return `${hhmm(e.criado_em)} · ${oQue} → ${descreverStatus(e.status_code)}${body}`;
    });
}

module.exports = { resumirReplay };
