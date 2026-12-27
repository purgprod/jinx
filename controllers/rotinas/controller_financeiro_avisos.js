// controllers/rotinas/controller_financeiro_avisos.js
// Busca os avisos pendentes do módulo Financeiro na Sona (conta vencendo,
// atrasada, caixa ficando negativo, orçamento estourando, resumo da semana,
// fechamento do mês...) pra cada usuário com o módulo habilitado, e manda
// cada um como push. Chamado de hora em hora pelo cron (ver cron.js).
//
// GET /avisos da Sona já marca os avisos retornados como entregues (padrão,
// sem precisar passar marcar=0) — então não precisa controlar "já mandei
// esse" por aqui: cada busca só traz o que ainda não foi entregue.

const UsersHabilitarFinanceiroModel = require('../../models/usuarios/model_habilitar_financeiro_usuarios');
const { chamarSona } = require('../../services/sona_financeiro_service');
const { enviarPush } = require('../../services/push_service');
const logger = require('../../logger');

// Push só leva o BÁSICO do Financeiro. Os avisos da Sona são escritos pra
// conversa (várias linhas, *negrito*, fluxo do mês, perguntas como "caiu o
// salário?") e no push ficavam longos demais e sem como responder.
//   - texto: conta vencendo/atrasada — curto e acionável, vai o texto da Sona
//   - fixo:  resumos — só avisa que está pronto, o detalhe fica na tela
//   - resto (caixa, volta, entrada, orçamento, plano, tipo novo): sem push
const PUSH_FINANCEIRO = {
    vencimento: { titulo: 'Conta vencendo', modo: 'texto' },
    atraso:     { titulo: 'Conta atrasada', modo: 'texto' },
    semana:     { titulo: 'Resumo da semana', modo: 'fixo', corpo: 'Seu resumo financeiro da semana está pronto. Toque para ver.' },
    mes:        { titulo: 'Fechamento do mês', modo: 'fixo', corpo: 'O fechamento do seu mês está pronto. Toque para ver.' },
};
const LIMITE_CORPO = 140;

/** Título e corpo do push de um aviso da Sona, ou null se não vira push. */
function montarPushFinanceiro(aviso) {
    const regra = PUSH_FINANCEIRO[aviso?.tipo];
    if (!regra) return null;
    if (regra.modo === 'fixo') return { titulo: regra.titulo, corpo: regra.corpo };
    const limpo = String(aviso.texto || '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
    if (!limpo) return null;
    const corpo = limpo.length > LIMITE_CORPO ? limpo.slice(0, LIMITE_CORPO - 1).trimEnd() + '…' : limpo;
    return { titulo: regra.titulo, corpo };
}

const FinanceiroAvisosController = {
    async executar(_req, res) {
        let usuarioIds;
        try {
            usuarioIds = await UsersHabilitarFinanceiroModel.listarUsuariosHabilitados();
        } catch (error) {
            logger.error('[Financeiro] Erro ao listar usuários habilitados para buscar avisos:', { message: error.message });
            return res.status(500).json({ error: 'Erro ao listar usuários habilitados.' });
        }

        let enviados = 0;
        let erros = 0;
        let ignorados = 0;

        for (const usuarioId of usuarioIds) {
            try {
                const { data } = await chamarSona('get', '/avisos', { params: { usuario_id: usuarioId } });
                const avisos = data?.avisos ?? [];
                for (const aviso of avisos) {
                    const push = montarPushFinanceiro(aviso);
                    if (!push) { ignorados++; continue; }
                    await enviarPush(usuarioId, push.titulo, push.corpo, { tipo: `financeiro_${aviso.tipo}`, screen: 'Financeiro' });
                    enviados++;
                }
            } catch (error) {
                erros++;
                logger.error(`[Financeiro] Erro ao buscar/enviar avisos. usuario_id=${usuarioId}`, { message: error.message });
            }
        }

        logger.info(`[Financeiro] Avisos concluído — usuarios=${usuarioIds.length}, enviados=${enviados}, sem_push=${ignorados}, erros=${erros}`);
        res.json({ usuarios: usuarioIds.length, enviados, ignorados, erros });
    },
};

module.exports = FinanceiroAvisosController;
module.exports.montarPushFinanceiro = montarPushFinanceiro;
