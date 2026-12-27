const cron = require('node-cron');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const logger = require('../../logger');
const dbPool = require('../../database/database_purg');
const ConvitesModel = require('../../models/familia/model_convites');
const ConvitesGuardiaoModel = require('../../models/familia/model_convites_guardiao');
const RelacionamentosModel = require('../../models/familia/model_relacionamentos');
const PermissoesModel = require('../../models/familia/model_permissoes');
const EventosModel = require('../../models/eventos/model_eventos');
const ErrosTicketsModel = require('../../models/erros/model_erros_tickets');

const BASE_URL = 'http://localhost:3000';

// Momento em que os cron.schedule deste processo foram registrados — o
// catch-up de startup (startup_catchup.js) usa isso pra saber se o horário
// de uma rotina já tinha passado quando o processo subiu (cron dela não vai
// mais disparar hoje -> catch-up roda) ou não (cron vai disparar sozinho ->
// catch-up NÃO pode rodar, senão executaria duas vezes).
const CRON_REGISTRADO_EM = new Date();

// Tolerância de atraso do node-cron. O padrão do node-cron 4 é 1 SEGUNDO:
// se o timer acorda mais tarde que isso, a execução é descartada como
// "perdida" (só um aviso no log). Em 23-24/10/2026 a VM reiniciou, o Jinx
// subiu antes do NTP acertar o relógio (que andou 11s), e TODA rotina de
// horário fixo da madrugada disparou 11s atrasada e foi descartada — sem
// rendimento, sem compra de pins, sem cobrança do PIX automático. 10 minutos
// cobre qualquer desvio de relógio/VM sem risco de rodar duas vezes (o
// node-cron executa cada horário uma única vez, só deixa de descartar).
const TOLERANCIA_ATRASO_MS = 10 * 60 * 1000;

// Se mesmo com a tolerância um horário for perdido, avisa no Telegram — antes
// isso só aparecia no log e ninguém via. A rede de segurança horária
// (verificacaoPeriodica em startup_catchup.js) roda o que ficou pendente.
function agendar(expressao, tarefa) {
    const agendada = cron.schedule(expressao, tarefa, { missedExecutionTolerance: TOLERANCIA_ATRASO_MS });
    agendada.on('execution:missed', (ctx) => {
        const quando = ctx?.date ? new Date(ctx.date).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '?';
        logger.error(`[Cron] Execução PERDIDA da rotina agendada "${expressao}" (horário ${quando})`);
        require('../../services/infra_alerta_service').enviarAlertaInfra(
            `🟠 *Rotina agendada não disparou*\nAgendamento \`${expressao}\` de ${quando} foi perdido pelo agendador. A verificação de hora em hora vai rodar o que for da cadeia diária; outras rotinas rodam no próximo horário.`
        );
    });
    return agendada;
}

// true enquanto a cadeia das 00:01 está rodando — a verificação horária não
// pode iniciar um catch-up em paralelo (executaria rotinas duas vezes).
let cadeiaEmExecucao = false;

// Executa uma rotina e atualiza seu status de manutenção.
// Erros são capturados internamente — a cadeia sequencial nunca é interrompida.
// Retorna true se a rotina respondeu sucesso, false se falhou — o catch-up
// (startup_catchup.js) usa isso no resumo do Telegram. Antes não retornava
// nada e o resumo contava toda rotina como falha (alerta falso em 24/10/2026).
async function executarRotina({ id, nome, method, url }) {
    logger.info(`Iniciando execução: ${nome}`);
    try {
        const mainResponse = await axios[method](url);
        logger.info(`Execução concluída: ${nome}. Resposta: ${mainResponse.data.message}`);

        const sucesso = mainResponse.data.message === 'Rotinas executadas com sucesso';
        if (sucesso) {
            const r = await axios.post(`${BASE_URL}/api/rotinas/${id}/manutencao-status-execucao-sucesso`);
            logger.info(`Status de execução alterado para Sucesso: ${nome}. Resposta: ${r.data.message}`);
        } else {
            const r = await axios.put(`${BASE_URL}/api/rotinas/${id}/manutencao-status-execucao-falha`);
            logger.info(`Status de execução alterado para Falha: ${nome}. Resposta: ${r.data.message}`);
        }

        const r = await axios.put(`${BASE_URL}/api/rotinas/${id}/manutencao-atualizar-ultima-execucao`);
        logger.info(`Última execução atualizada: ${nome}. Resposta: ${r.data.message}`);
        return sucesso;
    } catch (error) {
        logger.error(`Erro ao executar rotina ${nome} (id: ${id}):`, { message: error.message, stack: error.stack });
        return false;
    }
}

