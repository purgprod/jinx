// O lembrete de saque pendente no Telegram precisa trazer a chave Pix —
// é com ela que o admin faz a transferência manual.
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('../../models/endpoints/model_saque_buscar_todos_pendentes', () => ({ getTodosPendentes: jest.fn() }));
jest.mock('../../services/saque_alerta_service', () => ({ enviarAlertaSaque: jest.fn() }));

const Model = require('../../models/endpoints/model_saque_buscar_todos_pendentes');
const { enviarAlertaSaque } = require('../../services/saque_alerta_service');
const Controller = require('../../controllers/rotinas/controller_lembrete_saque_pendente');

const res = () => ({ json: jest.fn(), status() { return this; } });

test('lembrete traz chave Pix, nome, valor e ID do saque', async () => {
    Model.getTodosPendentes.mockResolvedValue([{
        id: 13, usuario_id: 26, valor_saque: '80.00', chave_pix: '11947456008',
        nome_completo: 'FULANO DE TAL', data_criacao: new Date(Date.now() - 6 * 3600000),
    }]);
    await Controller.executar({}, res());
    const texto = enviarAlertaSaque.mock.calls[0][0];
    expect(texto).toMatch(/Pix: 11947456008/);
    expect(texto).toMatch(/FULANO DE TAL/);
    expect(texto).toMatch(/R\$ 80,00/);
    expect(texto).toMatch(/#13/);
    expect(texto).toMatch(/6h/);
});

test('sem chave no saque, avisa em vez de sair em branco', () => {
    const t = Controller.montarMensagem({ id: 1, usuario_id: 2, valor_saque: '10.00', chave_pix: null }, 1);
    expect(t).toMatch(/chave não registrada/);
});
