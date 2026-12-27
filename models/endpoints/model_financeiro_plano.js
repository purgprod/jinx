// models/endpoints/model_financeiro_plano.js
const connection = require('../../database/database_purg');
const logger = require('../../logger');

const ModelFinanceiroPlano = {
    // 'pro' quando existe assinatura ativa (Google Play ou web/Pagar.me),
    // 'basic' quando não existe nenhuma. Nomes internos; o mapeamento para
    // os valores que a Sona exige ('assinante'/'gratis') é feito no
    // controller, nunca aqui.
    async getPlanoAtual(usuario_id) {
        const sql = `
            SELECT id FROM financeiro_assinaturas
            WHERE usuario_id = ? AND status = 'ativo'
            ORDER BY iniciado_em DESC
            LIMIT 1
        `;
        return new Promise((resolve, reject) => {
            connection.query(sql, [usuario_id], (error, results) => {
                if (error) {
                    logger.error(`Erro ao buscar plano financeiro do usuário ${usuario_id}: ${error.message}`);
                    return reject(error);
                }
                resolve(results.length > 0 ? 'pro' : 'basic');
            });
        });
    }
};

module.exports = ModelFinanceiroPlano;
