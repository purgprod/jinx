// services/recuperacao_senha_service.js
// Código de recuperação da senha de login, separado da senha (tabela
// recuperacao_senha_codigos — ver migrations/recuperacao_senha_codigos.sql).
//
// Fluxo do app (confirmado nos logs): recuperar-senha → validar-codigo →
// nova-senha → login. Os endpoints e as respostas continuam iguais; o que
// muda é que pedir o código NÃO troca mais a senha, o código expira e tem
// limite de tentativas.
'use strict';

const crypto = require('crypto');
const bcrypt = require('bcrypt');
const pool   = require('../database/database_purg');

const VALIDADE_MINUTOS = 15;
const MAX_TENTATIVAS   = 5;

async function query(sql, params) {
    const [rows] = await pool.promise().execute(sql, params);
    return rows;
}

function gerarCodigo() {
    return Array.from({ length: 6 }, () => crypto.randomInt(10)).join('');
}

/**
 * Gera um código novo pro usuário (invalida qualquer código anterior ainda
 * não usado) e devolve o código em texto pra ir no e-mail. A senha atual
 * NÃO é alterada.
 */
async function emitirCodigo(usuarioId) {
    const codigo = gerarCodigo();
    const hash = await bcrypt.hash(codigo, 10);
    await query(
        `UPDATE recuperacao_senha_codigos SET usado_em = NOW() WHERE usuario_id = ? AND usado_em IS NULL`,
        [usuarioId]
    );
    await query(
        `INSERT INTO recuperacao_senha_codigos (usuario_id, codigo_hash, expira_em)
         VALUES (?, ?, NOW() + INTERVAL ${VALIDADE_MINUTOS} MINUTE)`,
        [usuarioId, hash]
    );
    return codigo;
}

/**
 * Confere o código do usuário. Cada erro conta tentativa; ao chegar no
 * limite o código morre e é preciso pedir outro.
 * @returns {Promise<{ ok: boolean, codigoId?: number }>}
 */
async function verificarCodigo(usuarioId, codigo) {
    const [ativo] = await query(
        `SELECT id, codigo_hash, tentativas FROM recuperacao_senha_codigos
         WHERE usuario_id = ? AND usado_em IS NULL AND expira_em > NOW()
         ORDER BY id DESC LIMIT 1`,
        [usuarioId]
    );
    if (!ativo || ativo.tentativas >= MAX_TENTATIVAS) return { ok: false };

    const confere = await bcrypt.compare(String(codigo), ativo.codigo_hash);
    if (!confere) {
        // Incremento atômico com o limite no WHERE — duas tentativas
        // simultâneas não passam do máximo.
        await query(
            `UPDATE recuperacao_senha_codigos SET tentativas = tentativas + 1
             WHERE id = ? AND tentativas < ?`,
            [ativo.id, MAX_TENTATIVAS]
        );
        return { ok: false };
    }
    return { ok: true, codigoId: ativo.id };
}

/** Marca o código como usado — só uma troca de senha por código. */
async function consumirCodigo(codigoId) {
    const r = await query(
        `UPDATE recuperacao_senha_codigos SET usado_em = NOW() WHERE id = ? AND usado_em IS NULL`,
        [codigoId]
    );
    return r.affectedRows === 1;
}

module.exports = { emitirCodigo, verificarCodigo, consumirCodigo, VALIDADE_MINUTOS, MAX_TENTATIVAS };
