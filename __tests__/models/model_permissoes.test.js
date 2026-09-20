const mockExecute = jest.fn();

jest.mock('../../database/database_purg', () => ({
    promise: () => ({ execute: mockExecute }),
}));
jest.mock('../../logger', () => ({
    info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false,
}));

const PermissoesModel = require('../../models/familia/model_permissoes');

describe('PermissoesModel.buscarPorTutelado', () => {
    it('retorna os valores reais quando existe uma linha em familia_permissoes', async () => {
        mockExecute.mockResolvedValueOnce([[{
            tutelado_id: 6,
            pode_sacar: 1,
            exige_aprovacao_saque: 0,
            chaves_pix_autorizadas: '["pix_cpf"]',
            pode_depositar: 1,
            pode_criar_objetivos: 1,
            pode_alterar_perfil: 1,
            pode_alterar_pix: 1,
            atualizado_em: '2026-01-01',
        }]]);

        const perms = await PermissoesModel.buscarPorTutelado(6);

        expect(perms).toEqual({
            tutelado_id: 6,
            pode_sacar: true,
            exige_aprovacao_saque: false,
            chaves_pix_autorizadas: ['pix_cpf'],
            pode_depositar: true,
            pode_criar_objetivos: true,
            pode_alterar_perfil: true,
            pode_alterar_pix: true,
            atualizado_em: '2026-01-01',
        });
        // Uma linha encontrada: não deveria nem chegar a consultar users.adulto
        expect(mockExecute).toHaveBeenCalledTimes(1);
    });

    // Este é o comportamento que corrige a falha de segurança: um menor sem
    // linha em familia_permissoes (ex.: acabou de se desvincular do único
    // guardião) precisa continuar restrito, e não ganhar acesso livre.
    it('retorna defaults restritivos quando não há linha e o usuário é menor de idade', async () => {
        mockExecute
            .mockResolvedValueOnce([[]])              // SELECT familia_permissoes -> nada
            .mockResolvedValueOnce([[{ adulto: 0 }]]); // SELECT users.adulto -> menor

        const perms = await PermissoesModel.buscarPorTutelado(8);

        expect(perms).toEqual({
            tutelado_id: 8,
            pode_sacar: false,
            exige_aprovacao_saque: false,
            chaves_pix_autorizadas: [],
            pode_depositar: true,
            pode_criar_objetivos: true,
            pode_alterar_perfil: false,
            pode_alterar_pix: false,
            atualizado_em: null,
        });
    });

    it('retorna null (sem restrição) quando não há linha e o usuário é adulto', async () => {
        mockExecute
            .mockResolvedValueOnce([[]])
            .mockResolvedValueOnce([[{ adulto: 1 }]]);

        const perms = await PermissoesModel.buscarPorTutelado(2);

        expect(perms).toBeNull();
    });

    it('retorna null quando o usuário nem existe (nunca aplica restrição a alguém inexistente)', async () => {
        mockExecute
            .mockResolvedValueOnce([[]])
            .mockResolvedValueOnce([[]]);

        const perms = await PermissoesModel.buscarPorTutelado(999999);

        expect(perms).toBeNull();
    });

    it('trata chaves_pix_autorizadas corrompido como array vazio em vez de lançar erro', async () => {
        mockExecute.mockResolvedValueOnce([[{
            tutelado_id: 6, pode_sacar: 0, exige_aprovacao_saque: 0,
            chaves_pix_autorizadas: 'não é json válido',
            pode_depositar: 1, pode_criar_objetivos: 1, pode_alterar_perfil: 0, pode_alterar_pix: 0,
            atualizado_em: null,
        }]]);

        const perms = await PermissoesModel.buscarPorTutelado(6);
        expect(perms.chaves_pix_autorizadas).toEqual([]);
    });
});

describe('PermissoesModel.atualizar', () => {
    it('monta o UPDATE só com os campos permitidos enviados', async () => {
        mockExecute.mockResolvedValueOnce([{}]);

        await PermissoesModel.atualizar(6, { pode_sacar: true, exige_aprovacao_saque: true, campo_invalido: 'x' });

        expect(mockExecute).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE familia_permissoes SET pode_sacar = ?, exige_aprovacao_saque = ?'),
            [true, true, 6]
        );
    });

    it('não executa nenhuma query se nenhum campo permitido for enviado', async () => {
        await PermissoesModel.atualizar(6, { campo_invalido: 'x' });
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('serializa chaves_pix_autorizadas como JSON', async () => {
        mockExecute.mockResolvedValueOnce([{}]);
        await PermissoesModel.atualizar(6, { chaves_pix_autorizadas: ['pix_cpf', 'pix_email'] });

        expect(mockExecute).toHaveBeenCalledWith(
            expect.any(String),
            ['["pix_cpf","pix_email"]', 6]
        );
    });
});
