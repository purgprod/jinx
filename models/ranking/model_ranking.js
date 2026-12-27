// models/ranking/model_ranking.js
// Leitura da tabela ranking (mantida atualizada por trigger no banco).

const pool = require('../../database/database_purg');

const RankingModel = {
    /**
     * Retorna os usuários do ranking (pontos > 1) ordenados por posição
     * ascendente. Com `limit` definido, pagina via LIMIT/OFFSET — usado pela
     * rolagem infinita da tela de Ranking. Sem `limit`, devolve tudo (uso
     * interno/administrativo).
     * @returns {{ posicao, usuario_id, apelido, pontos, liga, avatar_id }[]}
     */
    async getRanking(limit, offset) {
        if (limit === undefined) {
            const [rows] = await pool.promise().execute(
                'SELECT posicao, usuario_id, apelido, pontos, liga, avatar_id FROM ranking WHERE pontos > 1 ORDER BY posicao ASC'
            );
            return rows;
        }
        const [rows] = await pool.promise().query(
            'SELECT posicao, usuario_id, apelido, pontos, liga, avatar_id FROM ranking WHERE pontos > 1 ORDER BY posicao ASC LIMIT ? OFFSET ?',
            [limit, offset ?? 0]
        );
        return rows;
    },

    /**
     * Ranking "resumido" pra aba Global: top 3 + até 2 posições acima e 2
     * abaixo do usuário (3 + 5 = 8), sempre mostrando EXATAMENTE 8 pessoas
     * quando o ranking tem gente suficiente — perto do topo ou do fim da
     * lista, "2 acima"/"2 abaixo" sozinho não preenche 8 (top-3 sobrepõe a
     * janela), então estende pro lado que ainda tem gente até fechar 8.
     * Se o usuário não estiver no ranking (0-1 pontos), devolve só o top 3.
     * `total` é a contagem REAL de pessoas no ranking inteiro (não só as
     * retornadas em `itens`) — o app usa isso pra avisar que a lista
     * mostrada é um recorte, não o ranking completo.
     * @returns {{ total: number, itens: object[] }}
     */
    async getRankingResumido(usuarioId) {
        const [totalRows] = await pool.promise().execute(
            'SELECT COUNT(*) AS total FROM ranking WHERE pontos > 1'
        );
        const total = Number(totalRows[0]?.total ?? 0);
        if (total === 0) return { total: 0, itens: [] };

        const [posRows] = await pool.promise().execute(
            'SELECT posicao FROM ranking WHERE usuario_id = ? AND pontos > 1 LIMIT 1',
            [usuarioId]
        );
        const posicaoUsuario = posRows[0]?.posicao ?? null;

        const TOP = 3;
        const ALVO = 8;
        const topFim = Math.min(TOP, total);

        const posicoes = new Set();
        for (let i = 1; i <= topFim; i++) posicoes.add(i);

        if (posicaoUsuario) {
            posicoes.add(posicaoUsuario);

            // Cresce 1 posição de cada vez, alternando abaixo/acima do
            // usuário, até fechar ALVO — pula sozinho posições que já
            // estão no set (ex.: top-3 sobrepondo a janela) sem exceder o
            // alvo, e usa o lado que ainda tem gente quando o outro já
            // bateu na borda (posição 1 ou na última posição do ranking).
            let baixo = posicaoUsuario;
            let cima = posicaoUsuario;
            let vez = 'baixo';
            while (posicoes.size < ALVO) {
                const candidatoBaixo = baixo + 1 <= total ? baixo + 1 : null;
                const candidatoCima = cima - 1 >= 1 ? cima - 1 : null;
                if (candidatoBaixo === null && candidatoCima === null) break;

                if (vez === 'baixo') {
                    if (candidatoBaixo !== null) { posicoes.add(candidatoBaixo); baixo = candidatoBaixo; }
                    else { posicoes.add(candidatoCima); cima = candidatoCima; }
                } else {
                    if (candidatoCima !== null) { posicoes.add(candidatoCima); cima = candidatoCima; }
                    else { posicoes.add(candidatoBaixo); baixo = candidatoBaixo; }
                }
                vez = vez === 'baixo' ? 'cima' : 'baixo';
            }
        }

        const listaPosicoes = [...posicoes];
        const placeholders = listaPosicoes.map(() => '?').join(', ');
        const [rows] = await pool.promise().execute(
            `SELECT posicao, usuario_id, apelido, pontos, liga, avatar_id
             FROM ranking
             WHERE pontos > 1 AND posicao IN (${placeholders})
             ORDER BY posicao ASC`,
            listaPosicoes
        );
        return { total, itens: rows };
    },

    /**
     * Ranking filtrado pelos usuários cujo celular está na lista informada
     * (contatos do celular de quem está pedindo), SEMPRE incluindo também o
     * próprio `usuarioId` — a pessoa raramente tem o próprio número salvo
     * nos contatos, então sem isso ela nunca apareceria na própria lista de
     * contatos. `celular` é salvo no banco sem o código do país (10-11
     * dígitos, só DDD+número) — os telefones recebidos aqui já devem vir
     * normalizados nesse mesmo formato.
     */
    async getRankingPorCelulares(celulares, usuarioId) {
        if (!celulares.length && !usuarioId) return [];

        const condicoes = [];
        const params = [];
        if (celulares.length) {
            condicoes.push(`u.celular IN (${celulares.map(() => '?').join(', ')})`);
            params.push(...celulares);
        }
        if (usuarioId) {
            condicoes.push('r.usuario_id = ?');
            params.push(usuarioId);
        }

        const [rows] = await pool.promise().execute(
            `SELECT r.posicao, r.usuario_id, r.apelido, r.pontos, r.liga, r.avatar_id
             FROM ranking r
             INNER JOIN users u ON u.usuario_id = r.usuario_id
             WHERE ${condicoes.join(' OR ')}
             ORDER BY r.posicao ASC`,
            params
        );
        return rows;
    },
};

module.exports = RankingModel;
