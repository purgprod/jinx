// Os models abaixo são auto-mockados, mas o Jest ainda precisa carregar o
// módulo real uma vez para inspecionar seu formato — e o módulo real do
// pool abre uma conexão MySQL de verdade e um setInterval de health check
// assim que é importado. Sem mockar isso, os testes travam (handle aberto).
jest.mock('../../database/database_purg', () => ({ promise: () => ({ execute: jest.fn() }) }));
jest.mock('../../models/familia/model_permissoes');
jest.mock('../../models/familia/model_saques_aprovacao');
jest.mock('../../models/familia/model_relacionamentos');
jest.mock('../../models/eventos/model_eventos');
jest.mock('../../logger', () => ({
    info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false,
}));

const PermissoesModel = require('../../models/familia/model_permissoes');
const SaquesAprovacaoModel = require('../../models/familia/model_saques_aprovacao');
const RelacionamentosModel = require('../../models/familia/model_relacionamentos');
const EventosModel = require('../../models/eventos/model_eventos');
const { verificarPermissaoFamilia, verificarPermissaoSaqueFamilia } = require('../../middleware/verificar_permissao_familia');

function fakeRes() {
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json: jest.fn(function (body) { return body; }),
    };
    return res;
}

function fakeReq(overrides = {}) {
    return {
        session: { user: { id: 8, nome_completo: 'Dependente Um' } },
        body: {},
        ...overrides,
    };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('verificarPermissaoFamilia (genérico)', () => {
    it('deixa passar quando o usuário é adulto (sem linha de permissões)', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue(null);
        const mw = verificarPermissaoFamilia('pode_alterar_perfil');
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq(), res, next);

        expect(next).toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

    it('bloqueia com 403 quando a permissão específica está desligada', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({ pode_alterar_perfil: false });
        const mw = verificarPermissaoFamilia('pode_alterar_perfil');
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq(), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringContaining('não autorizada') }));
    });

    it('deixa passar quando a permissão específica está ligada', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({ pode_alterar_perfil: true });
        const mw = verificarPermissaoFamilia('pode_alterar_perfil');
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq(), res, next);

        expect(next).toHaveBeenCalled();
    });
});

describe('verificarPermissaoSaqueFamilia — sem exigência de aprovação (comportamento pré-existente)', () => {
    it('bloqueia com 403 quando pode_sacar é falso', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({ pode_sacar: false });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 10 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });

    it('bloqueia com 403 quando a chave Pix não está autorizada', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({ pode_sacar: true, chaves_pix_autorizadas: ['pix_email'] });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 10 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });

    it('deixa passar direto quando exige_aprovacao_saque é falso', async () => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({
            pode_sacar: true, chaves_pix_autorizadas: ['pix_cpf'], exige_aprovacao_saque: false,
        });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 10 } }), res, next);

        expect(next).toHaveBeenCalled();
        expect(SaquesAprovacaoModel.criar).not.toHaveBeenCalled();
    });
});

describe('verificarPermissaoSaqueFamilia — exige_aprovacao_saque = true', () => {
    beforeEach(() => {
        PermissoesModel.buscarPorTutelado.mockResolvedValue({
            pode_sacar: true, chaves_pix_autorizadas: ['pix_cpf'], exige_aprovacao_saque: true,
        });
        RelacionamentosModel.listarGuardioesPorTutelado.mockResolvedValue([{ id: 100 }, { id: 200 }]);
    });

    it('sem aprovacao_id: cria a solicitação, notifica todos os guardiões e responde 202 sem chamar next()', async () => {
        SaquesAprovacaoModel.criar.mockResolvedValue(55);
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 120 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(SaquesAprovacaoModel.criar).toHaveBeenCalledWith({ tutelado_id: 8, valor: 120, chave_pix: 'pix_cpf' });
        expect(EventosModel.criar).toHaveBeenCalledTimes(2); // um por guardião
        expect(EventosModel.criar).toHaveBeenCalledWith(expect.objectContaining({
            acao: 'aprovar_saque',
            usuario_id: 100,
            payload: { aprovacao_id: 55 },
        }));
        expect(res.statusCode).toBe(202);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ pendente_aprovacao: true, aprovacao_id: 55 }));
    });

    it('com aprovacao_id válido: chama next() e, após a resposta de sucesso, vincula o saque executado', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({
            id: 7, tutelado_id: 8, status: 'aprovado', saque_id: null, chave_pix: 'pix_cpf', valor: '120.00',
        });
        SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque.mockResolvedValue();
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 120, aprovacao_id: 7 } }), res, next);

        expect(next).toHaveBeenCalled();
        expect(SaquesAprovacaoModel.criar).not.toHaveBeenCalled();

        // Simula o controller de saque respondendo com sucesso depois do next()
        res.statusCode = 200;
        res.json({ message: 'Saque processado.' });

        expect(SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque).toHaveBeenCalledWith(7, 8);
    });

    it('com aprovacao_id de outro tutelado: rejeita com 403 e não chama next()', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({
            id: 7, tutelado_id: 999, status: 'aprovado', saque_id: null, chave_pix: 'pix_cpf', valor: '120.00',
        });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 120, aprovacao_id: 7 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });

    it('com aprovacao_id já usado (saque_id preenchido): rejeita com 403 — evita reaproveitar a mesma aprovação duas vezes', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({
            id: 7, tutelado_id: 8, status: 'aprovado', saque_id: 321, chave_pix: 'pix_cpf', valor: '120.00',
        });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 120, aprovacao_id: 7 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });

    it('com aprovacao_id de valor diferente do aprovado: rejeita com 403', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({
            id: 7, tutelado_id: 8, status: 'aprovado', saque_id: null, chave_pix: 'pix_cpf', valor: '120.00',
        });
        const mw = verificarPermissaoSaqueFamilia();
        const next = jest.fn();
        const res = fakeRes();

        await mw(fakeReq({ body: { chave_pix: 'pix_cpf', amount: 999, aprovacao_id: 7 } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });
});
