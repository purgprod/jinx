jest.mock('../../database/database_purg', () => ({ promise: () => ({ execute: jest.fn() }) }));
jest.mock('../../models/familia/model_saques_aprovacao');
jest.mock('../../models/familia/model_relacionamentos');
jest.mock('../../models/eventos/model_eventos');
jest.mock('../../logger', () => ({
    info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false,
}));
jest.mock('express-validator', () => ({
    validationResult: jest.fn(() => ({ isEmpty: () => true, array: () => [] })),
}));

const SaquesAprovacaoModel = require('../../models/familia/model_saques_aprovacao');
const RelacionamentosModel = require('../../models/familia/model_relacionamentos');
const EventosModel = require('../../models/eventos/model_eventos');
const controller = require('../../controllers/familia/controller_saques_aprovacao');

function fakeRes() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json: jest.fn(),
    };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('controller_saques_aprovacao.aprovar', () => {
    const reqBase = { session: { user: { id: 9 } }, params: { id: '7' } };

    it('aprova quando a solicitação é pendente e o guardião tem vínculo com o tutelado', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({ id: 7, tutelado_id: 8, status: 'pendente', valor: '50.00' });
        RelacionamentosModel.buscarPorPar.mockResolvedValue({ id: 1 });
        SaquesAprovacaoModel.aprovar.mockResolvedValue(true);

        const res = fakeRes();
        await controller.aprovar(reqBase, res);

        expect(SaquesAprovacaoModel.aprovar).toHaveBeenCalledWith(7, 9);
        expect(EventosModel.criar).toHaveBeenCalledWith(expect.objectContaining({ usuario_id: 8, titulo: 'Saque aprovado' }));
        expect(res.statusCode).toBe(200);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it('retorna 404 se a solicitação não existe ou já foi decidida', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({ id: 7, tutelado_id: 8, status: 'aprovado' });

        const res = fakeRes();
        await controller.aprovar(reqBase, res);

        expect(res.statusCode).toBe(404);
        expect(SaquesAprovacaoModel.aprovar).not.toHaveBeenCalled();
    });

    it('retorna 403 se o guardião não tem vínculo ativo com o tutelado dessa solicitação', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({ id: 7, tutelado_id: 8, status: 'pendente' });
        RelacionamentosModel.buscarPorPar.mockResolvedValue(null);

        const res = fakeRes();
        await controller.aprovar(reqBase, res);

        expect(res.statusCode).toBe(403);
        expect(SaquesAprovacaoModel.aprovar).not.toHaveBeenCalled();
    });

    it('retorna 409 se outro guardião decidiu a solicitação entre a leitura e a escrita (corrida)', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({ id: 7, tutelado_id: 8, status: 'pendente' });
        RelacionamentosModel.buscarPorPar.mockResolvedValue({ id: 1 });
        SaquesAprovacaoModel.aprovar.mockResolvedValue(false);

        const res = fakeRes();
        await controller.aprovar(reqBase, res);

        expect(res.statusCode).toBe(409);
    });
});

describe('controller_saques_aprovacao.rejeitar', () => {
    const reqBase = { session: { user: { id: 9 } }, params: { id: '7' }, body: { motivo: 'valor alto' } };

    it('rejeita e notifica o tutelado com o motivo informado', async () => {
        SaquesAprovacaoModel.buscarPorId.mockResolvedValue({ id: 7, tutelado_id: 8, status: 'pendente', valor: '50.00' });
        RelacionamentosModel.buscarPorPar.mockResolvedValue({ id: 1 });
        SaquesAprovacaoModel.rejeitar.mockResolvedValue(true);

        const res = fakeRes();
        await controller.rejeitar(reqBase, res);

        expect(SaquesAprovacaoModel.rejeitar).toHaveBeenCalledWith(7, 9, 'valor alto');
        expect(EventosModel.criar).toHaveBeenCalledWith(expect.objectContaining({
            usuario_id: 8,
            mensagem: expect.stringContaining('valor alto'),
        }));
        expect(res.statusCode).toBe(200);
    });
});

describe('controller_saques_aprovacao.listarPendentes / listarProprias', () => {
    it('listarPendentes usa o id da sessão como guardião', async () => {
        SaquesAprovacaoModel.listarPendentesPorGuardiao.mockResolvedValue([{ id: 1 }]);
        const res = fakeRes();

        await controller.listarPendentes({ session: { user: { id: 9 } } }, res);

        expect(SaquesAprovacaoModel.listarPendentesPorGuardiao).toHaveBeenCalledWith(9);
        expect(res.json).toHaveBeenCalledWith({ success: true, solicitacoes: [{ id: 1 }] });
    });

    it('listarProprias usa o id da sessão como tutelado', async () => {
        SaquesAprovacaoModel.listarRecentesPorTutelado.mockResolvedValue([{ id: 2 }]);
        const res = fakeRes();

        await controller.listarProprias({ session: { user: { id: 8 } } }, res);

        expect(SaquesAprovacaoModel.listarRecentesPorTutelado).toHaveBeenCalledWith(8);
        expect(res.json).toHaveBeenCalledWith({ success: true, solicitacoes: [{ id: 2 }] });
    });
});
