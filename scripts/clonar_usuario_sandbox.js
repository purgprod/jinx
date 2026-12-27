// scripts/clonar_usuario_sandbox.js
// Clona um usuário real num usuário de teste (sandbox) pra reproduzir um
// bug com os MESMOS dados (saldo, investido, posições de token), sem afetar
// o sistema real:
//   - PII anonimizada (CPF, celular, e-mail, chave PIX, senha) — nunca
//     duplica dado real sensível/credencial num segundo usuário.
//   - pontos/liga NÃO são copiados (ficam zerados) — o ranking só lista
//     quem tem pontos > 1 (ver models/ranking/model_ranking.js), então o
//     clone nunca aparece no ranking público dos usuários reais.
//   - usuario_tokens É copiado (mesma quantidade_tokens) pra reproduzir o
//     comportamento — isso NÃO infla o "free float" de nenhum token: a
//     conta de free float só olha usuario_id = 1 (conta-tesouro, ver
//     models/tokens/model_free_float_tokens.js), nunca soma entre todos os
//     usuários. Mesmo assim, tudo fica marcado is_sandbox=1 pra qualquer
//     relatório futuro poder excluir.
//
// Uso: node scripts/clonar_usuario_sandbox.js <usuario_id_real>
//
// LIMITAÇÃO CONHECIDA (fazer antes de usar isso com confiança total): não
// foi feito um audit completo de TODO relatório/agregado do sistema pra
// garantir exclusão de is_sandbox=1 — só o ranking público foi coberto (via
// pontos=0) e o free float (naturalmente já seguro). Relatórios internos
// (ex: relatório gerencial) podem contar o clone até alguém revisar e
// adicionar o filtro WHERE is_sandbox = 0 nessas queries.
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const dbPool = require('../database/database_purg');

function gerarEmailSandbox(usuarioIdOriginal) {
    return `sandbox+${usuarioIdOriginal}-${Date.now()}@purg.test`;
}

async function clonarUsuario(usuarioIdReal) {
    const conn = dbPool.promise();

    const [usuarios] = await conn.execute('SELECT * FROM users WHERE usuario_id = ?', [usuarioIdReal]);
    const original = usuarios[0];
    if (!original) throw new Error(`Usuário ${usuarioIdReal} não encontrado.`);
    if (original.is_sandbox) throw new Error(`Usuário ${usuarioIdReal} já é um clone sandbox — clone a partir do usuário real original.`);

    const [carteiras] = await conn.execute('SELECT * FROM carteiras WHERE usuario_id = ?', [usuarioIdReal]);
    const carteiraOriginal = carteiras[0];

    const [tokens] = await conn.execute('SELECT * FROM usuario_tokens WHERE usuario_id = ?', [usuarioIdReal]);

    // 1) Novo usuário — mesmo perfil "funcional" (assinatura, preferências),
    // PII anonimizada.
    const [resultadoUser] = await conn.execute(
        `INSERT INTO users (
            email, password, apelido, nome_completo, nome_da_mae, data_nascimento, adulto,
            cpf, genero, celular, estado, cidade, cep, bairro, logradouro, numero_da_rua, complemento,
            termos_de_uso, termos_de_privacidade, termos_de_riscos_da_plataforma, assinatura,
            pix_cpf, pix_celular, pix_email, pix_chave, status_ativo, tema, avatar_id,
            visualizacao_valores, preferencia_login, nami_ativo, onboarding_etapa, onboarding_pulado,
            onboarding_concluido_em, is_sandbox
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, ?, NULL, ?, ?, NULL, NULL, NULL, NULL, NULL,
            ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
            gerarEmailSandbox(usuarioIdReal),
            '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv', // hash bcrypt inválido — login por senha nunca funciona pro clone
            `[TESTE] ${original.apelido || 'Usuário'}`,
            `[TESTE] ${original.nome_completo || ''}`,
            original.data_nascimento,
            original.adulto,
            original.genero,
            original.estado,
            original.cidade,
            original.termos_de_uso, original.termos_de_privacidade, original.termos_de_riscos_da_plataforma,
            original.assinatura,
            original.status_ativo, original.tema, original.avatar_id,
            original.visualizacao_valores, original.preferencia_login, 0, /* nami_ativo = 0: clone nunca deve receber WhatsApp real */
            original.onboarding_etapa, original.onboarding_pulado, original.onboarding_concluido_em,
        ]
    );
    const novoUsuarioId = resultadoUser.insertId;

    // 2) Carteira — trg_users_after_insert_carteira já criou a linha
    // automaticamente (zerada) assim que o INSERT em `users` rodou acima —
    // por isso aqui é UPDATE, não INSERT. `investido` de propósito NÃO é
    // setado aqui: trg_usuario_tokens_after_insert_investido recalcula
    // sozinho a partir da SOMA de usuario_tokens assim que o passo 3 rodar,
    // então setar aqui seria sobrescrito de qualquer forma. pontos/liga
    // ZERADOS de propósito (ver cabeçalho do arquivo).
    if (carteiraOriginal) {
        await conn.execute(
            `UPDATE carteiras SET saldo = ?, sinistro = ?, status_ativo = ?, is_sandbox = 1
             WHERE usuario_id = ?`,
            [carteiraOriginal.saldo, carteiraOriginal.sinistro, carteiraOriginal.status_ativo, novoUsuarioId]
        );
    }

    // 3) Posições de token — copiadas pra reproduzir o bug (ver nota sobre
    // free float no cabeçalho: isso não infla supply nenhuma). rendimento_token
    // é recalculado pelo próprio trigger trg_usuario_tokens_before_insert_rendimento,
    // então não precisa (nem deve) ser copiado do original aqui.
    for (const t of tokens) {
        await conn.execute(
            `INSERT INTO usuario_tokens (usuario_id, token_id, quantidade_tokens, flag_sinistro, is_sandbox)
             VALUES (?, ?, ?, ?, 1)`,
            [novoUsuarioId, t.token_id, t.quantidade_tokens, t.flag_sinistro]
        );
    }

    return { usuarioIdReal, novoUsuarioId, emailSandbox: null };
}

if (require.main === module) {
    const usuarioIdReal = parseInt(process.argv[2], 10);
    if (!usuarioIdReal) {
        console.error('Uso: node scripts/clonar_usuario_sandbox.js <usuario_id_real>');
        process.exit(1);
    }
    clonarUsuario(usuarioIdReal)
        .then((r) => {
            console.log(`Clonado: usuário real ${r.usuarioIdReal} -> novo usuário sandbox ${r.novoUsuarioId}`);
            process.exit(0);
        })
        .catch((err) => {
            console.error('Erro ao clonar:', err.message);
            process.exit(1);
        });
}

module.exports = { clonarUsuario };
