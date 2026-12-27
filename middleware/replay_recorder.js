// middleware/replay_recorder.js
// Grava toda requisição autenticada (rota, método, corpo da requisição e da
// resposta, status) na tabela replay_eventos — base pra "clonar usuário
// real -> usuário de teste e reproduzir o que ele tentou fazer" (item 4 do
// backlog). Retenção de 7 dias (limpeza diária em controllers/rotinas/cron.js).
//
// Pendente: a tabela replay_eventos ainda precisa ser criada (ver
// migrations/replay_eventos_e_sandbox.sql) — até lá, este middleware
// detecta a ausência da tabela e só loga um aviso (uma vez), sem quebrar
// nenhuma requisição.
'use strict';

const dbPool = require('../database/database_purg');
const logger = require('../logger');

let avisouTabelaAusente = false;

// Campos que nunca devem ir pro log de replay, mesmo dentro de um objeto
// aninhado — senha, token de sessão, segredo de API etc.
const CAMPOS_SENSIVEIS = ['password', 'senha', 'senha_negociacao', 'token', 'apikey', 'api_key', 'authorization', 'cpf', 'pix_chave'];

function redigir(valor) {
    if (valor === null || valor === undefined) return valor;
    if (Array.isArray(valor)) return valor.map(redigir);
    if (typeof valor === 'object') {
        const copia = {};
        for (const [k, v] of Object.entries(valor)) {
            copia[k] = CAMPOS_SENSIVEIS.includes(k.toLowerCase()) ? '[redigido]' : redigir(v);
        }
        return copia;
    }
    return valor;
}

function truncar(obj, limite = 50000) {
    try {
        const str = JSON.stringify(redigir(obj));
        return str.length > limite ? str.slice(0, limite) + '...[truncado]' : str;
    } catch {
        return null;
    }
}

function replayRecorderMiddleware(req, res, next) {
    const usuarioId = req.session?.user?.usuario_id ?? req.session?.user?.id ?? null;

    // Sem usuário logado não há o que associar ao replay — não grava
    // requisição anônima (login, assets estáticos etc).
    if (!usuarioId) return next();

    const _json = res.json.bind(res);
    res.json = function (data) {
        const resultado = _json(data);

        dbPool.promise().execute(
            `INSERT INTO replay_eventos (usuario_id, metodo, rota, status_code, body_request, body_response, ip)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                usuarioId,
                req.method,
                req.path,
                res.statusCode,
                truncar(req.body),
                truncar(data),
                req.ip || req.socket?.remoteAddress || null,
            ]
        ).catch((err) => {
            // Tabela ainda não existe (migração pendente) — avisa só uma vez
            // e segue sem gravar, nunca quebra a resposta real.
            if (err.code === 'ER_NO_SUCH_TABLE') {
                if (!avisouTabelaAusente) {
                    logger.warn('[ReplayRecorder] Tabela replay_eventos ainda não existe — rode migrations/replay_eventos_e_sandbox.sql');
                    avisouTabelaAusente = true;
                }
                return;
            }
            logger.warn('[ReplayRecorder] Falha ao gravar evento de replay:', err.message);
        });

        return resultado;
    };

    next();
}

module.exports = { replayRecorderMiddleware };
