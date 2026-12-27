// Webhook Pix da Efí: o corpo do webhook não é confiável (sem token/mTLS),
// então tudo que mexe em saldo precisa ser confirmado na Efí antes.
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('../../services/efi_pix', () => ({
    devolverPix: jest.fn(), validarWebhook: jest.fn(() => true),
    consultarCobrancaPix: jest.fn(), consultarPixEnviado: jest.fn(),
}));
jest.mock('../../services/erros_service', () => ({ registrarErro: jest.fn().mockResolvedValue({ ticketId: 1 }) }));
jest.mock('../../database/transaction', () => ({ withTransaction: jest.fn() }));
jest.mock('../../models/depositos/model_deposito_buscar_por_txid', () => ({ getDepositoPorTxid: jest.fn() }));
jest.mock('../../models/depositos/model_deposito_rejeitar', () => ({ rejeitarPorTxid: jest.fn() }));
jest.mock('../../models/depositos/model_deposito_registro_executado', () => ({ executarSolicitacao: jest.fn().mockResolvedValue({ affectedRows: 1 }) }));
jest.mock('../../models/saques/model_saque_buscar_por_e2e', () => ({ getSaquePorE2e: jest.fn() }));
jest.mock('../../models/saques/model_saque_confirmar', () => ({ confirmarPorE2e: jest.fn() }));
jest.mock('../../models/saques/model_saque_falhar', () => ({ falharPorE2e: jest.fn() }));
jest.mock('../../models/saques/model_saque_aguardando_manual', () => ({ marcarAguardandoManual: jest.fn() }));
jest.mock('../../models/endpoints/model_dados_cadastrais', () => ({ getDadosCadastrais: jest.fn().mockResolvedValue({ nome_completo: 'FULANO' }) }));
jest.mock('../../services/saque_alerta_service', () => ({ enviarAlertaSaque: jest.fn() }));
jest.mock('../../models/endpoints/model_atualizar_saldo_carteira', () => ({ updateCarteira: jest.fn() }));
jest.mock('../../services/objetivos_service', () => ({ alocarSaldoEntreObjetivos: jest.fn() }));
jest.mock('../../services/liga_service', () => ({ sincronizarLigaUsuario: jest.fn() }));
jest.mock('../../models/assinaturas/model_update_assinatura_cliente', () => ({ promoverParaPro: jest.fn() }));
jest.mock('../../models/rotinas/model_poppy_buscar_usuarios_e_carteiras', () => ({ getUsuarioCarteiraPorId: jest.fn() }));
jest.mock('../../services/compra_pins_usuario_service', () => ({ processarUsuario: jest.fn() }));
jest.mock('../../models/webhook/model_notificacoes', () => ({ criar: jest.fn() }));
jest.mock('../../services/push_service', () => ({ enviarPushTemplate: jest.fn(), enviarPushDepositoConfirmado: jest.fn() }));
jest.mock('../../services/formatacao_service', () => ({ formatarValorReais: (v) => String(v) }));
jest.mock('../../models/lulu/model_lulu_taxa_inserir', () => ({ inserir: jest.fn() }));
jest.mock('../../models/lulu/model_lulu_config_buscar', () => ({ getConfig: jest.fn().mockResolvedValue({ taxa_pix_percentual: '0' }) }));

const efi = require('../../services/efi_pix');
const { registrarErro } = require('../../services/erros_service');
const { withTransaction } = require('../../database/transaction');
const BuscarDeposito = require('../../models/depositos/model_deposito_buscar_por_txid');
const BuscarSaque = require('../../models/saques/model_saque_buscar_por_e2e');
const ConfirmarSaque = require('../../models/saques/model_saque_confirmar');
const FalharSaque = require('../../models/saques/model_saque_falhar');
const AtualizarCarteira = require('../../models/endpoints/model_atualizar_saldo_carteira');
const MarcarManual = require('../../models/saques/model_saque_aguardando_manual');
const { enviarAlertaSaque } = require('../../services/saque_alerta_service');
const controller = require('../../controllers/depositos/controller_webhook_pix_efi');

// Conexão falsa: o SELECT ... FOR UPDATE devolve o saldo atual.
let saldoNoBanco;
const conn = { execute: jest.fn(async (sql) => (sql.includes('FOR UPDATE') ? [[{ saldo: saldoNoBanco }]] : [{ affectedRows: 1 }])) };

function chamar(body) {
    const res = { status() { return this; }, json: jest.fn() };
    return controller.receberWebhook({ headers: {}, body }, res);
}

const DEPOSITO = { id: 7, usuario_id: 42, valor_deposito: '50.00', status_deposito: 'Processando', cpf: '12345678900' };

beforeEach(() => {
    jest.clearAllMocks();
    saldoNoBanco = '10.00000000';
    withTransaction.mockImplementation((cb) => cb(conn));
});

