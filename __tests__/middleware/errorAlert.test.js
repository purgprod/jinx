jest.mock('../../logger', () => ({
    info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false,
}));
jest.mock('../../services/erros_service', () => ({
    registrarErro: jest.fn(),
}));

const { registrarErro } = require('../../services/erros_service');
const { errorAlertMiddleware } = require('../../middleware/errorAlert');

function fakeRes(locals = {}) {
    return {
        headersSent: false,
        locals,
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json: jest.fn(),
    };
}

describe('errorAlertMiddleware', () => {
    const req = { path: '/api/v1/saque/9', method: 'POST', body: { valor: 10 }, session: { user: { id: 9 } } };

    test('erro antes do errorResponseMiddleware: registra ticket e responde JSON com ticket_id e impacto', async () => {
        registrarErro.mockResolvedValue({ ticketId: 42, impacto: 'Usuário não consegue sacar' });
        const res = fakeRes();

        await errorAlertMiddleware(new Error('boom'), req, res, jest.fn());

        expect(res.statusCode).toBe(500);
        expect(res.json).toHaveBeenCalledWith({ error: 'Erro interno do servidor.', ticket_id: 42, impacto: 'Usuário não consegue sacar' });
    });

    test('falha ao registrar o ticket não impede a resposta JSON', async () => {
        registrarErro.mockRejectedValue(new Error('banco fora'));
        const res = fakeRes();

        await errorAlertMiddleware(new Error('boom'), req, res, jest.fn());

        expect(res.statusCode).toBe(500);
        expect(res.json).toHaveBeenCalledWith({ error: 'Erro interno do servidor.', ticket_id: null, impacto: null });
    });

    test('erro 4xx (entrada inválida do cliente) não vira ticket', async () => {
        const res = fakeRes();
        const err = Object.assign(new Error('JSON malformado'), { status: 400 });

        await errorAlertMiddleware(err, req, res, jest.fn());

        expect(registrarErro).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(400);
    });
});
