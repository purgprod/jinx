// Login por senha precisa recusar conta inativa (o por biometria já recusava).
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
jest.mock('../../models/endpoints/model_autenticacao_purg', () => ({ findUserByEmail: jest.fn() }));
jest.mock('bcrypt', () => ({ compare: jest.fn() }));

const bcrypt = require('bcrypt');
const userModel = require('../../models/endpoints/model_autenticacao_purg');
const { login } = require('../../controllers/endpoints/controller_autenticacao_purg');

function fakeRes() {
    return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}
const req = () => ({ body: { email: 'scout@purg.com.br', password: 'qualquer' }, session: {} });
const USUARIO = { usuario_id: 29, email: 'scout@purg.com.br', apelido: 'Scout', password: 'hash' };

beforeEach(() => jest.clearAllMocks());

test('conta inativa com senha certa: 403 e sem criar sessão', async () => {
    userModel.findUserByEmail.mockResolvedValue({ ...USUARIO, status_ativo: 0 });
    bcrypt.compare.mockResolvedValue(true);
    const r = req(), res = fakeRes();
    await login(r, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/desativada/);
    expect(r.session.user).toBeUndefined();
});

test('conta inativa com senha errada: 401 genérico (não revela que a conta existe)', async () => {
    userModel.findUserByEmail.mockResolvedValue({ ...USUARIO, status_ativo: 0 });
    bcrypt.compare.mockResolvedValue(false);
    const res = fakeRes();
    await login(req(), res);
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toBe('E-mail ou senha inválidos');
});

test('conta ativa entra normalmente', async () => {
    userModel.findUserByEmail.mockResolvedValue({ ...USUARIO, status_ativo: 1 });
    bcrypt.compare.mockResolvedValue(true);
    const r = req(), res = fakeRes();
    await login(r, res);
    expect(res.statusCode).toBe(200);
    expect(r.session.user.id).toBe(29);
});
