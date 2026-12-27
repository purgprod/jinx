// scripts/replay_runner.js
// Reexecuta, contra um usuário sandbox já clonado (ver
// scripts/clonar_usuario_sandbox.js), a sequência de requisições que o
// usuário REAL gravou em replay_eventos — serve pra confirmar se uma
// correção resolveu o que ele tentou fazer e deu errado, sem tocar o
// usuário real nem o sistema de verdade.
//
// Uso mais comum (a partir de um ticket de erro — acha o usuário e a janela
// sozinho e clona um sandbox novo):
//   node scripts/replay_runner.js --ticket=<id>
// Ou manual:
//   node scripts/replay_runner.js <usuario_id_real> <usuario_id_sandbox> [--desde="2026-10-18 00:00:00"] [--ate="2026-10-18 23:59:59"]
//
// Cria uma sessão de verdade (mesmo formato que controllers/endpoints/
// controller_autenticacao_purg.js grava) direto no Redis pro usuário
// sandbox, assina o cookie do jeito que o express-session espera, e manda
// cada requisição gravada NA MESMA ORDEM, com o MESMO corpo, pro Jinx local
// — comparando o status HTTP de antes (gravado) com o de agora.
//
// Limitação: o clone copia o estado ATUAL do usuário real, não o estado do
// momento do erro — se o saldo/posições dele mudaram desde então, o replay
// pode se comportar diferente por isso, não só pela correção.
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const crypto = require('crypto');
const cookieSignature = require('cookie-signature');
const { createClient } = require('redis');
const axios = require('axios');
const dbPool = require('../database/database_purg');
const ErrosTicketsModel = require('../models/erros/model_erros_tickets');
const { clonarUsuario } = require('./clonar_usuario_sandbox');

const BASE_URL = 'http://localhost:3000';
const SESSION_PREFIX = 'purg_sess:';
const COOKIE_NAME = 'connect.sid';
const DURACAO_SESSAO_MS = 2 * 60 * 60 * 1000; // 2h — tempo de sobra pra rodar o replay inteiro

function parseArgs(argv) {
    const posicionais = [];
    const opcoes = {};
    for (const arg of argv) {
        if (arg.startsWith('--')) {
            const [chave, valor] = arg.slice(2).split('=');
            opcoes[chave] = valor;
        } else {
            posicionais.push(arg);
        }
    }
    return { posicionais, opcoes };
}

async function criarSessaoSandbox(usuarioIdSandbox) {
    if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET não definido no .env');

    const conn = dbPool.promise();
    const [usuarios] = await conn.execute('SELECT * FROM users WHERE usuario_id = ?', [usuarioIdSandbox]);
    const usuario = usuarios[0];
    if (!usuario) throw new Error(`Usuário sandbox ${usuarioIdSandbox} não encontrado.`);
    if (!usuario.is_sandbox) throw new Error(`Usuário ${usuarioIdSandbox} NÃO é sandbox — recusando criar sessão de replay pra usuário real, por segurança.`);

    const redisClient = createClient({ url: process.env.REDIS_URL || 'redis://127.0.0.1:6379' });
    await redisClient.connect();

    const sid = crypto.randomUUID();
    const expires = new Date(Date.now() + DURACAO_SESSAO_MS);

    // Mesmo formato gravado em controllers/endpoints/controller_autenticacao_purg.js
    const sessao = {
        cookie: {
            originalMaxAge: DURACAO_SESSAO_MS,
            expires: expires.toISOString(),
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: '/',
        },
        user: {
            id: usuario.usuario_id,
            email: usuario.email,
            nome: usuario.apelido,
            nome_completo: usuario.nome_completo,
            codigo_indicacao: usuario.codigo_indicacao ?? null,
        },
        isStaff: false,
    };

    const ttlSegundos = Math.ceil(DURACAO_SESSAO_MS / 1000);
    await redisClient.set(SESSION_PREFIX + sid, JSON.stringify(sessao), { expiration: { type: 'EX', value: ttlSegundos } });
    await redisClient.quit();

    const assinado = 's:' + cookieSignature.sign(sid, process.env.SESSION_SECRET);
    const cookieValor = `${COOKIE_NAME}=${encodeURIComponent(assinado)}`;
    return { sid, cookieValor };
}

async function buscarEventosGravados(usuarioIdReal, desde, ate) {
    const conn = dbPool.promise();
    const condicoes = ['usuario_id = ?'];
    const params = [usuarioIdReal];
    if (desde) { condicoes.push('criado_em >= ?'); params.push(desde); }
    if (ate)   { condicoes.push('criado_em <= ?'); params.push(ate); }

    const [rows] = await conn.execute(
        `SELECT id, criado_em, metodo, rota, status_code, body_request
         FROM replay_eventos
         WHERE ${condicoes.join(' AND ')}
         ORDER BY criado_em ASC, id ASC`,
        params
    );
    return rows;
}

