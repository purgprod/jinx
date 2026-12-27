// models/push/model_push_notificacoes.js
// Histórico de notificações push por usuário — existe pra quem não abriu (ou
// nem recebe, caso da versão web) o push original ainda saber o que aconteceu
// ao entrar no app: último não-visto vira um aviso, todas viram uma tela de histórico.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const PushNotificacoesModel = {
    async registrar(usuario_id, tipo, titulo, corpo) {
        // Supera qualquer não-vista do MESMO tipo antes de criar a nova — o
        // usuário só deve ter no máximo 1 aviso pendente por tipo (a mais
        // recente). Sem isso, um backlog de avisos do mesmo tipo se acumula
        // e o usuário tem que dar "Entendi" um por um em mensagens repetidas.
        const superseder = 'UPDATE push_notificacoes SET visto_em = NOW() WHERE usuario_id = ? AND tipo = ? AND visto_em IS NULL';
        const inserir    = 'INSERT INTO push_notificacoes (usuario_id, tipo, titulo, corpo) VALUES (?, ?, ?, ?)';
        return new Promise((resolve, reject) => {
            connection.query(superseder, [usuario_id, tipo], (error) => {
                if (error) {
                    logger.error(`[Push] Erro ao superar notificações antigas do mesmo tipo. usuario_id=${usuario_id}, tipo=${tipo}`, error);
                    return reject(error);
                }
                connection.query(inserir, [usuario_id, tipo, titulo, corpo], (error2, results) => {
                    if (error2) {
                        logger.error(`[Push] Erro ao registrar notificação no histórico. usuario_id=${usuario_id}`, error2);
                        return reject(error2);
                    }
                    resolve(results.insertId);
                });
            });
        });
    },

    // INSERT único com várias linhas — usado no broadcast, que pode alcançar muitos usuários de uma vez.
    async registrarEmLote(usuarioIds, tipo, titulo, corpo) {
        if (!usuarioIds.length) return 0;
        // Mesma lógica de "supera o não-visto do mesmo tipo" do registrar(),
        // aplicada a todos os usuários do lote de uma vez.
        const superseder = 'UPDATE push_notificacoes SET visto_em = NOW() WHERE usuario_id IN (?) AND tipo = ? AND visto_em IS NULL';
        const inserir    = 'INSERT INTO push_notificacoes (usuario_id, tipo, titulo, corpo) VALUES ?';
        const valores = usuarioIds.map((id) => [id, tipo, titulo, corpo]);
        return new Promise((resolve, reject) => {
            connection.query(superseder, [usuarioIds, tipo], (error) => {
                if (error) {
                    logger.error('[Push] Erro ao superar notificações antigas do mesmo tipo (broadcast).', error);
                    return reject(error);
                }
                connection.query(inserir, [valores], (error2, results) => {
                    if (error2) {
                        logger.error('[Push] Erro ao registrar notificações em lote (broadcast).', error2);
                        return reject(error2);
                    }
                    resolve(results.affectedRows);
                });
            });
        });
    },

    // Só os últimos 7 dias: aviso mais velho que isso provavelmente já foi
    // superado (ex.: "não conseguimos debitar" de um débito que depois deu
    // certo) e assustaria ao aparecer no login. Continua no histórico.
    async buscarUltimaNaoVista(usuario_id) {
        const query = 'SELECT id, tipo, titulo, corpo, criado_em FROM push_notificacoes WHERE usuario_id = ? AND visto_em IS NULL AND criado_em >= NOW() - INTERVAL 7 DAY ORDER BY criado_em DESC LIMIT 1';
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao buscar última notificação não vista. usuario_id=${usuario_id}`, error);
                    return reject(new Error('Erro ao buscar notificação.'));
                }
                resolve(results[0] ?? null);
            });
        });
    },

    async marcarVista(id, usuario_id) {
        const query = 'UPDATE push_notificacoes SET visto_em = NOW() WHERE id = ? AND usuario_id = ? AND visto_em IS NULL';
        return new Promise((resolve, reject) => {
            connection.query(query, [id, usuario_id], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao marcar notificação como vista. id=${id}, usuario_id=${usuario_id}`, error);
                    return reject(new Error('Erro ao marcar notificação como vista.'));
                }
                resolve(results.affectedRows);
            });
        });
    },

    async buscarHistorico(usuario_id, limit, offset) {
        const query = 'SELECT id, tipo, titulo, corpo, criado_em, visto_em FROM push_notificacoes WHERE usuario_id = ? ORDER BY criado_em DESC LIMIT ? OFFSET ?';
        return new Promise((resolve, reject) => {
            connection.query(query, [usuario_id, limit, offset], (error, results) => {
                if (error) {
                    logger.error(`[Push] Erro ao buscar histórico de notificações. usuario_id=${usuario_id}`, error);
                    return reject(new Error('Erro ao buscar histórico de notificações.'));
                }
                resolve(results);
            });
        });
    },
};

module.exports = PushNotificacoesModel;
