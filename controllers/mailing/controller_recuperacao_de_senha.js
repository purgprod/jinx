const { enviarEmail } = require('../../mailer');
const { gerarTemplateSenha } = require('../../templates/template_recuperacao_de_senha');
const userModel = require('../../models/endpoints/model_autenticacao_purg');
const { emitirCodigo } = require('../../services/recuperacao_senha_service');
const logger = require('../../logger');

/**
 * Processa o fluxo de recuperacao de senha:
 * busca o usuario, gera um código de 6 dígitos (válido por 15 min, guardado
 * separado da senha) e envia o e-mail. A senha atual NÃO muda aqui — só em
 * /api/v1/nova-senha, depois do código validado (ver services/recuperacao_senha_service.js).
 * @param {string} emailUsuario - O e-mail de destino.
 * @returns {{ sucesso: boolean, usuarioEncontrado: boolean }}
 */
async function fluxoRecuperacao(emailUsuario) {
    logger.info(`Iniciando processo de recuperacao de senha para: ${emailUsuario}`);

    try {
        // Busca o usuario pelo e-mail
        const usuario = await userModel.findUserByEmail(emailUsuario);

        if (!usuario) {
            logger.warn(`Recuperacao de senha: e-mail nao encontrado: ${emailUsuario}`);
            return { sucesso: false, usuarioEncontrado: false };
        }

        const codigo = await emitirCodigo(usuario.usuario_id);
        logger.info(`Código de recuperação emitido para o usuario ID: ${usuario.usuario_id}`);

        // Envia o e-mail com o código
        const html = gerarTemplateSenha(codigo);
        const enviado = await enviarEmail(emailUsuario, 'Recuperação de Senha - Purg', html);

        if (enviado) {
            logger.info(`E-mail de recuperacao enviado com sucesso para: ${emailUsuario}`);
            return { sucesso: true, usuarioEncontrado: true };
        } else {
            logger.error(`Falha no envio do e-mail para: ${emailUsuario}`);
            return { sucesso: false, usuarioEncontrado: true };
        }

    } catch (error) {
        logger.error(`Erro critico no fluxo de recuperacao: ${error.message}`);
        return { sucesso: false, usuarioEncontrado: true };
    }
}

module.exports = { fluxoRecuperacao };
