// models/pix_automatico/model_pix_automatico.js
// Acesso ao banco do Pix Automático (recorrências, cobranças e trilha de eventos).

'use strict';

const pool   = require('../../database/database_purg');
const logger = require('../../logger');

async function run(sql, params = [], conn = null) {
    const alvo = conn || pool.promise();
    const [rows] = await alvo.execute(sql, params);
    return rows;
}

const ATIVAS_SQL = "('PENDENTE','ATIVA')";

const PixAutomaticoModel = {
    // ─── Trilha de auditoria ────────────────────────────────────────────────
    // NUNCA lança: log não pode derrubar o fluxo financeiro.
    async registrarEvento({ recorrenciaId = null, cobrancaId = null, usuarioId = null, origem, tipo, nivel = 'info', detalhe = null }) {
        try {
            const texto = detalhe == null ? null : (typeof detalhe === 'string' ? detalhe : JSON.stringify(detalhe)).slice(0, 4000);
            await run(
                `INSERT INTO pix_automatico_eventos (recorrencia_id, cobranca_id, usuario_id, origem, tipo, nivel, detalhe)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [recorrenciaId, cobrancaId, usuarioId, origem, tipo, nivel, texto]
            );
        } catch (err) {
            logger.error('[PixAuto] Falha ao gravar evento de auditoria', { tipo, erro: err.message });
        }
    },

    // ─── Recorrências ───────────────────────────────────────────────────────
    async inserirRecorrencia({ usuarioId, objetivoId, dia, contrato, valorReferencia, dataInicial }) {
        const r = await run(
            `INSERT INTO pix_automatico_recorrencias (usuario_id, objetivo_id, dia_pagamento, contrato, valor_referencia, data_inicial)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [usuarioId, objetivoId, dia, contrato, valorReferencia, dataInicial]
        );
        return r.insertId;
    },

    async buscarRecorrencia(id) {
        const rows = await run('SELECT * FROM pix_automatico_recorrencias WHERE id = ? LIMIT 1', [id]);
        return rows[0] || null;
    },

    async buscarRecorrenciaPorIdRec(idRec) {
        const rows = await run('SELECT * FROM pix_automatico_recorrencias WHERE id_rec = ? LIMIT 1', [idRec]);
        return rows[0] || null;
    },

    async buscarRecorrenciaViva(objetivoId) {
        const rows = await run(`SELECT * FROM pix_automatico_recorrencias WHERE objetivo_id = ? AND status IN ${ATIVAS_SQL} LIMIT 1`, [objetivoId]);
        return rows[0] || null;
    },

    async listarRecorrenciasDoUsuario(usuarioId) {
        return run(
            `SELECT id, objetivo_id, dia_pagamento, status, motivo_status, valor_referencia, data_inicial, autorizada_em, criado_em
             FROM pix_automatico_recorrencias
             WHERE usuario_id = ? AND status IN ('PENDENTE','ATIVA','INATIVA')
             ORDER BY id DESC`,
            [usuarioId]
        );
    },

    async listarRecorrenciasPorStatus(status, limite = 500) {
        return run('SELECT * FROM pix_automatico_recorrencias WHERE status = ? ORDER BY id ASC LIMIT ?', [status, limite]);
    },

    async definirDadosEfi(id, { idRec, locId, copiaECola }) {
        await run('UPDATE pix_automatico_recorrencias SET id_rec = ?, loc_id = ?, pix_copia_e_cola = ? WHERE id = ?', [idRec, locId, copiaECola, id]);
    },

    /** Transição de status com trava otimista: só muda se ainda estiver em `de`. */
    async transicionarRecorrencia(id, de, para, motivo = null) {
        const encerra = ['REJEITADA', 'EXPIRADA', 'CANCELADA', 'INATIVA'].includes(para);
        const autoriza = para === 'ATIVA';
        const r = await run(
            `UPDATE pix_automatico_recorrencias
             SET status = ?, motivo_status = ?,
                 encerrada_em = ${encerra ? 'NOW()' : 'encerrada_em'},
                 autorizada_em = ${autoriza ? 'COALESCE(autorizada_em, NOW())' : 'autorizada_em'}
             WHERE id = ? AND status = ?`,
            [para, motivo ? String(motivo).slice(0, 255) : null, id, de]
        );
        return r.affectedRows === 1;
    },

    // ─── Cobranças ──────────────────────────────────────────────────────────
    /** Devolve o id novo, ou null se o ciclo já existia (idempotência). */
    async inserirCobranca({ recorrenciaId, usuarioId, objetivoId, metaId, ciclo, txid, valor, dataVencimento }) {
        const r = await run(
            `INSERT IGNORE INTO pix_automatico_cobrancas (recorrencia_id, usuario_id, objetivo_id, meta_id, ciclo, txid, valor, data_vencimento)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [recorrenciaId, usuarioId, objetivoId, metaId, ciclo, txid, valor, dataVencimento]
        );
        return r.affectedRows === 1 ? r.insertId : null;
    },

    async listarCobrancasDaRecorrencia(recorrenciaId, limite = 6) {
        return run(
            `SELECT ciclo, valor, data_vencimento, status, tentativas, creditado_em
             FROM pix_automatico_cobrancas WHERE recorrencia_id = ? ORDER BY ciclo DESC LIMIT ?`,
            [recorrenciaId, limite]
        );
    },

    async buscarCobrancaPorTxid(txid) {
        const rows = await run('SELECT * FROM pix_automatico_cobrancas WHERE txid = ? LIMIT 1', [txid]);
        return rows[0] || null;
    },

    async buscarCobrancaDoCiclo(recorrenciaId, ciclo) {
        const rows = await run('SELECT * FROM pix_automatico_cobrancas WHERE recorrencia_id = ? AND ciclo = ? LIMIT 1', [recorrenciaId, ciclo]);
        return rows[0] || null;
    },

    async listarCobrancasAbertas(limite = 500) {
        return run(`SELECT * FROM pix_automatico_cobrancas WHERE status IN ('CRIANDO','ATIVA') ORDER BY data_vencimento ASC LIMIT ?`, [limite]);
    },

    async transicionarCobranca(id, de, para, { motivo = null, statusEfi = null, tentativas = null, endToEnd = null } = {}) {
        const r = await run(
            `UPDATE pix_automatico_cobrancas
             SET status = ?, motivo = ?, status_efi = COALESCE(?, status_efi),
                 tentativas = COALESCE(?, tentativas), end_to_end_id = COALESCE(?, end_to_end_id)
             WHERE id = ? AND status IN (${de.map(() => '?').join(',')})`,
            [para, motivo ? String(motivo).slice(0, 255) : null, statusEfi, tentativas, endToEnd, id, ...de]
        );
        return r.affectedRows === 1;
    },

    /** true se já existe evento `tipo` pra cobrança — evita alerta/ação repetida a cada sincronização. */
    async existeEventoDaCobranca(cobrancaId, tipo) {
        const rows = await run('SELECT 1 FROM pix_automatico_eventos WHERE cobranca_id = ? AND tipo = ? LIMIT 1', [cobrancaId, tipo]);
        return rows.length > 0;
    },

    async atualizarObservacaoCobranca(id, { statusEfi, tentativas }) {
        await run('UPDATE pix_automatico_cobrancas SET status_efi = COALESCE(?, status_efi), tentativas = COALESCE(?, tentativas) WHERE id = ?', [statusEfi ?? null, tentativas ?? null, id]);
    },

    // ─── Suporte à cobrança mensal ──────────────────────────────────────────
    async buscarUsuario(usuarioId) {
        const rows = await run(
            `SELECT usuario_id, cpf, nome_completo, status_ativo, email, cep, cidade, estado,
                    logradouro, numero_da_rua, bairro
             FROM users WHERE usuario_id = ? LIMIT 1`, [usuarioId]);
        return rows[0] || null;
    },

    async buscarObjetivoDoUsuario(usuarioId, objetivoId) {
        const rows = await run('SELECT * FROM objetivos_descricao WHERE objetivo_id = ? AND usuario_id = ? LIMIT 1', [objetivoId, usuarioId]);
        return rows[0] || null;
    },

    async buscarObjetivo(objetivoId) {
        const rows = await run('SELECT * FROM objetivos_descricao WHERE objetivo_id = ? LIMIT 1', [objetivoId]);
        return rows[0] || null;
    },

    async metasAtivas(objetivoId) {
        return run('SELECT id, objetivo_numero, objetivo_investir, saldo_alocado, data_limite, objetivo_completo FROM objetivos WHERE objetivo_id = ? AND status_ativo = 1 ORDER BY objetivo_numero ASC', [objetivoId]);
    },

    async listarObjetivosAbertosDoUsuario(usuarioId) {
        return run(
            `SELECT objetivo_id, objetivo_descricao, is_patrimonio FROM objetivos_descricao
             WHERE usuario_id = ? AND status_ativo = 1 AND (objetivo_completo IS NULL OR objetivo_completo <> 1)
             ORDER BY is_patrimonio ASC, objetivo_id ASC`, [usuarioId]
        );
    },

    /** Objetivos abertos, sem débito automático vivo, de usuários adultos com CPF e que ainda não receberam o convite. */
    async candidatosConvite() {
        return run(
            `SELECT od.usuario_id, od.objetivo_id
             FROM objetivos_descricao od
             INNER JOIN users u ON u.usuario_id = od.usuario_id AND u.status_ativo = 1 AND u.adulto = 1 AND u.cpf IS NOT NULL
             WHERE od.status_ativo = 1 AND (od.objetivo_completo IS NULL OR od.objetivo_completo <> 1)
               AND NOT EXISTS (SELECT 1 FROM pix_automatico_recorrencias r WHERE r.objetivo_id = od.objetivo_id AND r.status IN ('PENDENTE','ATIVA'))
               AND NOT EXISTS (SELECT 1 FROM push_notificacoes pn WHERE pn.usuario_id = od.usuario_id AND pn.tipo = 'pix_auto_convite')`
        );
    },

    // ─── Crédito (dentro de transação) ──────────────────────────────────────
    async travarCobranca(id, conn) {
        const rows = await run('SELECT * FROM pix_automatico_cobrancas WHERE id = ? FOR UPDATE', [id], conn);
        return rows[0] || null;
    },

    async saldoCarteiraParaAtualizar(usuarioId, conn) {
        const rows = await run('SELECT saldo FROM carteiras WHERE usuario_id = ? FOR UPDATE', [usuarioId], conn);
        return rows[0] ? String(rows[0].saldo) : null;
    },

    async inserirDepositoExecutado({ usuarioId, valor, txid }, conn) {
        const r = await run(
            `INSERT INTO depositos (usuario_id, valor_deposito, txid, status_deposito, motivo)
             VALUES (?, ?, ?, 'Executado', 'Pix Automático')`,
            [usuarioId, valor, txid], conn
        );
        return r.insertId;
    },

    async inserirTaxaLulu({ usuarioId, depositoId, valorTaxa }, conn) {
        await run(
            `INSERT INTO lulu_taxas (usuario_id, cobranca_cartao_id, deposito_id, tipo, valor_taxa)
             VALUES (?, NULL, ?, 'pix_automatico', ?)`,
            [usuarioId, depositoId, valorTaxa], conn
        );
    },

    async marcarCobrancaLiquidada(id, { depositoId, endToEnd, statusEfi, tentativas }, conn) {
        const r = await run(
            `UPDATE pix_automatico_cobrancas
             SET status = 'LIQUIDADA', deposito_id = ?, creditado_em = NOW(),
                 end_to_end_id = COALESCE(?, end_to_end_id), status_efi = COALESCE(?, status_efi),
                 tentativas = COALESCE(?, tentativas), motivo = NULL
             WHERE id = ? AND status <> 'LIQUIDADA'`,
            [depositoId, endToEnd, statusEfi, tentativas, id], conn
        );
        return r.affectedRows === 1;
    },

    // ─── Painel / monitoria ─────────────────────────────────────────────────
    async resumo() {
        const [recs, cobrs, lucros, erros24h, atrasadas, ultimasRotinas] = await Promise.all([
            run('SELECT status, COUNT(*) AS total FROM pix_automatico_recorrencias GROUP BY status'),
            run(`SELECT status, COUNT(*) AS total, COALESCE(SUM(valor),0) AS valor
                 FROM pix_automatico_cobrancas WHERE criado_em >= DATE_SUB(NOW(), INTERVAL 90 DAY) GROUP BY status`),
            run(`SELECT COALESCE(SUM(valor_taxa),0) AS taxa, COALESCE(SUM(valor_recuperado),0) AS recuperado
                 FROM lulu_taxas WHERE tipo = 'pix_automatico'`),
            run(`SELECT COUNT(*) AS total FROM pix_automatico_eventos WHERE nivel = 'error' AND criado_em >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`),
            run(`SELECT COUNT(*) AS total FROM pix_automatico_cobrancas
                 WHERE status IN ('CRIANDO','ATIVA') AND data_vencimento < DATE_SUB(CURDATE(), INTERVAL 8 DAY)`),
            run(`SELECT tipo, MAX(criado_em) AS ultima FROM pix_automatico_eventos
                 WHERE tipo IN ('cron_criar_cobrancas_fim','cron_sincronizar_fim','webhook_recebido') GROUP BY tipo`),
        ]);
        return { recorrencias: recs, cobrancas: cobrs, lulu: lucros[0], erros_24h: Number(erros24h[0].total), cobrancas_atrasadas: Number(atrasadas[0].total), ultimas: ultimasRotinas };
    },

    async listarRecorrenciasAdmin(limite = 200) {
        return run(
            `SELECT r.id, r.usuario_id, u.apelido, r.objetivo_id, od.objetivo_descricao, r.dia_pagamento, r.status, r.motivo_status,
                    r.valor_referencia, r.data_inicial, r.autorizada_em, r.criado_em
             FROM pix_automatico_recorrencias r
             LEFT JOIN users u ON u.usuario_id = r.usuario_id
             LEFT JOIN objetivos_descricao od ON od.objetivo_id = r.objetivo_id
             ORDER BY r.id DESC LIMIT ?`, [limite]
        );
    },

    async listarCobrancasAdmin(limite = 200) {
        return run(
            `SELECT c.id, c.recorrencia_id, c.usuario_id, c.objetivo_id, c.ciclo, c.valor, c.data_vencimento, c.status, c.status_efi,
                    c.tentativas, c.motivo, c.creditado_em, c.criado_em
             FROM pix_automatico_cobrancas c ORDER BY c.id DESC LIMIT ?`, [limite]
        );
    },

    async listarEventosAdmin({ nivel = null, limite = 300 } = {}) {
        const where = nivel ? 'WHERE nivel = ?' : '';
        return run(
            `SELECT id, criado_em, recorrencia_id, cobranca_id, usuario_id, origem, tipo, nivel, detalhe
             FROM pix_automatico_eventos ${where} ORDER BY id DESC LIMIT ?`,
            nivel ? [nivel, limite] : [limite]
        );
    },
};

module.exports = PixAutomaticoModel;
