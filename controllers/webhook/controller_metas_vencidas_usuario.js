'use strict';

const logger                  = require('../../logger');
const MetasVencidasUsuario    = require('../../models/webhook/model_metas_vencidas_usuario');

const MetasVencidasUsuarioController = {
    async get(req, res) {
        const usuarioId = parseInt(req.params.usuario_id, 10);
        if (!usuarioId || usuarioId <= 0) {
            return res.status(400).json({ error: 'usuario_id inválido.' });
        }

        try {
            const rows = await MetasVencidasUsuario.buscarPorUsuario(usuarioId);

            if (rows.length > 0) {
                return res.json({
                    usuario_id: usuarioId,
                    total:      rows.length,
                    metas:      rows.map(m => ({
                        objetivo_nome: m.objetivo_nome,
                        meta_numero:   m.meta_numero,
                        valor_meta:    parseFloat(m.valor_meta),
                        valor_alocado: parseFloat(m.valor_alocado),
                        percentual:    parseFloat((m.valor_alocado / m.valor_meta * 100).toFixed(1)),
                        data_limite:   m.data_limite,
                        dias_atraso:   m.dias_atraso,
                    })),
                });
            }

            // Query retornou vazio — pode ter ocorrido de a meta ser concluída após
            // a notificação ser criada. Recorre ao payload da notificação pendente.
            const payloadMetas = await MetasVencidasUsuario.buscarPayloadNotificacaoPendente(usuarioId);
            return res.json({
                usuario_id: usuarioId,
                total:      payloadMetas ? payloadMetas.length : 0,
                metas:      payloadMetas ?? [],
            });

        } catch (err) {
            logger.error('[Webhook] Erro ao buscar metas vencidas', { usuarioId, erro: err.message });
            return res.status(500).json({ error: 'Erro interno ao buscar metas vencidas.' });
        }
    },
};

module.exports = MetasVencidasUsuarioController;
