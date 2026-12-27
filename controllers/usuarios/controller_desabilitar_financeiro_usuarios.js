// controllers/usuarios/controller_desabilitar_financeiro_usuarios.js

const UsuariosDesabilitarFinanceiroModel = require('../../models/usuarios/model_desabilitar_financeiro_usuarios');
const logger = require('../../logger');

class UsuariosDesabilitarFinanceiroController {

    // Endpoint para desabilitar o módulo Financeiro de um usuário
    static async desabilitarFinanceiro(req, res) {
        const id = req.params.id;

        try {
            await UsuariosDesabilitarFinanceiroModel.desabilitarFinanceiro(id);
            res.status(200).json({ message: 'Módulo Financeiro desabilitado com sucesso' });
        } catch (error) {
            logger.error('Erro ao desabilitar o módulo Financeiro do usuário:', error);
            res.status(500).json({ error: 'Erro ao desabilitar o módulo Financeiro do usuário' });
        }
    }
}

module.exports = UsuariosDesabilitarFinanceiroController;
