// Push do Financeiro só com o básico: contas vencendo/atrasadas (texto curto)
// e aviso de resumo pronto. Fluxo de caixa, perguntas e afins não viram push.
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('../../models/usuarios/model_habilitar_financeiro_usuarios', () => ({ listarUsuariosHabilitados: jest.fn() }));
jest.mock('../../services/sona_financeiro_service', () => ({ chamarSona: jest.fn() }));
jest.mock('../../services/push_service', () => ({ enviarPush: jest.fn() }));

const Users = require('../../models/usuarios/model_habilitar_financeiro_usuarios');
const { chamarSona } = require('../../services/sona_financeiro_service');
const { enviarPush } = require('../../services/push_service');
const Controller = require('../../controllers/rotinas/controller_financeiro_avisos');
const { montarPushFinanceiro } = Controller;

test('conta vencendo/atrasada: vai o texto da Sona', () => {
    expect(montarPushFinanceiro({ tipo: 'atraso', texto: 'Financiamento (R$ 2.400,00, dia 20/12) está atrasada.' }))
        .toEqual({ titulo: 'Conta atrasada', corpo: 'Financiamento (R$ 2.400,00, dia 20/12) está atrasada.' });
});

test('resumo da semana/mês: só avisa que está pronto, sem os números', () => {
    const p = montarPushFinanceiro({ tipo: 'semana', texto: '📅 *Sua semana*\n\nEntrada: R$ 0,00\nGastos: R$ 319,81' });
    expect(p.titulo).toBe('Resumo da semana');
    expect(p.corpo).not.toMatch(/R\$/);
});

test.each(['caixa', 'volta', 'entrada', 'orcamento', 'plano', 'tipo_novo'])('"%s" não vira push', (tipo) => {
    expect(montarPushFinanceiro({ tipo, texto: 'qualquer' })).toBeNull();
});

test('tira negrito e quebras de linha e corta texto longo', () => {
    const p = montarPushFinanceiro({ tipo: 'vencimento', texto: '*Conta X*\n\nvence amanhã. ' + 'a'.repeat(300) });
    expect(p.corpo).not.toMatch(/[*\n]/);
    expect(p.corpo.length).toBeLessThanOrEqual(140);
    expect(p.corpo.endsWith('…')).toBe(true);
});

test('rotina manda só os básicos', async () => {
    Users.listarUsuariosHabilitados.mockResolvedValue([5]);
    chamarSona.mockResolvedValue({ data: { avisos: [
        { tipo: 'caixa', texto: '📉 *Fluxo de dezembro*\n...' },
        { tipo: 'atraso', texto: 'Conta atrasada.' },
        { tipo: 'entrada', texto: 'Caiu o Salário?' },
    ] } });
    const res = { json: jest.fn(), status() { return this; } };
    await Controller.executar({}, res);
    expect(enviarPush).toHaveBeenCalledTimes(1);
    expect(enviarPush).toHaveBeenCalledWith(5, 'Conta atrasada', 'Conta atrasada.', expect.objectContaining({ tipo: 'financeiro_atraso' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ enviados: 1, ignorados: 2 }));
});