// Ordem de execução definida pelo horário original de cada rotina (crescente).
const ROTINAS_SEQUENCIAIS = [
    { id: 1,  nome: '[Manutenção] Histórico de free float dos Pins',            method: 'post', url: `${BASE_URL}/api/rotinas/tokens-historico-free-float` },
    { id: 3,  nome: '[Manutenção] Checagem de Pins em modo sinistro',           method: 'put',  url: `${BASE_URL}/api/rotinas/checagem-pins-sinistro` },
    { id: 4,  nome: '[Manutenção] Checagem de Resultados Financeiros vencidos', method: 'put',  url: `${BASE_URL}/api/rotinas/manutencao-inativar-resultado-financeiro-vencido` },
    { id: 5,  nome: '[Poppy] Recompra de Pins em modo sinistro',                method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-recompra-pins-sinistro` },
    { id: 6,  nome: '[Poppy] Recompra de Pins vencidos',                        method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-recompra-pins-vencidos` },
    { id: 12, nome: '[Poppy] Atualizar rendimento diário dos Pins de Emblema',  method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-pagamento-emblema-diario` },
    { id: 7,  nome: '[Poppy] Pagamento dos rendimentos diário',                 method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-pagamento-rendimento-diario` },
    { id: 8,  nome: '[Poppy] Pagamento das assinaturas diário',                 method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-pagamento-assinatura-diario` },
    { id: 15, nome: '[Lulu] Amortização diária de taxa de cartão',             method: 'put',  url: `${BASE_URL}/api/rotinas/lulu-amortizacao-diaria` },
    { id: 16, nome: '[Lulu] Snapshot diário do painel',                        method: 'put',  url: `${BASE_URL}/api/rotinas/lulu-snapshot-diario` },
    { id: 2,  nome: '[Manutenção] Histórico do valor investido e rendimentos',  method: 'post', url: `${BASE_URL}/api/rotinas/investimento-rendimento-historico` },
    { id: 9,  nome: '[Manutenção] Atualizar a liga dos usuários',               method: 'put',  url: `${BASE_URL}/api/rotinas/manutencao-liga-usuarios` },
    { id: 10, nome: '[Manutenção] Atualizar o sinistro dos usuários',           method: 'put',  url: `${BASE_URL}/api/rotinas/manutencao-sinistro-usuarios` },
    { id: 11, nome: '[Poppy] Compra diária de Pins',                            method: 'put',  url: `${BASE_URL}/api/rotinas/poppy-compra-diaria-pins` },
    { id: 13, nome: '[Manutenção] Histórico dos planos dos usuários',           method: 'post', url: `${BASE_URL}/api/rotinas/manutencao-planos-assinaturas-historico` },
];

// id 18 ('[Depositos] Cancelar PIX expirados') NÃO fica nessa cadeia — ver
// bloco próprio mais abaixo ("ROTINA FREQUENTE"). Motivo: a regra é cancelar
// PIX parado há mais de 60 MINUTOS (model_deposito_buscar_expirados.js), mas
// rodando só 1x/dia junto com essa cadeia (00:01), um depósito criado logo
// depois desse horário ficava "pendente" por até quase 24h em vez dos ~60-70
// minutos esperados — bug real encontrado em produção (depósito de usuário
// real preso por 8h+).

//----------------------------------------------
// CADEIA SEQUENCIAL — dispara às 00:01, cada rotina inicia somente após a anterior concluir
//----------------------------------------------
agendar('01 00 * * *', async () => {
    cadeiaEmExecucao = true;
    try {
        logger.info('Iniciando cadeia de rotinas sequenciais');
        for (const rotina of ROTINAS_SEQUENCIAIS) {
            await executarRotina(rotina);
        }
        logger.info('Cadeia de rotinas sequenciais concluída');
    } finally {
        cadeiaEmExecucao = false;
    }
});

//----------------------------------------------
// ROTINA INDEPENDENTE — executa no próprio horário sem depender da cadeia
//----------------------------------------------

// Atualizar o status_execucao de todas as rotinas para Pendente às 23:58 todos os dias
agendar('58 23 * * *', async () => {
    logger.info('Iniciando execução: [Manutenção] Atualizar o status execução para Pendente');
    try {
        const mainResponse = await axios.get(`${BASE_URL}/api/rotinas/manutencao-update-status-execucao-pendente`);
        logger.info(`Execução concluída: [Manutenção] Atualizar o status execução para Pendente. Resposta: ${mainResponse.data.message}`);

        if (mainResponse.data.message === 'Rotinas executadas com sucesso') {
            const r = await axios.post(`${BASE_URL}/api/rotinas/14/manutencao-status-execucao-sucesso`);
            logger.info(`Status de execução alterado para Sucesso. Resposta: ${r.data.message}`);
        } else {
            const r = await axios.put(`${BASE_URL}/api/rotinas/14/manutencao-status-execucao-falha`);
            logger.info(`Status de execução alterado para Falha. Resposta: ${r.data.message}`);
        }

        const r = await axios.put(`${BASE_URL}/api/rotinas/14/manutencao-atualizar-ultima-execucao`);
        logger.info(`Última execução atualizada. Resposta: ${r.data.message}`);
    } catch (error) {
        logger.error('[Manutenção] - Erro ao executar rotina manutencao-update-status-execucao-pendente (23:58)', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// ROTINA FREQUENTE — a cada 10 minutos
// Cancela PIX parado em "Processando" há mais de 60 minutos. Precisa ser
// frequente pra a expiração de 60 min valer de verdade (ver comentário
// acima, em ROTINAS_SEQUENCIAIS) — o lock é por endpoint
// (routes/route_rotinas.js), então rodar isso a cada 10 min não interfere
// em nenhuma outra rotina.
//----------------------------------------------
agendar('*/10 * * * *', async () => {
    await executarRotina({ id: 18, nome: '[Depositos] Cancelar PIX expirados', method: 'post', url: `${BASE_URL}/api/rotinas/cancelar-depositos-expirados` });
});

//----------------------------------------------
// PIX AUTOMÁTICO (Efí)
// 07:30 diário — cria as cobranças que entraram na janela de 10 a 2 dias
//   antes do vencimento (regra do Banco Central).
// A cada 30 min — rede de segurança: reconsulta recorrências/cobranças caso
//   algum webhook da Efí se perca (o crédito é idempotente).
// Ambas são no-op enquanto PIX_AUTOMATICO_ATIVO != 'true'.
//----------------------------------------------
agendar('30 07 * * *', async () => {
    await executarRotina({ id: 19, nome: '[PixAuto] Criar cobranças do dia', method: 'post', url: `${BASE_URL}/api/rotinas/pix-automatico-criar-cobrancas` });
});
agendar('5,35 * * * *', async () => {
    await executarRotina({ id: 20, nome: '[PixAuto] Sincronizar recorrências e cobranças', method: 'post', url: `${BASE_URL}/api/rotinas/pix-automatico-sincronizar` });
});

//----------------------------------------------
// ROTINA MENSAL — dia 25 de cada mês às 07:00
// Cobra no cartão de crédito o valor total das metas ativas de cada usuário
//----------------------------------------------
agendar('00 07 25 * *', async () => {
    logger.info('Iniciando rotina mensal: [Poppy] Cobrança das metas — Cartão de Crédito');
    try {
        const r = await axios.put(`${BASE_URL}/api/rotinas/poppy-cobranca-metas-cartao`);
        logger.info(`Rotina mensal concluída. Resposta: ${r.data.message}`);
    } catch (error) {
        logger.error('[Poppy] Erro na rotina mensal de cobrança de cartão:', { message: error.message });
    }
});

//----------------------------------------------
// ROTINA DIÁRIA — todos os dias às 08:00
// Avisa quem AINDA NÃO mandou a primeira mensagem pro Nami no WhatsApp: 1
// dia após o cadastro, e dali em diante todo dia 5 e 15 do mês — repete
// enquanto a pessoa não contatar (para sozinho assim que ela manda a
// primeira mensagem, marcado em controller_nami.js/logMensagem). É só um
// PUSH (nunca manda WhatsApp de verdade): de propósito, é o USUÁRIO quem
// manda a primeira mensagem pro Nami ao tocar, o app só abre o WhatsApp com
// o texto já pronto.
//----------------------------------------------
agendar('00 08 * * *', async () => {
    logger.info('Iniciando rotina diária: [Nami] Lembrete de WhatsApp (1 dia após cadastro)');
    try {
        const r = await axios.post(`${BASE_URL}/api/rotinas/lembrete-whatsapp`);
        logger.info(`Rotina diária concluída — enviados=${r.data.enviados}, ignorados=${r.data.ignorados}`);
    } catch (error) {
        logger.error('[Nami] Erro na rotina diária de lembrete de WhatsApp (08:00):', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// LEMBRETE DE SAQUE PENDENTE — de hora em hora, no minuto 15. Lembra no
// Telegram todo saque que ainda está "Processando" (Efí falhou ao enviar o
// Pix, ou a baixa manual ainda não foi feita) até o admin confirmar via
// controller_saque_executar.js.
//----------------------------------------------
agendar('15 * * * *', async () => {
    try {
        const r = await axios.post(`${BASE_URL}/api/rotinas/lembrete-saque-pendente`);
        logger.info(`[SaqueLembrete] Rotina concluída — enviados=${r.data.enviados}`);
    } catch (error) {
        logger.error('[SaqueLembrete] Erro na rotina de lembrete de saque pendente:', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// FINANCEIRO (Sona) — AVISOS — de hora em hora, no minuto 25. Busca GET
// /avisos de cada usuário com o módulo habilitado (conta vencendo,
// atrasada, caixa ficando negativo, orçamento estourando, resumo da
// semana às segundas, fechamento do mês no dia 1) e manda cada um como
// push. A Sona marca como entregue ao buscar, então não repete.
// Só das 08h às 21h: o que a Sona gerar de madrugada (vencimento, dia 1)
// sai às 08:25, em vez de virar push no meio da noite.
//----------------------------------------------
agendar('25 8-21 * * *', async () => {
    try {
        const r = await axios.post(`${BASE_URL}/api/rotinas/financeiro-avisos`);
        logger.info(`[Financeiro] Rotina de avisos concluída — usuarios=${r.data.usuarios}, enviados=${r.data.enviados}, erros=${r.data.erros}`);
    } catch (error) {
        logger.error('[Financeiro] Erro na rotina de avisos:', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// ROTINA MENSAL RECORRENTE — todo dia 1, 15 e 25 de cada mês, às 09:00
// LEMBRETE de metas do mês ainda NÃO vencidas — nunca dispara depois que a
// meta já venceu; a partir daí quem assume é a rotina de meta_vencida,
// abaixo.
//----------------------------------------------
agendar('00 09 1,15,25 * *', async () => {
    logger.info('Iniciando rotina: [Nami] Metas mensais incompletas (lembrete antes do vencimento, dia 1/15/25)');
    try {
        const r = await axios.post(`${BASE_URL}/api/rotinas/nami-meta-mensal-incompleta`);
        logger.info(`Rotina concluída — enfileirados=${r.data.enfileirados}, ignorados=${r.data.ignorados}`);
    } catch (error) {
        logger.error('[Nami] Erro na rotina de metas incompletas (dia 1/15/25):', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// ROTINA MENSAL RECORRENTE — todo dia 11 e dia 25 de cada mês, às 10:00
// Notifica usuários com meta(s) já vencida(s) e ainda incompleta(s) — dispara
// de novo em toda ocorrência (11 e 25) enquanto a pessoa não resolver
// (diluir/pagar/editar), não só uma vez. O aviso dentro do app não acumula:
// cada notificação nova marca a anterior do mesmo tipo como vista.
//----------------------------------------------
agendar('00 10 11,25 * *', async () => {
    logger.info('Iniciando rotina: [Nami] Metas vencidas (dia 11/25)');
    try {
        const r = await axios.post(`${BASE_URL}/api/rotinas/nami-meta-vencida`);
        logger.info(`Rotina concluída — enfileirados=${r.data.enfileirados}`);
    } catch (error) {
        logger.error('[Nami] Erro na rotina de metas vencidas (dia 11/25):', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// ROTINA SEMANAL — todo domingo às 08:00
// Enfileira resumo semanal na fila Nami para todos os usuários ativos
//----------------------------------------------
agendar('00 08 * * 0', async () => {
    await executarRotina({ id: 17, nome: '[Nami] Resumo semanal', method: 'post', url: `${BASE_URL}/api/rotinas/nami-resumo-semanal` });
});

//----------------------------------------------
// LIMPEZA DE LOGS — diariamente às 03:00, remove arquivos com mais de 60 dias
//----------------------------------------------
agendar('00 03 * * *', async () => {
    const logDir = path.join(os.homedir(), 'dados', 'logs');
    const RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - RETENTION_MS;
    let removidos = 0;

    logger.info('[Manutenção] Iniciando limpeza de logs antigos');
    try {
        const arquivos = await fs.readdir(logDir);
        for (const arquivo of arquivos) {
            const fullPath = path.join(logDir, arquivo);
            const stat = await fs.stat(fullPath);
            if (stat.isFile() && stat.mtimeMs < cutoff) {
                await fs.unlink(fullPath);
                removidos++;
            }
        }
        logger.info(`[Manutenção] Limpeza de logs concluída — ${removidos} arquivo(s) removido(s)`);
    } catch (error) {
        logger.error('[Manutenção] Erro na limpeza de logs:', { message: error.message });
    }
});

//----------------------------------------------
// LIMPEZA DE REPLAY — diariamente às 03:05, mantém só os últimos 7 dias de
// replay_eventos (ver middleware/replay_recorder.js e item 4 do backlog —
// clonar usuário real pra reproduzir bug em ambiente sandbox). EXCEÇÃO:
// evento que faz parte do replay de um ticket de erro (janela em volta de
// uma ocorrência, ver models/erros/model_erros_tickets.js) fica guardado
// enquanto o ticket estiver aberto, e mais 30 dias depois de resolvido.
//----------------------------------------------
agendar('05 03 * * *', async () => {
    const T = ErrosTicketsModel;
    try {
        const [resultado] = await dbPool.promise().execute(
            `DELETE FROM replay_eventos
             WHERE criado_em < NOW() - INTERVAL 7 DAY
               AND NOT EXISTS (
                   SELECT 1
                   FROM erros_ocorrencias o
                   INNER JOIN erros_tickets t ON t.id = o.ticket_id
                   WHERE o.usuario_id = replay_eventos.usuario_id
                     AND replay_eventos.criado_em BETWEEN o.criado_em - INTERVAL ${T.REPLAY_JANELA_ANTES_MIN} MINUTE
                                                      AND o.criado_em + INTERVAL ${T.REPLAY_JANELA_DEPOIS_MIN} MINUTE
                     AND (t.status = 'aberto' OR t.resolvido_em >= NOW() - INTERVAL ${T.REPLAY_RETENCAO_POS_RESOLUCAO_DIAS} DAY)
               )`
        );
        logger.info(`[Manutenção] Limpeza de replay_eventos concluída — ${resultado.affectedRows} registro(s) removido(s)`);
    } catch (error) {
        if (error.code === 'ER_NO_SUCH_TABLE') return; // migração ainda não aplicada
        logger.error('[Manutenção] Erro na limpeza de replay_eventos:', { message: error.message });
    }
});


//----------------------------------------------
// CONVITES DE FAMÍLIA — diariamente às 03:10, marca como 'expirado' os
// convites pendentes cuja data limite já passou (tutelado->guardião e
// guardião->tutelado). Mantém o status coerente com expira_em; as checagens
// de convite duplicado e de aceite já filtram por expira_em > NOW()
// independentemente disso.
//----------------------------------------------
agendar('10 03 * * *', async () => {
    logger.info('[Manutenção] Iniciando expiração de convites de família vencidos');
    try {
        const totalConvites = await ConvitesModel.expirarConvitesVencidos();
        const totalConvitesGuardiao = await ConvitesGuardiaoModel.expirarConvitesVencidos();
        logger.info(`[Manutenção] Convites de família expirados — guardiao->tutelado=${totalConvites}, tutelado->guardiao=${totalConvitesGuardiao}`);
    } catch (error) {
        logger.error('[Manutenção] Erro ao expirar convites de família:', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// MODO FAMÍLIA — TRANSIÇÃO MENOR→ADULTO — diariamente às 04:00.
// Não existe nenhum gatilho (trigger de banco ou rotina) que recalcule
// users.adulto com a passagem do tempo — só é definido no cadastro e nunca
// mais revisto. Esta rotina identifica quem completou 18 anos, atualiza a
// flag, encerra os vínculos de Modo Família (que só existem para proteger
// menores) e avisa tutelado e guardiões pelo sistema de eventos.
//----------------------------------------------
agendar('00 04 * * *', async () => {
    logger.info('[Manutenção] Iniciando checagem de transição menor→adulto');
    try {
        const [novosAdultos] = await dbPool.promise().execute(
            `SELECT usuario_id, apelido FROM users
             WHERE adulto = 0 AND data_nascimento IS NOT NULL
               AND TIMESTAMPDIFF(YEAR, data_nascimento, CURDATE()) >= 18`
        );

        for (const usuario of novosAdultos) {
            const tuteladoId = usuario.usuario_id;

            await dbPool.promise().execute(`UPDATE users SET adulto = 1 WHERE usuario_id = ?`, [tuteladoId]);

            const guardioes = await RelacionamentosModel.listarGuardioesPorTutelado(tuteladoId);
            for (const g of guardioes) {
                await RelacionamentosModel.revogar(g.id, tuteladoId);
                await EventosModel.criar({
                    tipo:       'informativo',
                    titulo:     'Dependente completou a maioridade',
                    mensagem:   `${usuario.apelido} completou 18 anos e não é mais um dependente no Modo Família — o vínculo de responsável foi encerrado automaticamente.`,
                    usuario_id: g.id,
                });
            }
            await PermissoesModel.excluir(tuteladoId);

            await EventosModel.criar({
                tipo:       'informativo',
                titulo:     'Você agora é maior de idade',
                mensagem:   'Parabéns! Você completou 18 anos. As restrições do Modo Família foram removidas e você tem acesso total à sua conta.',
                usuario_id: tuteladoId,
            });

            logger.info(`[Manutenção] Usuário ${tuteladoId} transicionou de menor para adulto — ${guardioes.length} vínculo(s) de responsável encerrado(s)`);
        }

        if (novosAdultos.length > 0) {
            logger.info(`[Manutenção] Transição menor→adulto concluída — ${novosAdultos.length} usuário(s) atualizado(s)`);
        }
    } catch (error) {
        logger.error('[Manutenção] Erro na transição menor→adulto:', { message: error.message, stack: error.stack });
    }
});

//----------------------------------------------
// REDE DE SEGURANÇA — de hora em hora, no minuto 20. Se a cadeia das 00:01
// ou a cobrança do PIX automático das 07:30 não rodaram hoje (agendador
// perdeu o horário, processo travado etc.), roda agora e avisa no Telegram.
// Minuto 20 fica longe dos horários fixos (00:01, 07:30) — a cadeia leva ~3
// min — e ela ainda confere cadeiaEmExecucao antes de agir.
//----------------------------------------------
agendar('20 * * * *', async () => {
    try {
        await require('./startup_catchup').verificacaoPeriodica();
    } catch (error) {
        logger.error('[Cron] Erro na verificação horária de rotinas:', { message: error.message });
    }
});

logger.info('Agendador iniciado com sucesso');

// Exportado só pro catch-up automático de startup (controllers/rotinas/startup_catchup.js)
// reusar a MESMA lista/lógica da cadeia das 00:01, sem duplicar nem arriscar
// as duas cópias saírem de sincronia.
module.exports = {
    executarRotina, ROTINAS_SEQUENCIAIS, BASE_URL, CRON_REGISTRADO_EM,
    cadeiaEstaEmExecucao: () => cadeiaEmExecucao,
};
