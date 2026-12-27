// middleware/rate_limiters.js
// Limitadores de tentativas reutilizáveis pra endpoints de autenticação.
// (O login do painel admin já tem o dele próprio, direto em server.js.)
const rateLimit = require('express-rate-limit');

function keyPorIp(req) {
    return req.ip?.replace(/^::ffff:/, '') ?? 'unknown';
}

// Login do app, cadastro e checagem de tipo de acesso — 30 tentativas por
// 15 min por IP. Cada login gasta 2-3 requisições (tipo-acesso + iniciar +
// concluir da biometria), e vários usuários podem dividir o mesmo IP
// (mesma rede/Wi-Fi) — com 10 o teto estourava em ~4 logins.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyPorIp,
    validate: { keyGeneratorIpFallback: false },
});

// Recuperação/troca de senha — mais sensível, porque troca a senha real por
// um código de 6 dígitos antes de qualquer confirmação. Duas camadas:
//
// 1. recuperacaoSenhaLimiterPorEmail: chave IP+email, limite baixo — impede
//    força bruta do código de 6 dígitos contra UMA vítima específica.
// 2. recuperacaoSenhaLimiterPorIp: chave só IP, teto mais alto — impede um
//    IP varrendo/disparando reset pra MUITOS e-mails diferentes (a chave
//    IP+email sozinha não pega esse caso, já que cada e-mail novo abre um
//    balde novo).
//
// As duas rotas ficam empilhadas nas rotas de recuperação — a mais restritiva
// que bater primeiro barra a requisição.
const recuperacaoSenhaLimiterPorEmail = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `${keyPorIp(req)}:${String(req.body?.email || '').toLowerCase()}`,
    validate: { keyGeneratorIpFallback: false },
});

const recuperacaoSenhaLimiterPorIp = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyPorIp,
    validate: { keyGeneratorIpFallback: false },
});

const recuperacaoSenhaLimiter = [recuperacaoSenhaLimiterPorIp, recuperacaoSenhaLimiterPorEmail];

// Reporte de erro de cliente (POST /api/v1/erros/reportar) — de propósito
// SEM autenticação (crash pode acontecer antes do login), então precisa de
// rate limit pra não virar vetor de abuso: cada mensagem "nova" cria um
// ticket + dispara webhook pro n8n. Teto generoso o bastante pra uma sessão
// real batendo em vários crashes diferentes não ser bloqueada.
const erroReportarLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyPorIp,
    validate: { keyGeneratorIpFallback: false },
});

// Tentativas ERRADAS de login por conta (e-mail), de qualquer IP. O limite
// por IP sozinho não segura força bruta distribuída (trocar de IP é trivial,
// ainda mais em IPv6) — e contas que usaram o fluxo antigo de recuperação
// podem ter ficado com senha de 6 dígitos. 10 erros / 15 min por e-mail
// torna adivinhar inviável. Login certo não conta (skipSuccessfulRequests).
const loginPorContaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    message: { success: false, message: 'Muitas tentativas de login nesta conta. Tente novamente em 15 minutos ou use "Esqueci minha senha".' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `conta:${String(req.body?.email || '').trim().toLowerCase()}`,
    validate: { keyGeneratorIpFallback: false },
});

module.exports = { authLimiter, recuperacaoSenhaLimiter, erroReportarLimiter, loginPorContaLimiter };
