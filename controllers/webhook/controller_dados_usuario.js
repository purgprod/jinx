const DadosUsuarioModel = require('../../models/webhook/model_dados_usuario');
const ErrosTicketsModel = require('../../models/erros/model_erros_tickets');
const { buscarImpacto } = require('../../errors/businessCatalog');
const { resumirReplay } = require('../../services/replay_resumo');
const logger = require('../../logger');

// Problemas (tickets de erro) em aberto que esse usuário teve, cada um com o
// passo a passo do que ele tentou fazer — a Nami usa isso no atendimento
// pra entender a reclamação sem precisar perguntar tudo de novo. Falha aqui
// nunca derruba o resto do contexto do usuário.
async function buscarProblemasAbertos(usuarioId) {
    try {
        const linhas = await ErrosTicketsModel.buscarTicketsAbertosPorUsuario(usuarioId);
        // Vem uma linha por ocorrência (mais recente primeiro) — fica só com a
        // mais recente de cada ticket, e no máximo 3 tickets.
        const porTicket = new Map();
        for (const l of linhas) if (!porTicket.has(l.id)) porTicket.set(l.id, l);

        const problemas = [];
        for (const t of [...porTicket.values()].slice(0, 3)) {
            const eventos = await ErrosTicketsModel.buscarReplayDaOcorrencia({
                usuario_id: usuarioId,
                criado_em:  t.ultima_ocorrencia_do_usuario_em,
            });
            problemas.push({
                ticket_id:     t.id,
                ocorreu_em:    t.ultima_ocorrencia_do_usuario_em,
                operacao:      buscarImpacto(t.rota).operacao,
                o_que_tentou:  resumirReplay(eventos),
            });
        }
        return problemas;
    } catch (err) {
        logger.warn(`[Webhook] Falha ao montar problemas abertos usuario_id=${usuarioId}:`, err.message);
        return [];
    }
}

const DadosUsuarioController = {
    async get(req, res) {
        const usuario_id = parseInt(req.params.usuario_id);
        if (!usuario_id || usuario_id <= 0) {
            return res.status(400).json({ error: 'usuario_id inválido.' });
        }

        try {
            const [base, objetivosRows, tokens, depositos, saques, rendimentosMensais, problemasAbertos] = await Promise.all([
                DadosUsuarioModel.buscarBase(usuario_id),
                DadosUsuarioModel.buscarObjetivos(usuario_id),
                DadosUsuarioModel.buscarTokens(usuario_id),
                DadosUsuarioModel.buscarDepositos(usuario_id),
                DadosUsuarioModel.buscarSaques(usuario_id),
                DadosUsuarioModel.buscarRendimentosMensais(usuario_id),
                buscarProblemasAbertos(usuario_id),
            ]);

            if (!base) {
                return res.status(404).json({ error: 'Usuário não encontrado.' });
            }

            // Agrupa metas por objetivo
            const objetivosMap = new Map();
            for (const row of objetivosRows) {
                if (!objetivosMap.has(row.objetivo_id)) {
                    objetivosMap.set(row.objetivo_id, {
                        objetivo_descricao:   row.objetivo_descricao,
                        primeiro_aporte_feito: row.primeiro_aporte_feito,
                        metas: [],
                    });
                }
                if (row.objetivo_investir !== null) {
                    objetivosMap.get(row.objetivo_id).metas.push({
                        objetivo_investir: parseFloat(row.objetivo_investir),
                        data_limite:       row.data_limite,
                        objetivo_completo: row.objetivo_completo,
                        saldo_alocado:     parseFloat(row.saldo_alocado),
                    });
                }
            }

            res.json({
                usuario: {
                    apelido:      base.apelido,
                    cpf:          base.cpf,
                    celular:      base.celular,
                    pix_cpf:      base.pix_cpf,
                    pix_celular:  base.pix_celular,
                    pix_email:    base.pix_email,
                    pix_chave:    base.pix_chave,
                    nami_ativo:   base.nami_ativo,
                    saldo:        parseFloat(base.saldo   ?? 0),
                    investido:    parseFloat(base.investido ?? 0),
                    pontos:       base.pontos   ?? 0,
                    liga:         base.liga,
                    posicao:      base.posicao  ?? null,
                },
                objetivos: [...objetivosMap.values()],
                tokens: tokens.map(t => ({
                    token_id:          t.token_id,
                    quantidade_tokens: t.quantidade_tokens,
                    rendimento_token:  parseFloat(t.rendimento_token),
                    razao_social:      t.razao_social,
                    vencimento:        t.vencimento,
                    valor_token:       parseFloat(t.valor_token),
                    risco:             t.risco,
                })),
                depositos: depositos.map(d => ({
                    data_criacao:    d.data_criacao,
                    valor_deposito:  parseFloat(d.valor_deposito),
                    status_deposito: d.status_deposito,
                    motivo:          d.motivo,
                })),
                saques: saques.map(s => ({
                    data_criacao: s.data_criacao,
                    valor_saque:  parseFloat(s.valor_saque),
                    chave_pix:    s.chave_pix,
                    status_saque: s.status_saque,
                    motivo:       s.motivo,
                })),
                rendimentos_mensais: rendimentosMensais.map(r => ({
                    mes:               r.mes,
                    rendimento_mensal: parseFloat(r.rendimento_mensal),
                })),
                problemas_abertos: problemasAbertos,
            });

        } catch (error) {
            logger.error(`[Webhook] Erro ao buscar dados usuario_id=${usuario_id}:`, error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },
};

module.exports = DadosUsuarioController;
