const mockExecute = jest.fn();

jest.mock('../../database/database_purg', () => ({
    promise: () => ({ execute: mockExecute }),
}));

const SaquesAprovacaoModel = require('../../models/familia/model_saques_aprovacao');

describe('SaquesAprovacaoModel.criar', () => {
    it('insere a solicitação e retorna o id gerado', async () => {
        mockExecute.mockResolvedValueOnce([{ insertId: 42 }]);

        const id = await SaquesAprovacaoModel.criar({ tutelado_id: 8, valor: 100.5, chave_pix: 'pix_cpf' });

        expect(id).toBe(42);
        expect(mockExecute).toHaveBeenCalledWith(
            expect.stringContaining('INSERT INTO familia_saques_aprovacao'),
            [8, 100.5, 'pix_cpf']
        );
    });
});

describe('SaquesAprovacaoModel.aprovar / rejeitar', () => {
    it('aprovar só afeta linhas com status pendente e retorna true quando aplicado', async () => {
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }]);
        const ok = await SaquesAprovacaoModel.aprovar(5, 9);

        expect(ok).toBe(true);
        expect(mockExecute).toHaveBeenCalledWith(
            expect.stringContaining("status = 'aprovado'"),
            [9, 5]
        );
    });

    it('aprovar retorna false quando a solicitação já não está mais pendente (corrida entre dois guardiões)', async () => {
        mockExecute.mockResolvedValueOnce([{ affectedRows: 0 }]);
        const ok = await SaquesAprovacaoModel.aprovar(5, 9);
        expect(ok).toBe(false);
    });

    it('rejeitar grava o motivo e retorna true quando aplicado', async () => {
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }]);
        const ok = await SaquesAprovacaoModel.rejeitar(5, 9, 'valor muito alto');

        expect(ok).toBe(true);
        expect(mockExecute).toHaveBeenCalledWith(
            expect.stringContaining("status = 'rejeitado'"),
            [9, 'valor muito alto', 5]
        );
    });
});

describe('SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque', () => {
    it('vincula o saque mais recente do tutelado à aprovação', async () => {
        mockExecute
            .mockResolvedValueOnce([[{ id: 777 }]]) // SELECT último saque
            .mockResolvedValueOnce([{}]);           // UPDATE familia_saques_aprovacao

        await SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque(5, 8);

        expect(mockExecute).toHaveBeenNthCalledWith(
            2,
            expect.stringContaining('UPDATE familia_saques_aprovacao SET saque_id = ?'),
            [777, 5]
        );
    });

    it('não tenta vincular nada se o tutelado não tiver nenhum saque (nunca deveria acontecer, mas não pode quebrar)', async () => {
        mockExecute.mockResolvedValueOnce([[]]);

        await SaquesAprovacaoModel.marcarConsumidaPeloUltimoSaque(5, 8);

        expect(mockExecute).toHaveBeenCalledTimes(1);
    });
});

describe('SaquesAprovacaoModel.buscarPorId', () => {
    it('retorna null quando não encontra', async () => {
        mockExecute.mockResolvedValueOnce([[]]);
        const r = await SaquesAprovacaoModel.buscarPorId(999);
        expect(r).toBeNull();
    });

    it('retorna a linha quando encontra', async () => {
        mockExecute.mockResolvedValueOnce([[{ id: 5, status: 'pendente' }]]);
        const r = await SaquesAprovacaoModel.buscarPorId(5);
        expect(r).toEqual({ id: 5, status: 'pendente' });
    });
});
