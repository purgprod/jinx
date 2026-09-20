// controllers/admin/controller_saude_usuarios.js
const SaudeUsuariosModel = require('../../models/admin/model_saude_usuarios');
const logger = require('../../logger');

const SaudeUsuariosController = {
    async getParqueMensal(req, res) {
        try {
            const [esperado, realizadoMetas, realizadoDepositos] = await Promise.all([
                SaudeUsuariosModel.esperadoPorMes(),
                SaudeUsuariosModel.realizadoMetasPorMes(),
                SaudeUsuariosModel.realizadoDepositosPorMes(),
            ]);

            res.json({
                esperado: esperado.map(r => ({ mes: r.mes, valor: Number(r.valor) || 0 })),
                realizado_metas: realizadoMetas.map(r => ({ mes: r.mes, valor: Number(r.valor) || 0 })),
                realizado_depositos: realizadoDepositos.map(r => ({ mes: r.mes, valor: Number(r.valor) || 0 })),
            });
        } catch (error) {
            logger.error('[SaudeUsuarios] Erro ao montar parque mensal:', error);
            res.status(500).json({ error: 'Erro interno ao montar dados de saúde dos usuários.' });
        }
    },
};

module.exports = SaudeUsuariosController;
