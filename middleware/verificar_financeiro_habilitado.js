// middleware/verificar_financeiro_habilitado.js
// Bloqueia o acesso às rotas do módulo Financeiro pra quem não está
// habilitado no painel Jinx (rollout por usuário, Fase 1).

const connection = require('../database/database_purg');
const logger = require('../logger');

async function verificarFinanceiroHabilitado(req, res, next) {
    const usuarioId = req.session.user.id;

    connection.query(
        'SELECT financeiro_habilitado FROM users WHERE usuario_id = ?',
        [usuarioId],
        (error, results) => {
            if (error) {
                logger.error(`Erro ao verificar financeiro_habilitado do usuário ${usuarioId}: ${error.message}`);
                return res.status(500).json({ error: 'Erro ao verificar acesso ao módulo Financeiro.' });
            }

            const habilitado = results.length > 0 && !!results[0].financeiro_habilitado;
            if (!habilitado) {
                logger.warn(`Usuário ${usuarioId} tentou acessar o módulo Financeiro sem estar habilitado.`);
                return res.status(403).json({ erro: 'Módulo Financeiro não habilitado para este usuário.' });
            }

            next();
        }
    );
}

module.exports = { verificarFinanceiroHabilitado };