// Troca o usuario_id REAL pelo do SANDBOX em qualquer lugar que apareça —
// tanto na rota (ex: /api/v1/carteira/42) quanto no corpo da requisição
// (ex: { usuario_id: 42, ... }). Sem isso, o replay autenticado como o
// sandbox tentaria acessar/alterar dado do usuário 42 de verdade, e a
// maioria dos endpoints bloquearia por não bater com a sessão (ownership
// check) — ou pior, afetaria o usuário real.
function substituirUsuarioId(valor, usuarioIdReal, usuarioIdSandbox) {
    if (typeof valor === 'string') {
        return valor.replace(new RegExp(`(^|/)${usuarioIdReal}(/|$)`, 'g'), `$1${usuarioIdSandbox}$2`);
    }
    if (typeof valor === 'number') {
        return valor === usuarioIdReal ? usuarioIdSandbox : valor;
    }
    if (Array.isArray(valor)) {
        return valor.map(v => substituirUsuarioId(v, usuarioIdReal, usuarioIdSandbox));
    }
    if (valor && typeof valor === 'object') {
        const copia = {};
        for (const [k, v] of Object.entries(valor)) copia[k] = substituirUsuarioId(v, usuarioIdReal, usuarioIdSandbox);
        return copia;
    }
    return valor;
}

// Requisições que, mesmo reexecutadas como o sandbox, teriam efeito FORA do
// banco: cobrança PIX/cartão de verdade na Efí, saque, PIX automático,
// convite de família pra pessoa real, e-mail/SMS de recuperação, e
// push-token (registraria o celular REAL do usuário no clone — todo push do
// clone iria pro celular dele). Por padrão são puladas; --incluir-externos
// força (só faça isso sabendo o que aquela rota chama por fora).
const ROTAS_COM_EFEITO_EXTERNO = /(deposito|cartao|saque|sacar|pix|cobrar|push-token|recuperar|convidar|biometria|cadastro|nova-senha)/i;

function temEfeitoExterno(metodo, rota) {
    return metodo !== 'get' && ROTAS_COM_EFEITO_EXTERNO.test(rota);
}

async function reexecutar(usuarioIdReal, usuarioIdSandbox, { desde, ate, incluirExternos = false } = {}) {
    const eventos = await buscarEventosGravados(usuarioIdReal, desde, ate);
    if (eventos.length === 0) {
        return { total: 0, resultados: [], aviso: 'Nenhum evento gravado encontrado pra esse usuário/período (retenção é de 7 dias, ou enquanto o ticket estiver aberto — ver middleware/replay_recorder.js).' };
    }

    const { cookieValor } = await criarSessaoSandbox(usuarioIdSandbox);

    const resultados = [];
    for (const evento of eventos) {
        const metodo = evento.metodo.toLowerCase();
        let bodyOriginal = {};
        try { bodyOriginal = evento.body_request ? JSON.parse(evento.body_request) : {}; } catch { /* body truncado/não-JSON — manda vazio */ }

        const rota = substituirUsuarioId(evento.rota, usuarioIdReal, usuarioIdSandbox);
        const body = substituirUsuarioId(bodyOriginal, usuarioIdReal, usuarioIdSandbox);

        if (!incluirExternos && temEfeitoExterno(metodo, rota)) {
            resultados.push({
                rota, rota_original: evento.rota, metodo: evento.metodo,
                quando_gravado: evento.criado_em, status_gravado: evento.status_code,
                status_agora: null, erro_agora: null, mudou: false, pulado: true,
            });
            continue;
        }

        let statusAgora = null;
        let erroAgora = null;
        try {
            const resposta = await axios.request({
                method: metodo,
                url: `${BASE_URL}${rota}`,
                data: ['get', 'delete'].includes(metodo) ? undefined : body,
                headers: { Cookie: cookieValor, 'Content-Type': 'application/json' },
                validateStatus: () => true, // quero comparar o status, não lançar em 4xx/5xx
                timeout: 15000,
            });
            statusAgora = resposta.status;
        } catch (err) {
            erroAgora = err.message;
        }

        resultados.push({
            rota: rota,
            rota_original: evento.rota,
            metodo: evento.metodo,
            quando_gravado: evento.criado_em,
            status_gravado: evento.status_code,
            status_agora: statusAgora,
            erro_agora: erroAgora,
            mudou: statusAgora !== null && statusAgora !== evento.status_code,
        });
    }

    return { total: eventos.length, resultados };
}

