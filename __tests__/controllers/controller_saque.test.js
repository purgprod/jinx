// Saque: proteção contra gasto duplo (pedidos simultâneos) e contra gravar
// saldo calculado em cima de valor velho.
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('express-validator', () => ({ validationResult: jest.fn(() => ({ isEmpty: () => true, array: () => [] })) }));
jest.mock('../../database/transaction', () => ({ withTransaction: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_buscar_saque_pendente', () => ({ getSaquePendente: jest.fn() }));
jest.mock('../../models/endpoints/model_buscar_saldo_carteira', () => ({ getSaldosCarteiras: jest.fn() }));
jest.mock('../../models/endpoints/model_dados_cadastrais', () => ({ getDadosCadastrais: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_registro_solicitacao', () => ({ insertSolicitacao: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_registro_cancelamento', () => ({ cancelarSolicitacao: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_buscar_tokens', () => ({ getTokensCarteiras: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_buscar_tokens_purg', () => ({ getTokensCarteiras: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_transacoes_pins_para_purg', () => ({ transacoesPins: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_mover_pins', () => ({ removerPinsUsuario: jest.fn() }));
jest.mock('../../models/endpoints/model_atualizar_saldo_carteira', () => ({ updateCarteira: jest.fn() }));
jest.mock('../../models/saques/model_saque_atualizar_e2e', () => ({ atualizarE2e: jest.fn() }));
jest.mock('../../services/efi_pix', () => ({ enviarPix: jest.fn() }));
jest.mock('../../services/liga_service', () => ({ sincronizarLigaUsuario: jest.fn() }));
jest.mock('../../services/objetivos_service', () => ({ deduzirSaldoObjetivos: jest.fn().mockResolvedValue({}) }));
jest.mock('../../services/saque_alerta_service', () => ({ enviarAlertaSaque: jest.fn() }));

const { withTransaction } = require('../../database/transaction');
const Pendente = require('../../models/endpoints/model_saque_buscar_saque_pendente');
const Carteira = require('../../models/endpoints/model_buscar_saldo_carteira');
const Dados = require('../../models/endpoints/model_dados_cadastrais');
const Solicitacao = require('../../models/endpoints/model_saque_registro_solicitacao');
const Cancelamento = require('../../models/endpoints/model_saque_registro_cancelamento');
const Tokens = require('../../models/endpoints/model_saque_buscar_tokens');
const TokensPurg = require('../../models/endpoints/model_saque_buscar_tokens_purg');
const AtualizarCarteira = require('../../models/endpoints/model_atualizar_saldo_carteira');
const efi = require('../../services/efi_pix');
const controller = require('../../controllers/endpoints/controller_saque');

let saldoTravadoNoBanco;
const conn = {
    execute: jest.fn(async (sql) => (sql.includes('FOR UPDATE') ? [[{ saldo: saldoTravadoNoBanco }]] : [{ affectedRows: 1 }])),
};

function fakeRes() {
    return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}
const req = () => ({ params: { id: '42' }, body: { amount: '30', chave_pix: 'pix_cpf' }, session: { user: { id: 42 } } });

beforeEach(() => {
    jest.clearAllMocks();
    saldoTravadoNoBanco = '100.00000000';
    Pendente.getSaquePendente.mockResolvedValue([]);
    Carteira.getSaldosCarteiras.mockResolvedValue([{ saldo: '100.00000000', investido: '0' }]);
    Dados.getDadosCadastrais.mockResolvedValue({ pix_cpf: '12345678900' });
    Solicitacao.insertSolicitacao.mockResolvedValue({ insertId: 9 });
    Tokens.getTokensCarteiras.mockResolvedValue([]);
    TokensPurg.getTokensCarteiras.mockResolvedValue([]);
    efi.enviarPix.mockResolvedValue({ endToEndId: 'E9' });
    withTransaction.mockImplementation((cb) => cb(conn));
});

describe('controller_saque.executeSaque', () => {
    test('caminho normal: debita e envia o Pix', async () => {
        const res = fakeRes();
        await controller.executeSaque(req(), res);
        expect(res.statusCode).toBe(200);
        expect(AtualizarCarteira.updateCarteira).toHaveBeenCalledWith('70', '42', conn);
        expect(efi.enviarPix).toHaveBeenCalledTimes(1);
    });

    test('dois pedidos simultâneos do mesmo usuário: só um passa (sem gasto duplo)', async () => {
        // Segura o primeiro pedido dentro da checagem de pendente até o segundo chegar.
        let liberar;
        Pendente.getSaquePendente.mockImplementationOnce(() => new Promise((r) => { liberar = () => r([]); }));
        const r1 = fakeRes(), r2 = fakeRes();
        const p1 = controller.executeSaque(req(), r1);
        await new Promise((r) => setImmediate(r));
        await controller.executeSaque(req(), r2);
        liberar();
        await p1;

        expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 429]);
        expect(efi.enviarPix).toHaveBeenCalledTimes(1);
    });

    test('saldo mudou entre a leitura e o débito: aborta, cancela a solicitação, não envia Pix', async () => {
        saldoTravadoNoBanco = '5.00000000'; // outra movimentação mexeu no saldo no meio
        const res = fakeRes();
        await controller.executeSaque(req(), res);
        expect(res.statusCode).toBe(409);
        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
        expect(Cancelamento.cancelarSolicitacao).toHaveBeenCalledWith(9, expect.any(String));
        expect(efi.enviarPix).not.toHaveBeenCalled();
    });

    test('trava é liberada depois do saque (um novo saque depois funciona)', async () => {
        await controller.executeSaque(req(), fakeRes());
        const res = fakeRes();
        await controller.executeSaque(req(), res);
        expect(res.statusCode).toBe(200);
    });

    test('venda de pins credita a conta-tesouro com incremento relativo', async () => {
        Carteira.getSaldosCarteiras.mockResolvedValue([{ saldo: '10.00000000', investido: '50.00000000' }]);
        saldoTravadoNoBanco = '10.00000000';
        Tokens.getTokensCarteiras.mockResolvedValue([{ token_id: 3, quantidade_tokens: 5000, risco: 'A' }]);
        await controller.executeSaque(req(), fakeRes());
        expect(conn.execute).toHaveBeenCalledWith(expect.stringContaining('quantidade_tokens = quantidade_tokens + ?'), [2000, 3]);
    });
});
