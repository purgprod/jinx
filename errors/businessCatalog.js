// Catálogo de impacto de negócio por rota.
// Cada entrada: { operacao, impacto }
// Padrão de rota: string com :param para segmentos dinâmicos.
// O matcher usa prefixo — a primeira entrada que bate vence.

const catalog = [
    // ─── App do cliente (/api/v1) — dinheiro ──────────────────────────────────
    // As rotas "-historico" precisam vir ANTES das sem sufixo (o matcher é por
    // prefixo: '/api/v1/saque' casaria com '/api/v1/saque-historico/...').
    { pattern: '/api/v1/saque-historico',      operacao: 'Histórico de saques',          impacto: 'Usuário não visualiza seus saques anteriores no app.' },
    { pattern: '/api/v1/deposito-historico',   operacao: 'Histórico de depósitos',       impacto: 'Usuário não visualiza seus depósitos anteriores no app.' },
    { pattern: '/api/v1/saque',                operacao: 'Solicitação de saque',         impacto: 'O usuário NÃO consegue pedir o saque pelo app. Dinheiro fica parado na conta até ele tentar de novo ou pedir ajuda.' },
    { pattern: '/api/v1/deposito',             operacao: 'Depósito via PIX',             impacto: 'O usuário NÃO consegue gerar o PIX para depositar. Aporte não acontece.' },
    { pattern: '/api/v1/cartao',               operacao: 'Depósito via cartão',          impacto: 'Cobrança no cartão não concluída. Aporte não acontece (verificar se houve cobrança parcial na Efí).' },
    { pattern: '/api/v1/cancelar-deposito',    operacao: 'Cancelamento de depósito',     impacto: 'Depósito pendente não cancelado. Pode continuar aparecendo como pendente para o usuário.' },
    { pattern: '/api/v1/cancelar-saque',       operacao: 'Cancelamento de saque',        impacto: 'Saque pendente não cancelado. Valor pode continuar bloqueado.' },
    { pattern: '/api/v1/edita-pix',            operacao: 'Cadastro de chave PIX',        impacto: 'Usuário não consegue cadastrar/alterar a chave PIX — e sem ela não consegue sacar.' },
    { pattern: '/api/v1/senha-negociacao',     operacao: 'Senha de negociação',          impacto: 'Usuário não consegue criar/validar a senha de negociação, que é exigida para operações financeiras.' },
    { pattern: '/api/v1/pins-usuario',         operacao: 'Pins do usuário',              impacto: 'Usuário não visualiza seus Pins (posições de investimento).' },

    // ─── Saques ───────────────────────────────────────────────────────────────
    { pattern: '/api/saques/executar',         operacao: 'Execução de saque',           impacto: 'O valor solicitado NÃO será transferido para a conta do usuário. O saque permanece com status pendente e precisa ser reprocessado manualmente.' },
    { pattern: '/api/saques',                  operacao: 'Consulta de saques',           impacto: 'O usuário não consegue visualizar seu histórico ou status de saques. Solicitações pendentes ficam sem visibilidade.' },
    { pattern: '/api/v1/buscar-saques-pendentes', operacao: 'Listagem de saques pendentes', impacto: 'Saques aguardando processamento não aparecem na fila operacional. Risco de atraso no pagamento aos usuários.' },

    // ─── Depósitos ────────────────────────────────────────────────────────────
    { pattern: '/api/depositos/executar',      operacao: 'Confirmação de depósito',      impacto: 'O saldo do usuário NÃO será atualizado. O depósito fica sem confirmação e o usuário não poderá investir o valor.' },
    { pattern: '/api/depositos',               operacao: 'Consulta de depósitos',        impacto: 'O usuário não consegue ver o histórico de aportes. Depósitos pendentes ficam sem acompanhamento.' },
    { pattern: '/api/v1/buscar-depositos-pendentes', operacao: 'Listagem de depósitos pendentes', impacto: 'Depósitos aguardando confirmação não aparecem na fila. Risco de não processar aportes recebidos.' },

    // ─── PIX / Webhooks de pagamento ─────────────────────────────────────────
    { pattern: '/api/pix/webhook',             operacao: 'Webhook PIX (recebimento)',    impacto: 'Confirmação de pagamento PIX NÃO processada. Depósito ou saque não será creditado/debitado automaticamente. Requer conciliação manual.' },
    { pattern: '/api/pix-automatico/webhook',  operacao: 'Webhook PIX automático',       impacto: 'Cobrança recorrente não processada. O usuário não será debitado neste ciclo e a assinatura pode ficar inadimplente.' },
    { pattern: '/api/pix-automatico',          operacao: 'PIX automático / recorrente',  impacto: 'Cobranças recorrentes com falha. Assinaturas ativas podem não ser renovadas neste ciclo.' },
    { pattern: '/api/v1/pix-automatico',       operacao: 'Autorização PIX automático',   impacto: 'Usuário não consegue autorizar débito automático. Funcionalidade de recorrência indisponível.' },

    // ─── Autenticação / Sessão ────────────────────────────────────────────────
    { pattern: '/api/v1/login',                operacao: 'Login do usuário',             impacto: 'Usuários NÃO conseguem acessar a plataforma. Impacto direto na retenção e operação.' },
    { pattern: '/api/v1/register',             operacao: 'Cadastro de novo usuário',     impacto: 'Novos usuários não conseguem criar conta. Aquisição bloqueada.' },
    { pattern: '/api/v1/check-session',        operacao: 'Validação de sessão',          impacto: 'Sessões ativas podem ser invalidadas prematuramente. Usuários podem ser deslogados.' },
    { pattern: '/api/v1/logout',               operacao: 'Logout do usuário',            impacto: 'Sessão do usuário não encerrada corretamente. Risco de sessão órfã.' },

    // ─── Carteira / Saldo ─────────────────────────────────────────────────────
    { pattern: '/api/v1/carteira',             operacao: 'Dados da carteira',            impacto: 'Usuário não visualiza saldo e posição na carteira. Dashboard financeiro indisponível.' },
    { pattern: '/api/v1/dados-cadastro',       operacao: 'Dados cadastrais',             impacto: 'Usuário não consegue ver ou editar seus dados. Funcionalidades dependentes de perfil podem falhar.' },

    // ─── Objetivos / Metas ────────────────────────────────────────────────────
    { pattern: '/api/v1/objetivos',            operacao: 'Objetivos financeiros',        impacto: 'Usuário não consegue criar, visualizar ou acompanhar objetivos. Funcionalidade central de planejamento indisponível.' },
    { pattern: '/api/webhook/criar-objetivo',  operacao: 'Criação de objetivo',          impacto: 'Objetivo não criado. Usuário perde o contexto e precisa repetir o fluxo.' },

    // ─── Resultados Financeiros / Tokens ─────────────────────────────────────
    { pattern: '/api/resultados-financeiros',  operacao: 'Resultados financeiros',       impacto: 'Rendimentos e resultados não visíveis. Usuários não sabem quanto estão ganhando. Risco de perda de confiança.' },
    { pattern: '/api/tokens',                  operacao: 'Tokens de investimento',       impacto: 'Dados de tokens indisponíveis. Usuário não visualiza sua posição nos ativos.' },
    { pattern: '/api/ecossistema',             operacao: 'Dados do ecossistema',         impacto: 'Visão consolidada do portfólio indisponível. Dashboard do usuário incompleto.' },

    // ─── Assinaturas ─────────────────────────────────────────────────────────
    { pattern: '/api/assinaturas',             operacao: 'Assinaturas / planos',         impacto: 'Dados de plano e assinatura indisponíveis. Usuário não sabe se está ativo no plano correto.' },
    { pattern: '/api/v1/atualizar-assinatura', operacao: 'Atualização de assinatura',    impacto: 'Mudança de plano não processada. Usuário permanece no plano anterior.' },

    // ─── Emblemas / Ranking ───────────────────────────────────────────────────
    { pattern: '/api/emblemas',                operacao: 'Emblemas / conquistas',        impacto: 'Conquistas e recompensas não carregadas. Engajamento gamificado prejudicado.' },
    { pattern: '/api/ranking',                 operacao: 'Ranking de usuários',          impacto: 'Ranking indisponível. Usuário não visualiza sua posição competitiva.' },

    // ─── Rotinas automatizadas ────────────────────────────────────────────────
    { pattern: '/api/rotinas/poppy-pagamento-rendimento', operacao: 'Pagamento de rendimentos diário', impacto: 'CRÍTICO: Rendimentos do dia NÃO creditados. Todos os usuários ativos deixarão de receber retorno neste ciclo.' },
    { pattern: '/api/rotinas/poppy-pagamento-assinatura', operacao: 'Cobrança de assinatura diária',   impacto: 'CRÍTICO: Assinaturas não renovadas. Receita recorrente do dia comprometida.' },
    { pattern: '/api/rotinas/poppy-pagamento-emblema',    operacao: 'Pagamento de emblemas',           impacto: 'Recompensas de emblemas não distribuídas neste ciclo.' },
    { pattern: '/api/rotinas/poppy-compra-diaria',        operacao: 'Compra diária de Pins',           impacto: 'CRÍTICO: Pins não comprados. Posição do portfólio não atualizada para nenhum usuário.' },
    { pattern: '/api/rotinas/poppy-recompra-pins',        operacao: 'Recompra de Pins',                impacto: 'Pins em sinistro/vencimento não recomprados. Requer acompanhamento manual.' },
    { pattern: '/api/rotinas/cancelar-depositos',         operacao: 'Cancelamento de depósitos expirados', impacto: 'Depósitos vencidos não cancelados. Fila pode acumular registros inválidos.' },
    { pattern: '/api/rotinas/lulu',                       operacao: 'Rotina Lulu',                     impacto: 'Processamento Lulu não concluído. Dados de cartão e amortização podem estar desatualizados.' },
    { pattern: '/api/rotinas/manutencao',                 operacao: 'Rotina de manutenção',            impacto: 'Manutenção automatizada não executada. Inconsistências podem se acumular no banco.' },
    { pattern: '/api/rotinas/nami',                       operacao: 'Rotina Nami (notificações)',      impacto: 'Notificações automatizadas não enviadas. Usuários não recebem alertas de metas e resumos.' },
    { pattern: '/api/rotinas/investimento-rendimento',    operacao: 'Histórico de rendimentos',        impacto: 'Histórico não registrado. Relatórios e gráficos do usuário podem ficar incompletos.' },

    // ─── Chat / IA ────────────────────────────────────────────────────────────
    { pattern: '/api/v1/chat',                 operacao: 'Assistente IA (chat)',         impacto: 'Chatbot de suporte indisponível. Usuário sem assistência automatizada.' },

    // ─── Família ──────────────────────────────────────────────────────────────
    { pattern: '/api/admin/familia',           operacao: 'Gestão de contas família',     impacto: 'Vínculos familiares (guardião/tutelado) não gerenciáveis. Contas dependentes podem ficar sem supervisão.' },
    { pattern: '/api/v1/familia',              operacao: 'Perfil familiar',              impacto: 'Usuário não consegue alternar entre perfis da família.' },

    // ─── Lulu ─────────────────────────────────────────────────────────────────
    { pattern: '/api/lulu',                    operacao: 'Módulo Lulu (cartão)',         impacto: 'Dados de cartão e configurações Lulu indisponíveis. Funcionalidades de crédito prejudicadas.' },

    // ─── Usuários (admin) ─────────────────────────────────────────────────────
    { pattern: '/api/usuarios',                operacao: 'Gestão de usuários',           impacto: 'Painel administrativo de usuários indisponível. Operações de suporte bloqueadas.' },

    // ─── Admin / Dashboard ────────────────────────────────────────────────────
    { pattern: '/api/admin/dashboard',         operacao: 'Dashboard administrativo',     impacto: 'Visão gerencial indisponível. Tomada de decisão operacional comprometida.' },
    { pattern: '/api/admin/analytics',         operacao: 'Analytics / relatórios',      impacto: 'Dados de análise indisponíveis. Relatórios de aquisição e financeiro inacessíveis.' },
    { pattern: '/api/admin',                   operacao: 'Painel administrativo',        impacto: 'Funcionalidade administrativa indisponível.' },

    // ─── Webhook / Notificações internas ─────────────────────────────────────
    { pattern: '/api/webhook/nami',            operacao: 'Sistema de notificações (Nami)', impacto: 'Comunicação interna com a Nami comprometida. Notificações ou automações podem não disparar.' },

    // ─── Fallback ─────────────────────────────────────────────────────────────
    { pattern: '/',                            operacao: 'Operação no backend Jinx',     impacto: 'Operação não concluída. Verifique logs para determinar o impacto específico.' },
];

/**
 * Retorna { operacao, impacto } para um dado path de rota.
 * Normaliza parâmetros dinâmicos (ex: /api/saques/123 → /api/saques/:id)
 * antes de comparar.
 */
function buscarImpacto(routePath) {
    if (!routePath) return catalog[catalog.length - 1];
    // Remove segmentos numéricos ou UUIDs para generalizar o path
    const normalizado = routePath.replace(/\/[0-9a-f-]{8,}(\/|$)/gi, '/:id').replace(/\/\d+(\/|$)/g, '/:id');
    for (const entrada of catalog) {
        if (normalizado.startsWith(entrada.pattern)) return entrada;
    }
    return catalog[catalog.length - 1];
}

module.exports = { buscarImpacto };
