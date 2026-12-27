// Todo agendamento do cron.js precisa usar a tolerância de atraso e avisar
// quando uma execução for perdida — em 24/10/2026 o node-cron descartou
// todas as rotinas de horário fixo por um atraso de 11s (tolerância padrão
// de 1s) e ninguém ficou sabendo.
const agendamentos = [];
jest.mock('node-cron', () => ({
    schedule: jest.fn((expressao, tarefa, opcoes) => {
        const eventos = {};
        agendamentos.push({ expressao, tarefa, opcoes, eventos });
        return { on: (nome, fn) => { eventos[nome] = fn; } };
    }),
}));
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('../../database/database_purg', () => ({ promise: () => ({ execute: jest.fn(), query: jest.fn() }) }));
jest.mock('../../models/familia/model_convites', () => ({}));
jest.mock('../../models/familia/model_convites_guardiao', () => ({}));
jest.mock('../../models/familia/model_relacionamentos', () => ({}));
jest.mock('../../models/familia/model_permissoes', () => ({}));
jest.mock('../../models/eventos/model_eventos', () => ({}));
jest.mock('../../models/erros/model_erros_tickets', () => ({}));
jest.mock('../../services/infra_alerta_service', () => ({ enviarAlertaInfra: jest.fn() }));
jest.mock('../../controllers/rotinas/startup_catchup', () => ({ verificacaoPeriodica: jest.fn() }));

const { enviarAlertaInfra } = require('../../services/infra_alerta_service');
const { verificacaoPeriodica } = require('../../controllers/rotinas/startup_catchup');
require('../../controllers/rotinas/cron');

describe('agendamentos do cron.js', () => {
    test('todos usam tolerância de atraso de pelo menos 5 minutos', () => {
        expect(agendamentos.length).toBeGreaterThan(10);
        for (const a of agendamentos) {
            expect(a.opcoes?.missedExecutionTolerance).toBeGreaterThanOrEqual(5 * 60 * 1000);
        }
    });

    test('todos avisam no Telegram quando uma execução é perdida', () => {
        for (const a of agendamentos) expect(typeof a.eventos['execution:missed']).toBe('function');
        const cadeia = agendamentos.find((a) => a.expressao === '01 00 * * *');
        cadeia.eventos['execution:missed']({ date: new Date('2026-10-24T00:01:00-03:00') });
        expect(enviarAlertaInfra).toHaveBeenCalledWith(expect.stringContaining('01 00 * * *'));
    });

    test('executarRotina devolve true/false (o resumo do catch-up depende disso)', async () => {
        const axios = require('axios');
        const { executarRotina } = require('../../controllers/rotinas/cron');
        const ok = { data: { message: 'Rotinas executadas com sucesso' } };
        jest.spyOn(axios, 'put').mockResolvedValue({ data: { message: 'ok' } });
        jest.spyOn(axios, 'post').mockResolvedValue({ data: { message: 'ok' } });
        const rotina = { id: 7, nome: 'X', method: 'get', url: 'http://localhost:3000/x' };

        jest.spyOn(axios, 'get').mockResolvedValueOnce(ok);
        expect(await executarRotina(rotina)).toBe(true);
        jest.spyOn(axios, 'get').mockResolvedValueOnce({ data: { message: 'Erro' } });
        expect(await executarRotina(rotina)).toBe(false);
        jest.spyOn(axios, 'get').mockRejectedValueOnce(new Error('ECONNREFUSED'));
        expect(await executarRotina(rotina)).toBe(false);
    });

    test('existe a verificação de hora em hora e ela chama a rede de segurança', async () => {
        const v = agendamentos.find((a) => a.expressao === '20 * * * *');
        expect(v).toBeDefined();
        await v.tarefa();
        expect(verificacaoPeriodica).toHaveBeenCalled();
    });
});
