// models/onboarding/model_onboarding.js
// Progresso do tour guiado de boas-vindas — cada usuário passa pelas etapas
// em ordem fixa (ver ETAPAS), armazenada em users.onboarding_etapa. Usuários
// que já existiam antes desse recurso foram marcados como 'concluido' numa
// migração única (criar_onboarding_novo_usuario.sql), pra nunca verem o tour
// do zero.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const ETAPAS = [
    'boas_vindas',
    'avatar',
    'graficos',
    'configuracoes',
    'notificacoes',
    'chat',
    'modo_familia',
    'indicacao',
    'ranking',
    'insignias',
    'objetivos_conceito',
    'criar_meta',
    'deposito',
];
const ETAPA_CONCLUIDO = 'concluido';

function query(sql, params) {
    return new Promise((resolve, reject) => {
        connection.query(sql, params, (error, results) => {
            if (error) return reject(error);
            resolve(results);
        });
    });
}

const OnboardingModel = {
    ETAPAS,
    ETAPA_CONCLUIDO,

    async buscar(usuario_id) {
        const results = await query(
            'SELECT onboarding_etapa, onboarding_pulado FROM users WHERE usuario_id = ?',
            [usuario_id]
        );
        const row = results[0];
        if (!row) throw new Error('Usuário não encontrado.');
        return { etapa: row.onboarding_etapa, pulado: !!row.onboarding_pulado };
    },

    // Avança da etapa que o front diz ter concluído pra próxima da lista fixa
    // — só avança se `etapaAtual` bater com o que está salvo no banco, pra
    // evitar duplo avanço em caso de corrida (ex.: duplo toque/retry de rede).
    async avancar(usuario_id, etapaAtual) {
        const idx = ETAPAS.indexOf(etapaAtual);
        if (idx === -1) throw new Error('Etapa inválida.');
        const proxima = idx === ETAPAS.length - 1 ? ETAPA_CONCLUIDO : ETAPAS[idx + 1];
        const sql = proxima === ETAPA_CONCLUIDO
            ? 'UPDATE users SET onboarding_etapa = ?, onboarding_concluido_em = NOW() WHERE usuario_id = ? AND onboarding_etapa = ?'
            : 'UPDATE users SET onboarding_etapa = ? WHERE usuario_id = ? AND onboarding_etapa = ?';
        const results = await query(sql, [proxima, usuario_id, etapaAtual]);
        if (results.affectedRows === 0) {
            logger.warn(`[Onboarding] avancar chamado fora de ordem. usuario_id=${usuario_id}, etapaAtual=${etapaAtual}`);
        }
        return proxima;
    },

    async pular(usuario_id) {
        await query(
            'UPDATE users SET onboarding_etapa = ?, onboarding_pulado = 1, onboarding_concluido_em = NOW() WHERE usuario_id = ?',
            [ETAPA_CONCLUIDO, usuario_id]
        );
    },

    async reiniciar(usuario_id) {
        await query(
            'UPDATE users SET onboarding_etapa = ?, onboarding_pulado = 0, onboarding_concluido_em = NULL WHERE usuario_id = ?',
            [ETAPAS[0], usuario_id]
        );
        return ETAPAS[0];
    },
};

module.exports = OnboardingModel;
