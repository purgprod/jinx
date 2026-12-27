// controllers/usuarios/controller_habilitar_financeiro_usuarios.js

const UsuariosHabilitarFinanceiroModel = require('../../models/usuarios/model_habilitar_financeiro_usuarios');
const logger = require('../../logger');

class UsuariosHabilitarFinanceiroController {

    // Endpoint para habilitar o módulo Financeiro de um usuário
    static async habilitarFinanceiro(req, res) {
        const id = req.params.id;

        try {
            await UsuariosHabilitarFinanceiroModel.habilitarFinanceiro(id);
            res.status(200).json({ message: 'Módulo Financeiro habilitado com sucesso' });
        } catch (error) {
            logger.error('Erro ao habilitar o módulo Financeiro do usuário:', error);
            res.status(500).json({ error: 'Erro ao habilitar o módulo Financeiro do usuário' });
        }
    }
}

module.exports = UsuariosHabilitarFinanceiroController;
