const mysql = require('mysql2');
const logger = require('../logger');

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost', // IP do servidor MySQL
    user: process.env.DB_USER,         // Nome de usuário do MySQL
    password: process.env.DB_PASSWORD, // Senha do MySQL
    database: process.env.DB_NAME || 'purg',  // Nome do banco de dados
    port: process.env.DB_PORT || 3306,            // Porta padrão do MySQL
    waitForConnections: true,
    connectionLimit: 50,   // Número máximo de conexões no pool
    queueLimit: 0          // Número máximo de consultas na fila (0 = ilimitado)
});

pool.getConnection((err, connection) => {
    if (err) {
        logger.error('Erro ao conectar ao banco de dados:', { message: err.message, code: err.code });
        return;
    }
    logger.info('Conectado ao banco de dados MySQL.');
    connection.release();
});

// Health check periódico a cada 30 segundos para detectar falhas de conexão cedo
setInterval(() => {
    pool.query('SELECT 1', (err) => {
        if (err) {
            logger.error('Health check do banco de dados falhou:', { message: err.message, code: err.code });
        }
    });
}, 30000);

// ── Debug instrumentation ──────────────────────────────────────────────────
// Intercepta pool.query (callback-style) e pool.promise() (promise-style,
// incluindo conexões de transação) para emitir logs debug em tempo real.
// pool.promise() cria uma nova instância a cada chamada, por isso é o próprio
// método pool.promise que é substituído — garantindo que toda chamada futura
// receba uma instância já instrumentada.

function sqlPreview(sql) {
    return (typeof sql === 'object' ? sql.sql : sql)?.replace(/\s+/g, ' ').trim() ?? '?';
}

// Hash de senha / senha de negociação / tokens nunca vão pro log — esses
// logs ficam 60 dias em disco e as últimas linhas são mandadas pro n8n/
// Gemini na análise de erro (/api/webhook/nami/logs-recentes). Hash bcrypt
// de código de recuperação de 6 dígitos se quebra em minutos.
const CHAVES_OCULTAS = /^(password|senha|senha_negociacao|nova_senha|senha_atual|token|token_convite|refresh_token|access_token|push_token)$/i;
function ocultarSensiveis(valor) {
    try {
        return JSON.stringify(valor, (k, v) => (CHAVES_OCULTAS.test(k) && v ? '***' : v));
    } catch {
        return '[não serializável]';
    }
}

// Params de query que mexe em senha/token (ex: UPDATE users SET password = ?)
// também são ocultados — chegam como array posicional, sem nome de campo.
function paramsPreview(sql, params) {
    if (/password|senha|token/i.test(typeof sql === 'object' ? sql.sql : String(sql))) return '[ocultos — query com senha/token]';
    return JSON.stringify(params ?? []);
}

function resultPreview(rows) {
    const count = Array.isArray(rows) ? `${rows.length} row(s)` : 'ok';
    return `${count} | ${(ocultarSensiveis(rows) || '').substring(0, 400)}`;
}

function wrapAsyncMethod(target, method, tag) {
    const original = target[method].bind(target);
    target[method] = async function (sql, params) {
        const preview = sqlPreview(sql);
        if (logger.isDebugEnabled()) {
            logger.debug(`[${tag}] ${preview} | params: ${paramsPreview(sql, params)}`);
        }
        const result = await original(sql, params);
        if (logger.isDebugEnabled()) {
            logger.debug(`[${tag} RES] ${preview.substring(0, 80)} → ${resultPreview(result[0])}`);
        }
        return result;
    };
}

// 1. Callback-style: pool.query(sql, [params], callback)
const _origQuery = pool.query.bind(pool);
pool.query = function (sql, values, callback) {
    const isHealthCheck = typeof sql === 'string' && sql.trim() === 'SELECT 1';
    const cb   = typeof values === 'function' ? values : callback;
    const vals = typeof values === 'function' ? undefined : values;
    const preview = sqlPreview(sql);

    if (logger.isDebugEnabled() && !isHealthCheck) {
        logger.debug(`[SQL] ${preview} | params: ${paramsPreview(sql, vals)}`);
    }

    const wrappedCb = function (err, results, fields) {
        if (logger.isDebugEnabled() && !isHealthCheck && !err) {
            logger.debug(`[SQL RES] ${preview.substring(0, 80)} → ${resultPreview(results)}`);
        }
        if (cb) cb(err, results, fields);
    };

    // Preserva a assinatura original: não passa vals se for undefined
    return vals !== undefined
        ? _origQuery(sql, vals, wrappedCb)
        : _origQuery(sql, wrappedCb);
};

// 2. Promise-style: substitui pool.promise para que CADA chamada receba
//    uma PromisePool instrumentada (pool.promise() cria nova instância a cada vez)
const _origPromise = pool.promise.bind(pool);
pool.promise = function () {
    const pp = _origPromise();
    wrapAsyncMethod(pp, 'query',   'SQL');
    wrapAsyncMethod(pp, 'execute', 'SQL');

    // Transações: instrumenta a conexão devolvida por getConnection
    const _origGetConn = pp.getConnection.bind(pp);
    pp.getConnection = async function () {
        const conn = await _origGetConn();
        wrapAsyncMethod(conn, 'execute', 'SQL TX');
        wrapAsyncMethod(conn, 'query',   'SQL TX');
        return conn;
    };

    return pp;
};

module.exports = pool;

