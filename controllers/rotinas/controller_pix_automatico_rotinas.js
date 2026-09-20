// controllers/rotinas/controller_pix_automatico_rotinas.js
// Rotinas do Pix Automático (agendadas em cron.js; ids 19 e 20 em `rotinas`).
// Respondem 'Rotinas executadas com sucesso' só se NÃO houve exceção — é isso
// que o cron usa para marcar SUCESSO/FALHA da rotina no painel.

'use strict';

const logger  = require('../../logger');
const Service = require('../../services/pix_automatico_service');

async function executar(nome, fn, res) {
    try {
        const resultado = await fn();
        return res.status(200).json({ message: 'Rotinas executadas com sucesso', resultado });
    } catch (err) {
        logger.error(`[PixAuto] Rotina ${nome} falhou`, { erro: err.message, stack: err.stack });
        return res.status(500).json({ message: `Falha na rotina ${nome}` });
    }
}

module.exports = {
    criarCobrancas: (_req, res) => executar('criar-cobrancas', () => Service.rotinaCriarCobrancas(), res),
    sincronizar:    (_req, res) => executar('sincronizar',    () => Service.rotinaSincronizar(), res),
};
