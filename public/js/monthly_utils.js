// public/js/monthly_utils.js
// Agregação mensal compartilhada pelos gráficos históricos do painel — evita
// reimplementar o mesmo agrupamento por mês em cada módulo.
window.PurgMonthly = (function () {
    const NOMES_MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

    function formatarChaveMes(ano, mes) {
        return `${ano}-${String(mes).padStart(2, '0')}`;
    }

    function formatarLabelMes(chaveAnoMes) {
        const [ano, mes] = chaveAnoMes.split('-');
        return `${NOMES_MES[parseInt(mes, 10) - 1]}/${ano.slice(2)}`;
    }

    // Agrupa em um Map<chaveAnoMes, valor> — chave crua (YYYY-MM), ainda não formatada,
    // pra poder ordenar cronologicamente antes de virar label de exibição.
    function agruparMapa(dados, campoData, campoValor, modo) {
        const porMes = new Map();
        for (const item of dados) {
            const data = new Date(item[campoData]);
            if (isNaN(data.getTime())) continue;
            const chave = formatarChaveMes(data.getFullYear(), data.getMonth() + 1);
            const valor = parseFloat(item[campoValor]) || 0;
            if (modo === 'soma') {
                porMes.set(chave, (porMes.get(chave) || 0) + valor);
            } else {
                porMes.set(chave, valor); // dados em ordem ASC — o último valor lido do mês prevalece
            }
        }
        return porMes;
    }

    /**
     * Agrupa uma série diária em totais mensais.
     * modo 'soma'   → soma os valores do mês (fluxos: receita, contagens, pagamentos).
     * modo 'ultimo' → mantém o último valor do mês (saldos/snapshots acumulados).
     * Retorna { labels, valores } já ordenados cronologicamente.
     */
    function agrupar(dados, campoData, campoValor, modo = 'soma') {
        const porMes = agruparMapa(dados, campoData, campoValor, modo);
        const chaves = [...porMes.keys()].sort();
        return { labels: chaves.map(formatarLabelMes), valores: chaves.map(k => porMes.get(k)) };
    }

    /**
     * Igual a agrupar(), mas junta duas séries (ex: Purg x Ecossistema) na mesma
     * linha do tempo, preenchendo com 0 os meses que uma delas não tiver.
     */
    function agruparDuas(dadosA, dadosB, campoData, campoValor, modo = 'soma') {
        const mapaA = agruparMapa(dadosA, campoData, campoValor, modo);
        const mapaB = agruparMapa(dadosB, campoData, campoValor, modo);
        const chaves = [...new Set([...mapaA.keys(), ...mapaB.keys()])].sort();
        return {
            labels: chaves.map(formatarLabelMes),
            valoresA: chaves.map(k => mapaA.get(k) || 0),
            valoresB: chaves.map(k => mapaB.get(k) || 0),
        };
    }

    /**
     * Combina dois agrupamentos crus (Map<chaveAnoMes, valor>) — útil quando os
     * dois lados vêm de campos de valor diferentes (ex: valor_deposito x valor_saque)
     * e não dá pra usar agruparDuas (que soma o mesmo campo nos dois lados).
     * `combinar(valorA, valorB)` decide o valor final de cada mês (ex: subtração).
     */
    function combinarMapas(mapaA, mapaB, combinar) {
        const chaves = [...new Set([...mapaA.keys(), ...mapaB.keys()])].sort();
        return {
            labels: chaves.map(formatarLabelMes),
            valores: chaves.map(k => combinar(mapaA.get(k) || 0, mapaB.get(k) || 0)),
        };
    }

    return { formatarLabelMes, agrupar, agruparDuas, agruparMapa, combinarMapas };
})();
