// controllers/endpoints/controller_financeiro.js
// Repassa as telas do módulo Financeiro pro backend da Sona. Não calcula
// nada: os números e textos já vêm prontos da Sona. usuario_id sempre vem
// de req.params.id, já validado pelo middleware verificarDono('id') como
// sendo o próprio usuário logado (ou um funcionário do painel).

const { chamarSona } = require('../../services/sona_financeiro_service');
const ModelFinanceiroPlano = require('../../models/endpoints/model_financeiro_plano');
const logger = require('../../logger');

function responderErroSona(res, error) {
    if (error.status && error.body !== undefined) {
        return res.status(error.status).json(error.body);
    }
    logger.error(`Erro inesperado no proxy do Financeiro: ${error.message}`);
    return res.status(500).json({ erro: 'Erro ao falar com o Financeiro.' });
}

// 'pro'/'basic' são os nomes internos do Jinx; a Sona exige literalmente
// 'assinante'/'gratis' no parâmetro `plano` — a tradução acontece só aqui,
// na borda da chamada externa.
async function getPlanoSona(usuarioId) {
    const planoInterno = await ModelFinanceiroPlano.getPlanoAtual(usuarioId);
    return planoInterno === 'pro' ? 'assinante' : 'gratis';
}

const FinanceiroController = {
    async getResumo(req, res) {
        const usuarioId = req.params.id;
        try {
            const plano = await getPlanoSona(usuarioId);
            const { status, data } = await chamarSona('get', '/resumo', {
                params: { usuario_id: usuarioId, mes: req.query.mes, plano }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async getLancamentos(req, res) {
        const usuarioId = req.params.id;
        try {
            const { desde, ate, tipo, categoria, incluir_previstos } = req.query;
            const { status, data } = await chamarSona('get', '/lancamentos', {
                params: { usuario_id: usuarioId, desde, ate, tipo, categoria, incluir_previstos }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async getCategorias(req, res) {
        const usuarioId = req.params.id;
        try {
            const { status, data } = await chamarSona('get', '/categorias', {
                params: { usuario_id: usuarioId }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async getUso(req, res) {
        const usuarioId = req.params.id;
        try {
            const plano = await getPlanoSona(usuarioId);
            const { status, data } = await chamarSona('get', '/uso', {
                params: { usuario_id: usuarioId, plano }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async criarLancamento(req, res) {
        const usuarioId = req.params.id;
        try {
            const plano = await getPlanoSona(usuarioId);
            const { tipo, valor, descricao, categoria, data, forma, pessoa, situacao, parcelas, recorrente_dia, fixo, cartao_id } = req.body;
            const { status, data: resposta } = await chamarSona('post', '/lancamento/criar', {
                body: { usuario_id: usuarioId, tipo, valor, descricao, categoria, data, forma, pessoa, situacao, parcelas, recorrente_dia, fixo, cartao_id, plano }
            });
            return res.status(status).json(resposta);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async corrigirLancamento(req, res) {
        const usuarioId = req.params.id;
        try {
            const { lancamento_id, campos } = req.body;
            const { status, data } = await chamarSona('post', '/lancamento/corrigir', {
                body: { usuario_id: usuarioId, id: lancamento_id, campos }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async apagarLancamento(req, res) {
        const usuarioId = req.params.id;
        try {
            const { lancamento_id } = req.body;
            const { status, data } = await chamarSona('post', '/lancamento/apagar', {
                body: { usuario_id: usuarioId, id: lancamento_id }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    // Quanto veio de verdade numa conta que muda de valor (tira o "estimado").
    async informarValorLancamento(req, res) {
        const usuarioId = req.params.id;
        try {
            const { lancamento_id, valor } = req.body;
            const { status, data } = await chamarSona('post', '/lancamento/valor', {
                body: { usuario_id: usuarioId, id: lancamento_id, valor }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    // Só repassa os campos que vieram: mandar valor_muda sem a pessoa ter
    // mexido trocaria o tipo da conta sem ela saber.
    async alterarRecorrente(req, res) {
        const usuarioId = req.params.id;
        try {
            const { recorrente_id, valor, valor_muda } = req.body;
            const body = { usuario_id: usuarioId, id: recorrente_id };
            if (valor !== undefined) body.valor = valor;
            if (valor_muda !== undefined) body.valor_muda = valor_muda;
            const { status, data } = await chamarSona('post', '/recorrente/alterar', { body });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async getCartoes(req, res) {
        const usuarioId = req.params.id;
        try {
            const { status, data } = await chamarSona('get', '/cartoes', {
                params: { usuario_id: usuarioId }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    // Marca uma conta prevista como paga (data e valor opcionais).
    async pagarLancamento(req, res) {
        const usuarioId = req.params.id;
        try {
            const { lancamento_id, data, valor } = req.body;
            const body = { usuario_id: usuarioId, id: lancamento_id };
            if (data !== undefined) body.data = data;
            if (valor !== undefined) body.valor = valor;
            const { status, data: resposta } = await chamarSona('post', '/lancamento/pagar', { body });
            return res.status(status).json(resposta);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    // Meses com dado e o último mês com algo previsto (calendário do app).
    async getMeses(req, res) {
        const usuarioId = req.params.id;
        try {
            const { status, data } = await chamarSona('get', '/meses', {
                params: { usuario_id: usuarioId }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    async getVales(req, res) {
        const usuarioId = req.params.id;
        try {
            const { status, data } = await chamarSona('get', '/vales', {
                params: { usuario_id: usuarioId }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    },

    // Saldo de hoje do VR ou VA; a Sona desconta/soma sozinha dali pra frente.
    async informarSaldoVale(req, res) {
        const usuarioId = req.params.id;
        try {
            const { forma, saldo } = req.body;
            const { status, data } = await chamarSona('post', '/vale/saldo', {
                body: { usuario_id: usuarioId, forma, saldo }
            });
            return res.status(status).json(data);
        } catch (error) {
            return responderErroSona(res, error);
        }
    }
};

module.exports = FinanceiroController;