describe('webhook Pix recebido (depósito)', () => {
    test('webhook forjado (Efí não confirma pagamento) NÃO credita nada', async () => {
        BuscarDeposito.getDepositoPorTxid.mockResolvedValue(DEPOSITO);
        efi.consultarCobrancaPix.mockResolvedValue({ status: 'ATIVA', pix: [] });

        await chamar({ pix: [{ txid: 'TX1', endToEndId: 'E1', valor: '100000.00', pagador: { cpf: '12345678900' } }] });

        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
    });

    test('valor do webhook é ignorado — credita o valor confirmado na Efí (= valor do depósito)', async () => {
        BuscarDeposito.getDepositoPorTxid.mockResolvedValue(DEPOSITO);
        efi.consultarCobrancaPix.mockResolvedValue({ status: 'CONCLUIDA', pix: [{ endToEndId: 'E1', valor: '50.00', pagador: { cpf: '12345678900' } }] });

        await chamar({ pix: [{ txid: 'TX1', endToEndId: 'E1', valor: '100000.00' }] });

        expect(AtualizarCarteira.updateCarteira).toHaveBeenCalledWith('60', 42, conn);
    });

    test('Efí confirma valor diferente do depósito: não credita e abre ticket de conciliação', async () => {
        BuscarDeposito.getDepositoPorTxid.mockResolvedValue(DEPOSITO);
        efi.consultarCobrancaPix.mockResolvedValue({ status: 'CONCLUIDA', pix: [{ endToEndId: 'E1', valor: '49.00' }] });

        await chamar({ pix: [{ txid: 'TX1', endToEndId: 'E1', valor: '50.00' }] });

        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
        expect(registrarErro).toHaveBeenCalledWith(expect.objectContaining({ usuarioId: 42, rota: '/api/pix/webhook' }));
    });

    test('Efí fora do ar: não credita e abre ticket (pagamento real não pode se perder em silêncio)', async () => {
        BuscarDeposito.getDepositoPorTxid.mockResolvedValue(DEPOSITO);
        efi.consultarCobrancaPix.mockRejectedValue(new Error('ECONNRESET'));

        await chamar({ pix: [{ txid: 'TX1', endToEndId: 'E1', valor: '50.00' }] });

        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
        expect(registrarErro).toHaveBeenCalled();
    });

    test('saldo é lido travado dentro da transação (não fora dela)', async () => {
        BuscarDeposito.getDepositoPorTxid.mockResolvedValue(DEPOSITO);
        efi.consultarCobrancaPix.mockResolvedValue({ status: 'CONCLUIDA', pix: [{ endToEndId: 'E1', valor: '50.00' }] });

        await chamar({ pix: [{ txid: 'TX1', endToEndId: 'E1', valor: '50.00' }] });

        expect(conn.execute).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), [42]);
    });
});

describe('webhook Pix enviado (saque)', () => {
    const SAQUE = { usuario_id: 42, valor_saque: '30.00', status_saque: 'Processando' };

    test('"NAO_REALIZADO" forjado com Efí dizendo REALIZADO: confirma o saque e NÃO devolve o valor', async () => {
        BuscarSaque.getSaquePorE2e.mockResolvedValue(SAQUE);
        efi.consultarPixEnviado.mockResolvedValue({ status: 'REALIZADO' });

        await chamar({ pagamentos: [{ endToEndId: 'E2', status: 'NAO_REALIZADO' }] });

        expect(ConfirmarSaque.confirmarPorE2e).toHaveBeenCalledWith('E2');
        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
    });

    test('Efí recusa (limite diário R$ 0,00): saque fica pendente pro manual, NÃO devolve e avisa no Telegram', async () => {
        BuscarSaque.getSaquePorE2e.mockResolvedValue({ ...SAQUE, id: 12, chave_pix: '11999999999' });
        efi.consultarPixEnviado.mockResolvedValue({ status: 'NAO_REALIZADO' });
        MarcarManual.marcarAguardandoManual.mockResolvedValue({ affectedRows: 1 });

        await chamar({ pix: [{ endToEndId: 'E2', status: 'NAO_REALIZADO', gnExtras: { erro: { codigo: 'EFIDLE', motivo: 'seu limite disponível para o dia de hoje é R$ 0,00' } } }] });

        expect(MarcarManual.marcarAguardandoManual).toHaveBeenCalledWith(12);
        expect(FalharSaque.falharPorE2e).not.toHaveBeenCalled();
        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
        expect(enviarAlertaSaque).toHaveBeenCalledTimes(1);
        const texto = enviarAlertaSaque.mock.calls[0][0];
        expect(texto).toMatch(/transferência manual/);
        expect(texto).toMatch(/limite disponível/);
        expect(texto).toMatch(/11999999999/);
        expect(texto).toMatch(/#12/);
    });

    test('notificação repetida da recusa não manda alerta de novo', async () => {
        BuscarSaque.getSaquePorE2e.mockResolvedValue({ ...SAQUE, id: 12 });
        efi.consultarPixEnviado.mockResolvedValue({ status: 'NAO_REALIZADO' });
        MarcarManual.marcarAguardandoManual.mockResolvedValue({ affectedRows: 0 });

        await chamar({ pagamentos: [{ endToEndId: 'E2', status: 'NAO_REALIZADO' }] });

        expect(enviarAlertaSaque).not.toHaveBeenCalled();
        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
    });

    test('Efí ainda EM_PROCESSAMENTO: não mexe em nada', async () => {
        BuscarSaque.getSaquePorE2e.mockResolvedValue(SAQUE);
        efi.consultarPixEnviado.mockResolvedValue({ status: 'EM_PROCESSAMENTO' });

        await chamar({ pagamentos: [{ endToEndId: 'E2', status: 'NAO_REALIZADO' }] });

        expect(ConfirmarSaque.confirmarPorE2e).not.toHaveBeenCalled();
        expect(AtualizarCarteira.updateCarteira).not.toHaveBeenCalled();
    });
});
