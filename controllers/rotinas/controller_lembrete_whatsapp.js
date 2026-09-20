// controllers/rotinas/controller_lembrete_whatsapp.js
// POST /api/rotinas/lembrete-whatsapp — dispara pelo cron diário às 08:00
// (controllers/rotinas/cron.js). Avisa via push quem ainda NÃO mandou a
// primeira mensagem pro Nami no WhatsApp: 1 dia após o cadastro, e dali em
// diante todo dia 5 e 15 do mês, enquanto não contatar. A mensagem em si SÓ
// existe pro app abrir o WhatsApp com o texto pronto — é o usuário quem
// aperta enviar.

const LembreteWhatsappModel  = require('../../models/webhook/model_lembrete_whatsapp');
const { enviarPushTemplate } = require('../../services/push_service');
const logger                 = require('../../logger');

const LembreteWhatsappController = {
    async executar(_req, res) {
        try {
            const usuarios = await LembreteWhatsappModel.buscarUsuariosParaLembrar();

            if (usuarios.length === 0) {
                return res.json({ enviados: 0, ignorados: 0, mensagem: 'Nenhum usuário pra lembrar hoje.' });
            }

            let enviados  = 0;
            let ignorados = 0;

            for (const usuario of usuarios) {
                const jaEnviadoHoje = await LembreteWhatsappModel.jaFoiEnviadoHoje(usuario.usuario_id);
                if (jaEnviadoHoje) {
                    ignorados++;
                    continue;
                }
                await enviarPushTemplate('conheca_whatsapp', {}, { usuario_id: usuario.usuario_id });
                enviados++;
            }

            logger.info(`[LembreteWhatsapp] ${enviados} enviado(s), ${ignorados} já tinham recebido hoje.`);
            return res.json({ enviados, ignorados });
        } catch (error) {
            logger.error('[LembreteWhatsapp] Erro ao executar rotina:', error);
            return res.status(500).json({ error: 'Erro interno ao executar lembrete de WhatsApp.' });
        }
    },
};

module.exports = LembreteWhatsappController;
