// Débito automático: quando a tentativa de débito no banco do cliente não
// passa, a Purg pede nova tentativa (até 3, em até 7 dias do vencimento),
// avisa o cliente e o Telegram. Caso real: usuário 8, débito de 03/11/2026
// expirou e nada aconteceu.
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('../../models/pix_automatico/model_pix_automatico', () => ({
    registrarEvento: jest.fn(), existeEventoDaCobranca: jest.fn().mockResolvedValue(false),
    atualizarObservacaoCobranca: jest.fn(), transicionarCobranca: jest.fn(), buscarObjetivo: jest.fn().mockResolvedValue({ objetivo_descricao: 'Patrimônio' }),
}));
jest.mock('../../services/efi_pix_automatico', () => ({ detalharCobranca: jest.fn(), solicitarRetentativa: jest.fn() }));
jest.mock('../../services/erros_service', () => ({ registrarErro: jest.fn() }));
jest.mock('../../services/push_service', () => ({ enviarPushTemplate: jest.fn() }));
jest.mock('../../services/infra_alerta_service', () => ({ enviarAlertaInfra: jest.fn() }));
jest.mock('../../services/objetivos_service', () => ({}));
jest.mock('../../services/liga_service', () => ({}));
jest.mock('../../services/compra_pins_usuario_service', () => ({}));
jest.mock('../../services/formatacao_service', () => ({ formatarValorReais: (v) => String(Number(v).toFixed(2)).replace('.', ',') }));
jest.mock('../../database/transaction', () => ({ withTransaction: jest.fn() }));
jest.mock('../../models/assinaturas/model_update_assinatura_cliente', () => ({}));
jest.mock('../../models/lulu/model_lulu_config_buscar', () => ({}));
jest.mock('../../models/rotinas/model_poppy_buscar_usuarios_e_carteiras', () => ({}));

const Model = require('../../models/pix_automatico/model_pix_automatico');
const Efi = require('../../services/efi_pix_automatico');
const { enviarPushTemplate } = require('../../services/push_service');
const { enviarAlertaInfra } = require('../../services/infra_alerta_service');
const S = require('../../services/pix_automatico_service');

const dia = (iso) => new Date(`${iso}T09:00:00`);

// Resposta real da Efí pro usuário 8 em 04/11/2026 (antes do pedido manual).
function cobrancaLuan(tentativasExtras = []) {
    return {
        status: 'ATIVA', politicaRetentativa: 'PERMITE_3R_7D',
        calendario: { dataDeVencimento: '2026-11-01' }, valor: { original: '370.33' },
        tentativas: [
            { tipo: 'AGND', dataLiquidacao: '2026-11-03', status: 'EXPIRADA' },
            ...tentativasExtras,
        ],
    };
}

describe('dias úteis bancários', () => {
    test('Finados (02/11), fins de semana e feriados móveis não são dia útil', () => {
        expect(S.ehDiaUtilBancario(dia('2026-11-02'))).toBe(false);   // Finados (segunda)
        expect(S.ehDiaUtilBancario(dia('2026-11-01'))).toBe(false);   // domingo
        expect(S.ehDiaUtilBancario(dia('2026-02-16'))).toBe(false);   // Carnaval 2026 (segunda)
        expect(S.ehDiaUtilBancario(dia('2026-04-03'))).toBe(false);   // Sexta-feira Santa 2026
        expect(S.ehDiaUtilBancario(dia('2026-06-04'))).toBe(false);   // Corpus Christi 2026
        expect(S.ehDiaUtilBancario(dia('2026-11-05'))).toBe(true);
    });

    test('próximo dia útil pula fim de semana e feriado', () => {
        expect(S.proximoDiaUtil(dia('2026-11-04'))).toEqual(new Date(2026, 10, 5));  // qua → qui
        expect(S.proximoDiaUtil(dia('2026-11-06'))).toEqual(new Date(2026, 10, 9));  // sex → seg
        expect(S.proximoDiaUtil(dia('2026-11-13'))).toEqual(new Date(2026, 10, 16)); // sex → seg (15/11 domingo)
        expect(S.proximoDiaUtil(dia('2026-11-19'))).toEqual(new Date(2026, 10, 23)); // qui → seg (20/11 Consciência Negra, sex)
    });
});

