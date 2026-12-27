jest.mock('../../database/database_purg', () => ({ promise: () => ({ query: jest.fn(), execute: jest.fn() }) }));
jest.mock('../../logger', () => ({
    info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false,
}));
jest.mock('../../services/infra_alerta_service', () => ({ enviarAlertaInfra: jest.fn() }));
// Não carrega o cron.js de verdade (registraria os cron.schedule no teste).
jest.mock('../../controllers/rotinas/cron', () => ({
    executarRotina: jest.fn(),
    BASE_URL: 'http://localhost:3000',
    CRON_REGISTRADO_EM: new Date(),
    ROTINAS_SEQUENCIAIS: [
        { id: 1, nome: 'A' }, { id: 7, nome: 'Pagamento rendimento' }, { id: 11, nome: 'Compra diária' },
    ],
}));

const { calcularPendentes } = require('../../controllers/rotinas/startup_catchup');

// Segunda 19/10/2026 e domingo 18/10/2026, horário local do servidor.
const seg = (hhmmss) => new Date(`2026-10-19T${hhmmss}`);
const dom = (hhmmss) => new Date(`2026-10-18T${hhmmss}`);
const sab = (hhmmss) => new Date(`2026-10-17T${hhmmss}`);

function estado({ cadeia, r14, r19, r17 }) {
    return {
        1: { ultima_execucao: cadeia }, 7: { ultima_execucao: cadeia }, 11: { ultima_execucao: cadeia },
        14: { ultima_execucao: r14 }, 19: { ultima_execucao: r19 }, 17: { ultima_execucao: r17 },
    };
}

function idsCadeia(r) { return r.pendentesCadeia.map(x => x.id); }

describe('calcularPendentes (catch-up de startup)', () => {
    test('restart no meio do dia com tudo em dia não roda nada (bug: rodava a 14 a cada restart)', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: seg('00:01:00'), r14: dom('23:58:00'), r19: seg('07:30:00'), r17: dom('11:49:36') }),
            registradoEm: seg('08:36:09'), agora: seg('08:36:12'),
        });
        expect(r).toEqual({ pendente14: false, pendentesCadeia: [], pendente19: false, pendente17: false });
    });

    test('restart ANTES do horário da cadeia não roda a cadeia (o cron vai rodar — senão pagaria em dobro)', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: dom('23:58:00'), r19: dom('07:30:00') }),
            registradoEm: seg('00:00:50'), agora: seg('00:00:53'),
        });
        expect(idsCadeia(r)).toEqual([]);
        expect(r.pendente14).toBe(false);
    });

    test('restart logo DEPOIS do horário da cadeia (cron perdeu o minuto) roda a cadeia', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: dom('23:58:00'), r19: dom('07:30:00') }),
            registradoEm: seg('00:01:30'), agora: seg('00:01:33'),
        });
        expect(idsCadeia(r)).toEqual([1, 7, 11]);
        expect(r.pendente14).toBe(false); // 14 rodou ontem 23:58, normal
        expect(r.pendente19).toBe(false); // 07:30 ainda não chegou
    });

    test('fora do ar das 23:50 à 00:30 roda a 14 e depois a cadeia inteira', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: sab('23:58:00'), r19: dom('07:30:00') }),
            registradoEm: seg('00:30:00'), agora: seg('00:30:03'),
        });
        expect(r.pendente14).toBe(true);
        expect(idsCadeia(r)).toEqual([1, 7, 11]);
    });

    test('cadeia interrompida no meio roda só o que faltou, sem resetar status (sem a 14)', () => {
        const est = estado({ cadeia: dom('00:01:00'), r14: sab('23:58:00'), r19: dom('07:30:00') });
        est[1].ultima_execucao = seg('00:01:00');
        const r = calcularPendentes({ estadoAtual: est, registradoEm: seg('00:02:30'), agora: seg('00:02:33') });
        expect(idsCadeia(r)).toEqual([7, 11]);
        expect(r.pendente14).toBe(false);
    });

    test('fora do ar a noite toda: restart 08:36 roda cadeia e PixAuto das 07:30', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: dom('23:58:00'), r19: dom('07:30:00') }),
            registradoEm: seg('08:36:09'), agora: seg('08:36:12'),
        });
        expect(idsCadeia(r)).toEqual([1, 7, 11]);
        expect(r.pendente19).toBe(true);
        expect(r.pendente14).toBe(false);
    });

    test('domingo antes das 08:00 não manda o resumo semanal (o cron vai mandar — senão WhatsApp em dobro)', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: sab('23:58:00'), r19: sab('07:30:00'), r17: new Date('2026-10-11T08:00:00') }),
            registradoEm: dom('07:00:00'), agora: dom('07:00:03'),
        });
        expect(r.pendente17).toBe(false);
        expect(r.pendente19).toBe(false);
    });

    test('domingo depois das 08:00, resumo da semana não enviado -> envia', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: dom('00:01:00'), r14: sab('23:58:00'), r19: dom('07:30:00'), r17: new Date('2026-10-11T08:00:00') }),
            registradoEm: dom('09:00:00'), agora: dom('09:00:03'),
        });
        expect(r.pendente17).toBe(true);
    });

    test('verificação horária (registradoEm = agora): processo no ar há dias mas a cadeia de hoje não disparou → roda (caso 24/10)', () => {
        const sab = (hhmmss) => new Date(`2026-10-24T${hhmmss}`);
        const sex = (hhmmss) => new Date(`2026-10-23T${hhmmss}`);
        const qui = (hhmmss) => new Date(`2026-10-22T${hhmmss}`);
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: sex('00:01:00'), r14: qui('23:58:00'), r19: sex('07:30:00') }),
            registradoEm: sab('13:20:00'), agora: sab('13:20:00'),
        });
        expect(idsCadeia(r)).toEqual([1, 7, 11]);
        expect(r.pendente14).toBe(true);   // o reset das 23:58 de ontem também não rodou
        expect(r.pendente19).toBe(true);
    });

    test('verificação horária às 07:20 não antecipa o PIX automático das 07:30', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: seg('00:01:00'), r14: dom('23:58:00'), r19: dom('07:30:00') }),
            registradoEm: seg('07:20:00'), agora: seg('07:20:00'),
        });
        expect(r).toEqual({ pendente14: false, pendentesCadeia: [], pendente19: false, pendente17: false });
    });

    test('resumo semanal nunca roda fora de domingo', () => {
        const r = calcularPendentes({
            estadoAtual: estado({ cadeia: seg('00:01:00'), r14: dom('23:58:00'), r19: seg('07:30:00'), r17: new Date('2026-10-11T08:00:00') }),
            registradoEm: seg('09:00:00'), agora: seg('09:00:03'),
        });
        expect(r.pendente17).toBe(false);
    });
});
