const PixAutomaticoService = require('../../services/pix_automatico_service');
const MetaVencidaModel = require('../../models/webhook/model_meta_vencida');
const NotificacoesModel = require('../../models/webhook/model_notificacoes');
const { enviarPushTemplate } = require('../../services/push_service');
const logger = require('../../logger');

const NamiMetaVencidaController = {
    async executar(_req, res) {
        try {
            const rows = await MetaVencidaModel.buscarMetasVencidas();

            if (rows.length === 0) {
                return res.json({ enfileirados: 0, mensagem: 'Nenhuma meta vencida encontrada.' });
            }

            const porUsuario = new Map();
            for (const row of rows) {
                if (!porUsuario.has(row.usuario_id)) {
                    porUsuario.set(row.usuario_id, { usuario_id: row.usuario_id, metas: [] });
                }
                porUsuario.get(row.usuario_id).metas.push({
                    objetivo_nome: row.objetivo_nome,
                    meta_numero:   row.meta_numero,
                    valor_meta:    parseFloat(row.valor_meta),
                    valor_alocado: parseFloat(row.valor_alocado),
                    percentual:    parseFloat((row.valor_alocado / row.valor_meta * 100).toFixed(1)),
                    data_limite:   row.data_limite,
                    dias_atraso:   row.dias_atraso,
                });
            }

            // Sem checagem de "já notificado" — este endpoint é chamado pelo
            // cron só nos dias 10 e 25 de cada mês (ver cron.js), então cada
            // execução já É o ciclo de repetição desejado: quem continua com
            // meta vencida recebe de novo, todo dia 10 e 25, até resolver.
            // O histórico de avisos dentro do app (push_notificacoes) não
            // acumula popup repetido — cada notificar() novo já marca a
            // anterior do mesmo tipo como vista automaticamente.
            let enfileirados = 0;

            for (const usuario of porUsuario.values()) {
                await NotificacoesModel.criar(usuario.usuario_id, 'meta_vencida', { metas: usuario.metas });
                await enviarPushTemplate('meta_vencida', { quantidade: usuario.metas.length, dica: PixAutomaticoService.dicaPixAutomatico(usuario.metas) }, { usuario_id: usuario.usuario_id });
                enfileirados++;
            }

            logger.info(`[Nami] Metas vencidas: ${enfileirados} notificado(s).`);
            res.json({ enfileirados });

        } catch (error) {
            logger.error('[Nami] Erro ao verificar metas vencidas:', error);
            res.status(500).json({ error: 'Erro interno ao verificar metas vencidas.' });
        }
    },
};

module.exports = NamiMetaVencidaController;
