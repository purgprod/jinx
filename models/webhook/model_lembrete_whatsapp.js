// models/webhook/model_lembrete_whatsapp.js
// Suporte à rotina "conheça o WhatsApp" (controller_lembrete_whatsapp.js) —
// avisa quem AINDA NÃO mandou a primeira mensagem de verdade pro Nami no
// WhatsApp (o usuário manda a primeira mensagem, de propósito, nunca nós):
// 1 dia após o cadastro, e dali em diante todo dia 5 e 15 do mês, enquanto
// não contatar. É só um PUSH — não passa pela fila de mensagens de WhatsApp
// (não usa NotificacoesModel).

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const LembreteWhatsappModel = {
    // Uma única query cobre as duas condições (1 dia após cadastro OU hoje
    // é dia 5/15) — de propósito, pra nunca um mesmo usuário bater nas duas
    // condições no mesmo dia e receber 2 pushs (isso aconteceria se fossem
    // duas rotinas/queries separadas rodando no mesmo cron das 08:00).
    async buscarUsuariosParaLembrar() {
        const query = `
            SELECT usuario_id, apelido
            FROM users
            WHERE status_ativo = 1
              AND whatsapp_primeiro_contato_em IS NULL
              AND (
                    DATEDIFF(CURDATE(), DATE(created_at)) = 1
                 OR DAY(CURDATE()) IN (5, 15)
              )
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[LembreteWhatsapp] Erro ao buscar usuários pra lembrar:', error);
                    return reject(new Error('Erro ao buscar usuários pra lembrar.'));
                }
                resolve(results);
            });
        });
    },

    // Evita duplicar se o cron rodar 2x no mesmo dia (restart do processo,
    // disparo manual etc.) — o recorrente de verdade (1 dia após cadastro,
    // depois dia 5/15) já vem garantido pela query acima, isso aqui é só
    // uma trava de segurança pro MESMO dia.
    async jaFoiEnviadoHoje(usuario_id) {
        const query = `
            SELECT COUNT(*) AS total FROM push_notificacoes
            WHERE usuario_id = ? AND tipo = 'conheca_whatsapp' AND DATE(criado_em) = CURDATE()
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) return reject(error);
                resolve(Number(results[0].total) > 0);
            });
        });
    },
};

module.exports = LembreteWhatsappModel;
