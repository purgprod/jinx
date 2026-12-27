// models/saques/model_saque_aguardando_manual.js
// Saque recusado pela Efí (ex.: limite diário de Pix R$ 0,00) fica
// 'Processando' — aparece no portal — com o motivo gravado, pra o admin
// transferir por fora e dar baixa. O texto no motivo torna a marcação
// idempotente: a 2ª notificação da Efí não dispara outro alerta.
const connection = require('../../database/database_purg');

// Aparece no histórico do CLIENTE — nada do motivo interno da Efí aqui
// (ele vai só pro Telegram e pro log).
const PREFIXO = 'Em processamento: a transferência será concluída pela equipe Purg.';

const MarcarSaqueManualModel = {
    PREFIXO,

    marcarAguardandoManual(saqueId) {
        const query = `
            UPDATE saques
               SET motivo = ?
             WHERE id = ?
               AND status_saque = 'Processando'
               AND (motivo IS NULL OR motivo NOT LIKE ?)`;
        return new Promise((resolve, reject) => {
            connection.query(query, [PREFIXO, saqueId, `${PREFIXO}%`], (err, results) => {
                if (err) return reject(new Error('Erro ao marcar saque para transferência manual.'));
                resolve(results);
            });
        });
    },
};

module.exports = MarcarSaqueManualModel;
