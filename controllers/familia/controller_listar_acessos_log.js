const AcessosLogModel = require('../../models/familia/model_acessos_log');
const logger          = require('../../logger');

// Permite ao tutelado ver quando cada guardião acessou (entrou como) a conta dele.
async function listarAcessosLog(req, res) {
    const tuteladoId = req.session.user.id;

    try {
        const acessos = await AcessosLogModel.listarPorTutelado(tuteladoId);
        return res.status(200).json({ success: true, acessos });
    } catch (err) {
        logger.error(`Erro ao listar log de acessos do tutelado ${tuteladoId}: ${err.message}`);
        return res.status(500).json({ success: false, message: 'Erro no servidor.' });
    }
}

module.exports = { listarAcessosLog };