// Formata Date no mesmo formato "YYYY-MM-DD HH:MM:SS" local que o MySQL usa.
function dataMysql(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * Replay atrelado a um ticket de erro: acha a ocorrência (a informada, ou a
 * mais recente com usuário), usa a mesma janela do ticket (ver
 * ErrosTicketsModel.REPLAY_JANELA_*), clona o usuário num sandbox novo se
 * não foi passado um, e reexecuta.
 */
async function reexecutarTicket(ticketId, { ocorrenciaId, usuarioIdSandbox, incluirExternos } = {}) {
    const ocorrencia = ocorrenciaId
        ? await ErrosTicketsModel.buscarOcorrenciaPorId(ocorrenciaId)
        : await ErrosTicketsModel.buscarUltimaOcorrenciaComUsuario(ticketId);

    if (!ocorrencia) throw new Error(`Nenhuma ocorrência com usuário encontrada pro ticket ${ticketId}.`);
    if (ocorrenciaId && ocorrencia.ticket_id !== ticketId) throw new Error(`Ocorrência ${ocorrenciaId} não pertence ao ticket ${ticketId}.`);
    if (!ocorrencia.usuario_id) throw new Error(`Ocorrência ${ocorrencia.id} não tem usuário (erro anônimo) — não há replay.`);

    const usuarioIdReal = ocorrencia.usuario_id;
    const momento = new Date(ocorrencia.criado_em);
    const desde = dataMysql(new Date(momento.getTime() - ErrosTicketsModel.REPLAY_JANELA_ANTES_MIN * 60000));
    const ate   = dataMysql(new Date(momento.getTime() + ErrosTicketsModel.REPLAY_JANELA_DEPOIS_MIN * 60000));

    let sandboxId = usuarioIdSandbox;
    let clonadoAgora = false;
    if (!sandboxId) {
        ({ novoUsuarioId: sandboxId } = await clonarUsuario(usuarioIdReal));
        clonadoAgora = true;
    }

    const r = await reexecutar(usuarioIdReal, sandboxId, { desde, ate, incluirExternos });
    return { ...r, ocorrencia, usuarioIdReal, usuarioIdSandbox: sandboxId, clonadoAgora, desde, ate };
}

function imprimirResultado(r, usuarioIdSandbox) {
    if (r.aviso) {
        console.log(r.aviso);
        return;
    }
    console.log(`\n${r.total} evento(s) contra o usuário sandbox ${usuarioIdSandbox}:\n`);
    for (const item of r.resultados) {
        const marca = item.pulado ? '⏭ PULADO' : item.mudou ? '🔄 MUDOU ' : '  igual  ';
        const agora = item.pulado ? '(efeito externo — use --incluir-externos)' : (item.status_agora ?? item.erro_agora);
        console.log(`${marca}  ${item.metodo.padEnd(6)} ${item.rota.padEnd(50)} antes=${item.status_gravado} agora=${agora}`);
    }
    const mudaram = r.resultados.filter(x => x.mudou);
    const pulados = r.resultados.filter(x => x.pulado);
    console.log(`\n${mudaram.length}/${r.total} resultado(s) diferente(s) do que foi gravado originalmente${pulados.length ? ` (${pulados.length} pulado(s) por efeito externo)` : ''}.`);
}

if (require.main === module) {
    const { posicionais, opcoes } = parseArgs(process.argv.slice(2));
    const incluirExternos = 'incluir-externos' in opcoes;

    const uso = `Uso:
  node scripts/replay_runner.js --ticket=<id> [--ocorrencia=<id>] [<usuario_id_sandbox>] [--incluir-externos]
  node scripts/replay_runner.js <usuario_id_real> <usuario_id_sandbox> [--desde="YYYY-MM-DD HH:MM:SS"] [--ate="..."] [--incluir-externos]`;

    let execucao;
    if (opcoes.ticket) {
        const ticketId = Number(opcoes.ticket);
        const usuarioIdSandbox = posicionais[0] ? Number(posicionais[0]) : null;
        if (!ticketId) { console.error(uso); process.exit(1); }
        execucao = reexecutarTicket(ticketId, { ocorrenciaId: opcoes.ocorrencia ? Number(opcoes.ocorrencia) : null, usuarioIdSandbox, incluirExternos })
            .then((r) => {
                console.log(`Ticket ${ticketId} — ocorrência ${r.ocorrencia.id} (${r.ocorrencia.rota}: ${String(r.ocorrencia.mensagem_erro).substring(0, 120)})`);
                console.log(`Usuário real ${r.usuarioIdReal} -> sandbox ${r.usuarioIdSandbox}${r.clonadoAgora ? ' (clonado agora)' : ''} | janela ${r.desde} até ${r.ate}`);
                imprimirResultado(r, r.usuarioIdSandbox);
            });
    } else {
        const [usuarioIdReal, usuarioIdSandbox] = posicionais.map(Number);
        if (!usuarioIdReal || !usuarioIdSandbox) { console.error(uso); process.exit(1); }
        execucao = reexecutar(usuarioIdReal, usuarioIdSandbox, { desde: opcoes.desde, ate: opcoes.ate, incluirExternos })
            .then((r) => imprimirResultado(r, usuarioIdSandbox));
    }

    execucao
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('Erro ao reexecutar replay:', err.message);
            process.exit(1);
        });
}

module.exports = { reexecutar, reexecutarTicket, criarSessaoSandbox, buscarEventosGravados };
