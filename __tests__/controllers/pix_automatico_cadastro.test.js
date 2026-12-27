// Débito automático: não deixa autorizar com cadastro incompleto e diz ao
// front exatamente o que falta (antes passava sem endereço e a primeira
// cobrança falhava dias depois — usuário 8, 22/10/2026).
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('../../models/pix_automatico/model_pix_automatico', () => ({
    buscarObjetivoDoUsuario: jest.fn(), metasAtivas: jest.fn(), buscarRecorrenciaViva: jest.fn(),
    buscarUsuario: jest.fn(), inserirRecorrencia: jest.fn(), inserirEvento: jest.fn(), registrarEvento: jest.fn(),
}));
jest.mock('../../services/efi_pix_automatico', () => ({}));
jest.mock('../../services/erros_service', () => ({ registrarErro: jest.fn() }));
jest.mock('../../services/push_service', () => ({}));
jest.mock('../../services/objetivos_service', () => ({}));
jest.mock('../../services/liga_service', () => ({}));
jest.mock('../../services/compra_pins_usuario_service', () => ({}));
jest.mock('../../services/formatacao_service', () => ({ formatarValorReais: (v) => String(v) }));
jest.mock('../../database/transaction', () => ({ withTransaction: jest.fn() }));
jest.mock('../../models/assinaturas/model_update_assinatura_cliente', () => ({}));
jest.mock('../../models/lulu/model_lulu_config_buscar', () => ({}));
jest.mock('../../models/rotinas/model_poppy_buscar_usuarios_e_carteiras', () => ({}));

process.env.PIX_AUTOMATICO_ATIVO = 'true';
const Model = require('../../models/pix_automatico/model_pix_automatico');
const Service = require('../../services/pix_automatico_service');

const COMPLETO = {
    status_ativo: 1, cpf: '529.982.247-25', nome_completo: 'FULANO DE TAL', email: 'f@x.com',
    cep: '02725-050', logradouro: 'Rua Santo Ubaldo', numero_da_rua: 28, bairro: 'Limão', cidade: 'São Paulo', estado: 'SP',
};

describe('camposFaltandoParaPixAuto', () => {
    test('cadastro completo não falta nada', () => {
        expect(Service.camposFaltandoParaPixAuto(COMPLETO)).toEqual([]);
    });

    test('sem endereço (caso real): lista CEP, rua, número, bairro, cidade e estado', () => {
        const u = { ...COMPLETO, cep: null, logradouro: null, numero_da_rua: null, bairro: null, cidade: null, estado: null };
        expect(Service.camposFaltandoParaPixAuto(u).map((f) => f.campo))
            .toEqual(['cep', 'logradouro', 'numero_da_rua', 'bairro', 'cidade', 'estado']);
    });

    test('valores em branco ou malformados contam como faltando', () => {
        const u = { ...COMPLETO, cep: '1234', estado: 'São Paulo', bairro: '   ', cpf: '111.111.111-11' };
        expect(Service.camposFaltandoParaPixAuto(u).map((f) => f.campo)).toEqual(['cpf', 'cep', 'bairro', 'estado']);
    });
});

describe('iniciarAutorizacao com cadastro incompleto', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        Model.buscarObjetivoDoUsuario.mockResolvedValue({ status_ativo: 1, objetivo_completo: 0 });
        Model.metasAtivas.mockResolvedValue([{ objetivo_completo: 0, objetivo_investir: '370.33' }]);
        Model.buscarRecorrenciaViva.mockResolvedValue(null);
    });

    test('recusa com 422, mensagem legível e lista de campos — sem criar recorrência', async () => {
        Model.buscarUsuario.mockResolvedValue({ ...COMPLETO, cep: '', logradouro: null, numero_da_rua: null });

        const erro = await Service.iniciarAutorizacao(8, 87, 1).catch((e) => e);

        expect(erro).toBeInstanceOf(Service.PixAutoErro);
        expect(erro.status).toBe(422);
        expect(erro.codigo).toBe('cadastro_incompleto');
        expect(erro.message).toBe('Para ativar o débito automático, complete no seu perfil: CEP, rua e número.');
        expect(erro.extras.campos_faltando).toEqual([
            { campo: 'cep', rotulo: 'CEP' },
            { campo: 'logradouro', rotulo: 'rua' },
            { campo: 'numero_da_rua', rotulo: 'número' },
        ]);
        expect(Model.inserirRecorrencia).not.toHaveBeenCalled();
    });

    test('um campo só: mensagem no singular, sem "e"', async () => {
        Model.buscarUsuario.mockResolvedValue({ ...COMPLETO, email: '' });
        const erro = await Service.iniciarAutorizacao(8, 87, 1).catch((e) => e);
        expect(erro.message).toBe('Para ativar o débito automático, complete no seu perfil: e-mail.');
    });
});

describe('controller devolve campos_faltando pro front', () => {
    test('resposta JSON inclui error, codigo e campos_faltando', async () => {
        jest.resetModules();
        jest.doMock('../../services/pix_automatico_service', () => {
            const real = jest.requireActual('../../services/pix_automatico_service');
            return { ...real, iniciarAutorizacao: jest.fn().mockRejectedValue(
                new real.PixAutoErro('cadastro_incompleto', 'Para ativar o débito automático, complete no seu perfil: CEP.', 422,
                    { campos_faltando: [{ campo: 'cep', rotulo: 'CEP' }] })) };
        });
        jest.doMock('express-validator', () => ({ validationResult: () => ({ isEmpty: () => true, array: () => [] }) }));
        const Controller = require('../../controllers/pix_automatico/controller_pix_automatico');
        const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };

        await Controller.autorizar({ session: { user: { id: 8 } }, body: { objetivo_id: 87, dia: 1 } }, res);

        expect(res.statusCode).toBe(422);
        expect(res.body).toEqual({
            error: 'Para ativar o débito automático, complete no seu perfil: CEP.',
            codigo: 'cadastro_incompleto',
            campos_faltando: [{ campo: 'cep', rotulo: 'CEP' }],
        });
    });
});
