// controllers/endpoints/controller_pins_usuario.js

const PinsUsuarioModel = require('../../models/endpoints/model_pins_usuario');
const logger = require('../../logger');

class PinsUsuarioController {

    /**
     * Handler para GET /pins/:usuario_id
     * Gerencia a requisição de listagem de ativos do usuário.
     */
    static async getPinsUsuario(req, res) {
        // 1. Extração semântica do parâmetro. 
        // Se a rota for /pins/:id, use req.params.id. Se for /pins/:usuario_id, use req.params.usuario_id.
        const { id: usuario_id } = req.params;

        // Early return: Validação básica de input antes de onerar o banco/model
        if (!usuario_id) {
            return res.status(400).json({ 
                status: 'error',
                message: 'O parâmetro usuario_id é obrigatório.' 
            });
        }

        try {
            const dadosPinsUsuario = await PinsUsuarioModel.getPinsUsuario(usuario_id);

            // Lista vazia é um resultado válido (usuário sem nenhum investimento
            // ainda, ex.: conta nova) — não é um erro, então sempre 200. Antes
            // isso voltava 404, e o frontend tratava qualquer !response.ok como
            // erro de verdade, gerando um erro toda vez que alguém sem pins
            // ainda abria a tela de Patrimônio.
            return res.status(200).json({
                status: 'success',
                results: dadosPinsUsuario.length,
                data: dadosPinsUsuario
            });

        } catch (error) {
            // Log detalhado para debug interno
            logger.error(`[PinsUsuarioController] Erro operacional no ID ${usuario_id}: ${error.stack}`);
            
            // Status 500: Internal Server Error - Erro inesperado (banco fora, erro de sintaxe, etc).
            // Retornamos uma mensagem genérica para não expor detalhes da infraestrutura.
            return res.status(500).json({ 
                status: 'error',
                message: 'Ocorreu um erro interno ao processar a consulta de pins.' 
            });
        }
    }
}

module.exports = PinsUsuarioController;
