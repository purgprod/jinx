// controllers/endpoint/controller_dados_cadastro.js

const DadosCadastroModel = require('../../models/endpoints/model_dados_cadastro');
const logger = require('../../logger');

class DadosCadastroController {

   // Endpoint para obter os dados cadastrais do usuário
    static async getDadosCadastro(req, res) {
        const usuarioId = req.params.id;

        try {
            const dadosDadosCadastro = await DadosCadastroModel.getDadosCadastro(usuarioId);
            if (dadosDadosCadastro) {
                // O model faz SELECT * em users — hash de senha nunca sai pra
                // fora, nem pro próprio dono. senha_negociacao vira só
                // true/null (mesma "veracidade" de antes, caso o app use isso
                // pra saber se a senha de negociação já foi criada).
                const { password, ...semSenha } = dadosDadosCadastro;
                semSenha.senha_negociacao = dadosDadosCadastro.senha_negociacao ? true : null;
                res.status(200).json(semSenha);
	    } else {
                res.status(404).json({ message: 'Nenhum dado cadastral encontrado.' });
            }
        } catch (error) {
            logger.error(`Erro ao buscar os dados cadastrais para o usuário ID: ${usuarioId} - ${error.message}`);
            res.status(500).json({ error: 'Erro ao buscar os dados cadastrais.' });
        }
    }

}

module.exports = DadosCadastroController;

