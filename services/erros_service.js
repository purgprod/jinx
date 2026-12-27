// services/erros_service.js
// Engine central do sistema de tickets de erro — agrupa erros inesperados
// (5xx, falha de rede, crash de tela) pela mesma "assinatura", cria um
// ticket novo só na primeira ocorrência de cada assinatura, e nas seguintes
// só registra mais uma ocorrência vinculada ao ticket já aberto.
//
// NÃO cobre erro de validação/negócio (senha errada, CPF inválido) — quem
// decide o que chega aqui é o chamador (middleware/errorAlert.js pros erros
// de backend, controller_erros.js pro que só acontece no frontend).

'use strict';

const axios = require('axios');
const logger = require('../logger');
const ErrosTicketsModel = require('../models/erros/model_erros_tickets');
const { buscarImpacto }  = require('../errors/businessCatalog');
const { resumirReplay }  = require('./replay_resumo');

const N8N_WEBHOOK = 'https://n8n-n8n.rqkx8g.easypanel.host/webhook/nami-erro-analise';

// Normaliza números na mensagem antes de assinar — sem isso, o MESMO erro
// fragmenta em vários tickets diferentes só porque o valor/id embutido na
// mensagem muda a cada ocorrência (ex: "saldo do usuário 123" vs "usuário
// 456" — mesmo bug, dado diferente — cada um abriria ticket novo e
// reavisaria o n8n). De propósito NÃO mexe em texto entre aspas — geralmente
// indica uma propriedade/campo específico do código, e generalizar demais
// aí arrisca juntar bugs DIFERENTES (propriedades diferentes) no mesmo
// ticket.
function normalizarMensagem(mensagem) {
    return (mensagem || '').replace(/\d+/g, '#').trim();
}

// Mesma chave que o cooldown de notificarErro já usava antes desse sistema
// existir (ver git blame de middleware/errorAlert.js) — mantém consistência
// com o agrupamento que já rodava informalmente em produção.
function montarAssinatura(mensagemErro, rota) {
    return normalizarMensagem(mensagemErro).substring(0, 80) + '|' + (rota || '');
}

/**
 * Registra uma ocorrência de erro inesperado, agrupando pela assinatura.
 *
 * @param {object} params
 * @param {string} params.mensagemErro
 * @param {string} params.rota            - rota HTTP, ou nome da tela (erro só de frontend)
 * @param {number|null} params.usuarioId
 * @param {object} [params.contexto]      - livre: plataforma, stack, request_body etc.
 * @param {string} [params.stackTrace]    - só usado no payload pro n8n, não persistido em coluna própria (vai dentro de contexto se quiser manter)
 * @returns {{ ticketId: number, ticketNovo: boolean }}
 */
async function registrarErro({ mensagemErro, rota, usuarioId = null, contexto = null, stackTrace = null, operacao = null, impacto = null }) {
    const assinatura = montarAssinatura(mensagemErro, rota);

    let ticketNovo = false;
    let ticketId;

    const existente = await ErrosTicketsModel.buscarTicketAbertoPorAssinatura(assinatura);
    if (existente) {
        ticketId = existente.id;
    } else {
        ticketId = await ErrosTicketsModel.criarTicket(assinatura);
        ticketNovo = true;
    }

    await ErrosTicketsModel.registrarOcorrencia({
        ticketId,
        usuarioId,
        rota,
        mensagemErro,
        contexto: contexto ? JSON.stringify(contexto) : null,
    });

    // Enriquece com contexto de negócio se não foi fornecido pelo chamador
    const contextNegocio = buscarImpacto(rota);
    const operacaoFinal = operacao || contextNegocio.operacao;
    const impactoFinal  = impacto  || contextNegocio.impacto;

    // Só notifica o n8n na PRIMEIRA ocorrência de cada ticket — antes disso
    // era um cooldown de 5 min em memória (perdido a cada restart, sem
    // agrupamento real); agora o próprio ticket aberto já evita floodar o
    // n8n com o mesmo problema repetido, de forma persistente.
    if (ticketNovo) {
        // Passo a passo do que o usuário fez até o erro (ver
        // ErrosTicketsModel.buscarReplayDaOcorrencia) — compacto, só pra
        // análise entender o caminho; o replay completo fica no painel.
        // A requisição que falhou em si ainda não está aqui (o recorder grava
        // depois da resposta) — já vai em route/request_body abaixo.
        let replay = [];
        let replayResumo = [];
        if (usuarioId) {
            try {
                const eventos = await ErrosTicketsModel.buscarReplayDaOcorrencia({ usuario_id: usuarioId, criado_em: new Date() });
                replayResumo = resumirReplay(eventos);
                replay = eventos.slice(-20).map((e) => ({
                    em:     e.criado_em,
                    metodo: e.metodo,
                    rota:   e.rota,
                    status: e.status_code,
                    body:   e.body_request ? String(e.body_request).substring(0, 300) : null,
                }));
            } catch (err) {
                logger.warn('[ErrosService] Falha ao montar replay pro n8n:', err.message);
            }
        }

        try {
            await axios.post(N8N_WEBHOOK, {
                usuario_id:    usuarioId,
                replay,
                replay_resumo: replayResumo,
                ticket_id:     ticketId,
                error_message: mensagemErro,
                stack_trace:   stackTrace || '(sem stack — consultar logs)',
                route:         rota || '',
                request_body:  contexto ? JSON.stringify(contexto) : '{}',
                timestamp:     new Date().toISOString(),
                operacao:      operacaoFinal,
                impacto:       impactoFinal,
            }, { timeout: 5000 });
        } catch (err) {
            logger.warn('[ErrosService] Falha ao notificar n8n:', err.message);
        }
    }

    return { ticketId, ticketNovo, operacao: operacaoFinal, impacto: impactoFinal };
}

/**
 * Marca um ticket como resolvido e avisa (via push) todo usuário que teve
 * aquele erro e ainda não foi notificado. Chamado pelo endpoint que o n8n
 * usa quando decide/confirma que o problema foi corrigido.
 */
async function resolverTicketENotificar(ticketId, solucaoTexto) {
    const { enviarPushTemplate } = require('./push_service');

    await ErrosTicketsModel.resolverTicket(ticketId, solucaoTexto);

    const usuarioIds = await ErrosTicketsModel.buscarUsuariosNaoNotificados(ticketId);
    let notificados = 0;
    for (const usuarioId of usuarioIds) {
        try {
            await enviarPushTemplate(
                'erro_resolvido',
                { ticket_id: ticketId, solucao: solucaoTexto },
                { usuario_id: usuarioId }
            );
            await ErrosTicketsModel.marcarNotificado(ticketId, usuarioId);
            notificados++;
        } catch (err) {
            // Um push falhando não pode impedir os outros usuários de serem avisados.
            logger.error('[ErrosService] Falha ao notificar usuário sobre ticket resolvido', {
                ticketId, usuarioId, erro: err.message,
            });
        }
    }

    return { totalUsuarios: usuarioIds.length, notificados };
}

module.exports = { registrarErro, resolverTicketENotificar, montarAssinatura };