describe('planejarRetentativa', () => {
    test('caso do Luan em 04/11: pede nova tentativa para 05/11 (1ª de 3)', () => {
        expect(S.planejarRetentativa(cobrancaLuan(), dia('2026-11-04'))).toEqual({ data: '2026-11-05', numero: 1 });
    });

    test('com nova tentativa já solicitada/agendada, não pede outra', () => {
        expect(S.planejarRetentativa(cobrancaLuan([{ tipo: 'NTAG', status: 'SOLICITADA' }]), dia('2026-11-04'))).toBeNull();
        expect(S.planejarRetentativa(cobrancaLuan([{ tipo: 'NTAG', status: 'AGENDADA' }]), dia('2026-11-04'))).toBeNull();
    });

    test('nova tentativa também falhou e ainda há prazo: pede a próxima (2ª)', () => {
        const d = cobrancaLuan([{ tipo: 'NTAG', dataLiquidacao: '2026-11-04', status: 'EXPIRADA' }]);
        expect(S.planejarRetentativa(d, dia('2026-11-05'))).toEqual({ data: '2026-11-06', numero: 2 });
    });

    test('3 novas tentativas já usadas: esgotado por limite', () => {
        const d = cobrancaLuan(['2026-11-05', '2026-11-06', '2026-11-07'].map((x) => ({ tipo: 'NTAG', dataLiquidacao: x, status: 'EXPIRADA' })));
        expect(S.planejarRetentativa(d, dia('2026-11-07'))).toEqual({ esgotado: 'limite' });
    });

    test('próximo dia útil fora dos 7 dias após o vencimento: esgotado por prazo (Luan, se 05/11 falhar)', () => {
        // vencimento 01/11 → limite 08/11; em 06/11 (sex) o próximo dia útil é 09/11 (seg)
        const d = cobrancaLuan([{ tipo: 'NTAG', dataLiquidacao: '2026-11-05', status: 'EXPIRADA' }]);
        expect(S.planejarRetentativa(d, dia('2026-11-06'))).toEqual({ esgotado: 'prazo' });
        // vencimento mais tarde, com prazo sobrando: 09/11 ainda vale
        expect(S.planejarRetentativa({ ...d, calendario: { dataDeVencimento: '2026-11-03' } }, dia('2026-11-06'))).toEqual({ data: '2026-11-09', numero: 2 });
    });

    test('nada a fazer: paga, ainda sem falha, ou política sem retentativa', () => {
        expect(S.planejarRetentativa(cobrancaLuan([{ tipo: 'NTAG', status: 'LIQUIDADA' }]), dia('2026-11-04'))).toBeNull();
        expect(S.planejarRetentativa({ ...cobrancaLuan(), tentativas: [{ tipo: 'AGND', status: 'AGENDADA' }] }, dia('2026-11-02'))).toBeNull();
        expect(S.planejarRetentativa({ ...cobrancaLuan(), politicaRetentativa: 'NAO_PERMITE' }, dia('2026-11-04'))).toBeNull();
        expect(S.planejarRetentativa({ ...cobrancaLuan(), status: 'CONCLUIDA' }, dia('2026-11-04'))).toBeNull();
    });
});

describe('sincronizarCobranca com tentativa expirada', () => {
    const cobr = { id: 8, recorrencia_id: 9, usuario_id: 8, objetivo_id: 87, txid: 'PURGAUTO000000092026110100', valor: '370.33', status: 'ATIVA' };

    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers({ now: dia('2026-11-04'), doNotFake: ['nextTick', 'setImmediate'] });
    });
    afterEach(() => jest.useRealTimers());

    test('pede a nova tentativa na Efí, avisa o cliente por push e o time no Telegram', async () => {
        Efi.detalharCobranca.mockResolvedValue(cobrancaLuan());
        Efi.solicitarRetentativa.mockResolvedValue({});

        expect(await S.sincronizarCobranca(cobr, 'cron')).toBe('retentativa_solicitada');

        expect(Efi.solicitarRetentativa).toHaveBeenCalledWith('PURGAUTO000000092026110100', '2026-11-05');
        expect(enviarPushTemplate).toHaveBeenCalledWith('pix_auto_retentativa',
            { valor: '370,33', objetivo: 'Patrimônio', data: '05/11/2026' }, { usuario_id: 8 });
        expect(enviarAlertaInfra).toHaveBeenCalledWith(expect.stringContaining('05/11/2026'));
        expect(Model.registrarEvento).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'retentativa_solicitada' }));
    });

    test('esgotado: avisa uma vez só (não repete a cada 30 min)', async () => {
        Efi.detalharCobranca.mockResolvedValue(cobrancaLuan(['a', 'b', 'c'].map(() => ({ tipo: 'NTAG', status: 'EXPIRADA' }))));

        Model.existeEventoDaCobranca.mockResolvedValueOnce(false);
        expect(await S.sincronizarCobranca(cobr, 'cron')).toBe('retentativas_esgotadas');
        expect(enviarPushTemplate).toHaveBeenCalledWith('pix_auto_falha', expect.any(Object), { usuario_id: 8 });

        jest.clearAllMocks();
        Model.existeEventoDaCobranca.mockResolvedValueOnce(true);
        await S.sincronizarCobranca(cobr, 'cron');
        expect(enviarPushTemplate).not.toHaveBeenCalled();
        expect(enviarAlertaInfra).not.toHaveBeenCalled();
    });

    test('Efí recusa o pedido: não avisa o cliente, abre alerta pra equipe', async () => {
        Efi.detalharCobranca.mockResolvedValue(cobrancaLuan());
        Efi.solicitarRetentativa.mockRejectedValue(new Error('data inválida'));

        expect(await S.sincronizarCobranca(cobr, 'cron')).toBe('erro_retentativa');
        expect(enviarPushTemplate).not.toHaveBeenCalled();
        expect(Model.registrarEvento).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'alerta', nivel: 'error' }));
    });
});
