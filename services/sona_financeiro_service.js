// services/sona_financeiro_service.js
// Proxy para a API do Financeiro na Sona (controle de gastos do usuário).
// O Jinx nunca expõe a chave da Sona pro app: toda chamada passa por aqui.

const axios = require('axios');
const logger = require('../logger');

const BASE_URL = 'https://sona.purg.com.br/fin/api/pf';
const TIMEOUT_MS = 15000;

function getToken() {
    const token = process.env.SONA_FIN_TOKEN;
    if (!token) {
        throw new Error('SONA_FIN_TOKEN não está definido no .env');
    }
    return token;
}

async function chamarSona(metodo, caminho, { params, body } = {}) {
    try {
        const response = await axios({
            method: metodo,
            url: `${BASE_URL}${caminho}`,
            params,
            data: body,
            timeout: TIMEOUT_MS,
            headers: {
                Authorization: `Bearer ${getToken()}`,
                'Content-Type': 'application/json'
            }
        });
        return { status: response.status, data: response.data };
    } catch (error) {
        if (error.response) {
            logger.warn(`[SonaFinanceiro] ${metodo.toUpperCase()} ${caminho} -> ${error.response.status}: ${JSON.stringify(error.response.data)}`);
            const erroRepassado = new Error('Erro na API da Sona');
            erroRepassado.status = error.response.status;
            erroRepassado.body = error.response.data;
            throw erroRepassado;
        }
        logger.error(`[SonaFinanceiro] Falha ao chamar ${metodo.toUpperCase()} ${caminho}: ${error.message}`);
        const erroRepassado = new Error('Falha ao conectar com a Sona');
        erroRepassado.status = 500;
        erroRepassado.body = { erro: 'Falha ao conectar com a Sona.' };
        throw erroRepassado;
    }
}

module.exports = { chamarSona };
