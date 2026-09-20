// controllers/admin/controller_admin_dashboard.js
const AdminDashboardModel = require('../../models/admin/model_admin_dashboard');
const EcossistemaDadosFinanceirosHistoricosModel = require('../../models/ecossistema/model_dadosfinanceiroshistoricos_ecossistema');
const PagamentosAssinaturasHistoricosModel = require('../../models/assinaturas/model_buscar_pagamento_assinaturas_historicos');
const PlanosAssinaturasHistoricosModel = require('../../models/assinaturas/model_buscar_planos_assinaturas_historicos');
const EcossistemaEmblemasHistoricosModel = require('../../models/emblemas/model_buscar_total_emblemas_historicos');
const PurgUltimosDadosFinanceirosModel = require('../../models/ecossistema/model_ultimosdadosfinanceiros_purg');
const EcossistemaUltimosDadosFinanceirosModel = require('../../models/ecossistema/model_ultimosdadosfinanceiros_ecossistema');
const ChatIaModel = require('../../models/admin/model_chat_ia');
const ligas = require('../rotinas/ligas');
const logger = require('../../logger');

// usuario_id=1 é a conta interna/sistema, excluída em todo o resto do código
// (relatorio_gerencial, ecossistema, etc.) — os models abaixo recebem esse mesmo
// valor como filtro de exclusão, apesar do parâmetro se chamar "usuarioId".
const CONTA_SISTEMA = 1;

const AdminDashboardController = {
    async getDashboard(req, res) {
        try {
            const [
                kpis,
                novosUsuariosPorMes,
                distribuicaoLigaBruta,
                financeiroHistorico,
                assinaturasReceitaHistorico,
                assinaturasPlanosHistorico,
                emblemasHistorico,
                dadosPurg,
                dadosClientes,
                chatIaEstatisticas,
                chatIaPorMes,
                errosAbertos,
                errosPorDia,
                nuncaContataramWhatsapp,
                primeirosContatosWhatsappPorDia,
            ] = await Promise.all([
                AdminDashboardModel.contagemGeral(),
                AdminDashboardModel.usuariosPorMes(12),
                AdminDashboardModel.distribuicaoPorLiga(),
                EcossistemaDadosFinanceirosHistoricosModel.getDadosFinanceirosHistoricos(CONTA_SISTEMA),
                PagamentosAssinaturasHistoricosModel.getPagamentosAssinaturasHistoricos(CONTA_SISTEMA),
                PlanosAssinaturasHistoricosModel.getPlanosAssinaturasHistoricos(),
                EcossistemaEmblemasHistoricosModel.getEmblemasHistoricos(CONTA_SISTEMA),
                PurgUltimosDadosFinanceirosModel.getUltimosDadosFinanceiros(CONTA_SISTEMA),
                EcossistemaUltimosDadosFinanceirosModel.getUltimosDadosFinanceiros(CONTA_SISTEMA),
                ChatIaModel.estatisticas(),
                ChatIaModel.mensagensPorMes(12),
                AdminDashboardModel.errosAbertos(),
                AdminDashboardModel.errosAbertosPorDia(30),
                AdminDashboardModel.nuncaContataramWhatsapp(),
                AdminDashboardModel.primeirosContatosWhatsappPorDia(30),
            ]);

            // Carteira Purg (usuario_id = 1) e Carteira Ecossistema/Clientes (usuario_id != 1) —
            // mesma distinção já usada na aba Ecossistema do painel.
            const investidoPurg     = Number(dadosPurg?.carteira_dia) || 0;
            const investidoClientes = Number(dadosClientes?.carteira_dia) || 0;

            // Reordena a distribuição de ligas pela hierarquia canônica (Diamante V → Bronze I),
            // preenchendo com 0 as ligas sem nenhum usuário.
            const contagemPorLiga = new Map(distribuicaoLigaBruta.map(r => [r.liga, r.qtd]));
            const distribuicaoLigas = ligas.map(l => ({
                liga: l.nomeLiga,
                qtd: contagemPorLiga.get(l.nomeLiga) || 0,
            }));

            res.json({
                kpis: {
                    total_usuarios:      kpis.total_usuarios,
                    usuarios_investindo: kpis.usuarios_investindo,
                    investido_total:     investidoPurg + investidoClientes,
                    investido_purg:      investidoPurg,
                    investido_clientes:  investidoClientes,
                    saques_pendentes:    kpis.saques_pendentes,
                    depositos_pendentes: kpis.depositos_pendentes,
                    mensagens_chat_ia:   chatIaEstatisticas.total_mensagens,
                    mensagens_chat_ia_hoje: chatIaEstatisticas.mensagens_hoje,
                    erros_abertos:       errosAbertos,
                    nunca_contataram_whatsapp: nuncaContataramWhatsapp,
                },
                novos_usuarios_por_mes: novosUsuariosPorMes,
                distribuicao_ligas: distribuicaoLigas,
                financeiro_historico: financeiroHistorico,
                assinaturas_historico: {
                    receita: assinaturasReceitaHistorico,
                    planos:  assinaturasPlanosHistorico,
                },
                emblemas_historico: emblemasHistorico,
                chat_ia_historico: chatIaPorMes,
                erros_por_dia: errosPorDia,
                whatsapp_contatos_por_dia: primeirosContatosWhatsappPorDia,
            });
        } catch (error) {
            logger.error('[Admin] Erro ao montar dashboard:', error);
            res.status(500).json({ error: 'Erro interno ao montar dashboard.' });
        }
    },
};

module.exports = AdminDashboardController;
