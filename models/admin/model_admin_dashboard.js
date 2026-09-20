// models/admin/model_admin_dashboard.js
// Agregados usados pela tela de Dashboard do painel Jinx.

const connection = require('../../database/database_purg');
const logger = require('../../logger');

const AdminDashboardModel = {
    /**
     * KPIs de visão geral (mesmas condições já usadas em model_relatorio_gerencial.js).
     */
    async contagemGeral() {
        const query = `
            SELECT
                (SELECT COUNT(*) FROM users WHERE usuario_id != 1)
                    AS total_usuarios,

                (SELECT COUNT(*) FROM carteiras WHERE investido > 0 AND usuario_id != 1 AND status_ativo = 1)
                    AS usuarios_investindo,

                (SELECT COUNT(*) FROM saques WHERE status_saque = 'Processando' AND usuario_id != 1)
                    AS saques_pendentes,

                (SELECT COUNT(*) FROM depositos WHERE status_deposito = 'Processando' AND usuario_id != 1)
                    AS depositos_pendentes
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar contagem geral do dashboard:', error);
                    return reject(new Error('Erro ao buscar contagem geral.'));
                }
                resolve(results[0]);
            });
        });
    },

    /**
     * Novos usuários por mês, últimos `meses` meses.
     */
    async usuariosPorMes(meses) {
        const query = `
            SELECT DATE_FORMAT(created_at, '%Y-%m') AS mes, COUNT(*) AS qtd
            FROM users
            WHERE usuario_id != 1
              AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? MONTH)
            GROUP BY DATE_FORMAT(created_at, '%Y-%m')
            ORDER BY mes ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [meses], (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar novos usuários por mês:', error);
                    return reject(new Error('Erro ao buscar novos usuários por mês.'));
                }
                resolve(results);
            });
        });
    },

    /**
     * Erros/bugs em aberto agora (KPI) e novos tickets por dia nos últimos
     * `dias` dias (gráfico) — sistema de tickets, ver services/erros_service.js.
     */
    async errosAbertos() {
        const query = `SELECT COUNT(*) AS total FROM erros_tickets WHERE status = 'aberto'`;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao contar erros em aberto:', error);
                    return reject(new Error('Erro ao contar erros em aberto.'));
                }
                resolve(Number(results[0].total));
            });
        });
    },

    async errosAbertosPorDia(dias) {
        const query = `
            SELECT DATE(primeira_ocorrencia_em) AS dia, COUNT(*) AS qtd
            FROM erros_tickets
            WHERE primeira_ocorrencia_em >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
            GROUP BY DATE(primeira_ocorrencia_em)
            ORDER BY dia ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [dias], (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar erros abertos por dia:', error);
                    return reject(new Error('Erro ao buscar erros abertos por dia.'));
                }
                resolve(results);
            });
        });
    },

    /**
     * Quantos usuários ativos NUNCA mandaram a primeira mensagem pro Nami
     * no WhatsApp (KPI) e quantos "primeiros contatos" novos aconteceram
     * por dia nos últimos `dias` dias (gráfico) — ver
     * models/webhook/model_whatsapp_contato.js.
     */
    async nuncaContataramWhatsapp() {
        const query = `SELECT COUNT(*) AS total FROM users WHERE status_ativo = 1 AND whatsapp_primeiro_contato_em IS NULL`;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao contar quem nunca contatou o WhatsApp:', error);
                    return reject(new Error('Erro ao contar quem nunca contatou o WhatsApp.'));
                }
                resolve(Number(results[0].total));
            });
        });
    },

    async primeirosContatosWhatsappPorDia(dias) {
        const query = `
            SELECT DATE(whatsapp_primeiro_contato_em) AS dia, COUNT(*) AS qtd
            FROM users
            WHERE whatsapp_primeiro_contato_em >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
            GROUP BY DATE(whatsapp_primeiro_contato_em)
            ORDER BY dia ASC
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, [dias], (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar primeiros contatos de WhatsApp por dia:', error);
                    return reject(new Error('Erro ao buscar primeiros contatos de WhatsApp por dia.'));
                }
                resolve(results);
            });
        });
    },

    /**
     * Contagem de usuários ativos por liga (nomes crus — a ordenação pela
     * hierarquia canônica de ligas é feita no controller).
     */
    async distribuicaoPorLiga() {
        const query = `
            SELECT liga, COUNT(*) AS qtd
            FROM carteiras
            WHERE usuario_id != 1
              AND status_ativo = 1
              AND liga IS NOT NULL
            GROUP BY liga
        `;
        return new Promise((resolve, reject) => {
            connection.query(query, (error, results) => {
                if (error) {
                    logger.error('[Admin] Erro ao buscar distribuição por liga:', error);
                    return reject(new Error('Erro ao buscar distribuição por liga.'));
                }
                resolve(results);
            });
        });
    },
};

module.exports = AdminDashboardModel;
