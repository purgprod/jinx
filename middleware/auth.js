const logger = require('../logger');

exports.checkAuthenticated = (req, res, next) => {
    if (!req.session.user) {
        logger.warn('Acesso negado - Sessão não existe ou está expirada');
        return res.status(401).json({
            authenticated: false,
            message: 'Acesso negado. Por favor, faça login primeiro.'
        });
    }

    // Renova o tempo da sessão no servidor a cada requisição
    req.session.touch();

    logger.info('Acesso autorizado e sessão renovada');
    next(); // Permite que a requisição prossiga
};

// Rotas do painel Jinx (admin) — diferente de checkAuthenticated, que só
// confere se ALGUÉM está logado. Login de funcionário (/auth/login/jinx) e
// login de cliente comum (/api/v1/login) escrevem na MESMA req.session.user,
// então checkAuthenticated sozinho deixava qualquer cliente logado no app
// acessar rotas de admin. req.session.isStaff só é marcado true no login de
// funcionário (controllers/controller_autenticacao_jinx.js).
exports.checkIsAdmin = (req, res, next) => {
    if (!req.session.user || !req.session.isStaff) {
        logger.warn('Acesso negado - Sessão não é de um funcionário autorizado');
        return res.status(403).json({
            authenticated: false,
            message: 'Acesso negado. Esta área é restrita à equipe Purg.'
        });
    }

    req.session.touch();

    logger.info('Acesso de admin autorizado e sessão renovada');
    next();
};

