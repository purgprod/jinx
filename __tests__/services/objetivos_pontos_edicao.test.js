// Regra de pontos na edição de objetivo: pontos acompanham o dinheiro,
// não a quantidade de metas (fecha o abuso de esticar prazo sem punir
// quem aumenta o alvo de verdade).
jest.mock('../../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), isDebugEnabled: () => false }));
// Só funções puras aqui — sem banco/push (senão o pool segura o jest aberto).
jest.mock('../../models/objetivos/model_objetivos_leitura', () => ({}));
jest.mock('../../models/objetivos/model_objetivos_escrita', () => ({}));
jest.mock('../../models/objetivos/model_metas_leitura', () => ({}));
jest.mock('../../models/objetivos/model_metas_escrita', () => ({}));
jest.mock('../../models/webhook/model_notificacoes', () => ({}));
jest.mock('../../services/push_service', () => ({ enviarPushTemplate: jest.fn() }));

const { calcularPontosTotalEdicao, ehInicioDoObjetivo, gerarMetas } = require('../../services/objetivos_service');

describe('calcularPontosTotalEdicao', () => {
    test('só esticar o prazo não muda o total (abuso continua fechado)', () => {
        const r = calcularPontosTotalEdicao({
            pontosTotalAtual: 320, valorAtual: 6000, novoValorAlvo: 6000, novoPrazo: 600, pontosJaGanhos: 0,
        });
        expect(r).toBe(320);
    });

    test('aumento de alvo soma pontos na mesma taxa pontos/R$ (caso Luan: 6.000 → 10.000)', () => {
        const r = calcularPontosTotalEdicao({
            pontosTotalAtual: 320, valorAtual: 6000, novoValorAlvo: 10000, novoPrazo: 27, pontosJaGanhos: 0,
        });
        // 320 + floor(4000 × 320/6000) = 320 + 213
        expect(r).toBe(533);
        // taxa pontos/R$ preservada
        expect(r / 10000).toBeCloseTo(320 / 6000, 3);
    });

    test('acréscimo nunca passa de 40 por meta (concluídas + novas)', () => {
        // Taxa altíssima (metas pequenas): 400 pts em R$ 100. Alvo vai a R$ 1.100
        // em 2 metas novas → acréscimo bruto 4.000, teto 40 + 2×40 = 120.
        const r = calcularPontosTotalEdicao({
            pontosTotalAtual: 400, valorAtual: 100, novoValorAlvo: 1100, novoPrazo: 2, pontosJaGanhos: 40,
        });
        expect(r).toBe(400); // já estava acima do teto: não ganha nada, mas também não perde
    });

    test('teto parcial: ganha só até completar 40 por meta', () => {
        const r = calcularPontosTotalEdicao({
            pontosTotalAtual: 100, valorAtual: 1000, novoValorAlvo: 5000, novoPrazo: 3, pontosJaGanhos: 40,
        });
        // bruto 400, teto 40 + 120 = 160 → +60
        expect(r).toBe(160);
    });

    test('encurtar o prazo não tira pontos de ninguém', () => {
        const r = calcularPontosTotalEdicao({
            pontosTotalAtual: 360, valorAtual: 1800, novoValorAlvo: 1800, novoPrazo: 2, pontosJaGanhos: 0,
        });
        expect(r).toBe(360);
    });

    test('objetivo sem valor/pontos não quebra', () => {
        expect(calcularPontosTotalEdicao({ pontosTotalAtual: 0, valorAtual: 0, novoValorAlvo: 500, novoPrazo: 5, pontosJaGanhos: 0 })).toBe(0);
        expect(calcularPontosTotalEdicao({ pontosTotalAtual: null, valorAtual: 100, novoValorAlvo: 500, novoPrazo: 5, pontosJaGanhos: 0 })).toBe(0);
    });
});

describe('o abuso não compensa: mesmo dinheiro, mesmos pontos', () => {
    // Pontos que um saldo parado S rende ao ser realocado nas metas novas
    // (FIFO, metas completas dão os pontos delas).
    function pontosDoSaldo(saldo, metas) {
        let resto = saldo, pts = 0;
        for (const m of metas) {
            if (resto + 1e-9 < m.valorInvestir) break;
            resto -= m.valorInvestir;
            pts += m.pontos;
        }
        return pts;
    }

    test('esticar o prazo de 10 para 100 meses não aumenta os pontos do mesmo R$ 1.000', () => {
        const valor = 10000, saldo = 1000;
        const total = calcularPontosTotalEdicao({ pontosTotalAtual: 400, valorAtual: valor, novoValorAlvo: valor, novoPrazo: 100, pontosJaGanhos: 0 });
        const curto = gerarMetas(valor, 10, 400);
        const longo = gerarMetas(valor, 100, total);
        expect(pontosDoSaldo(saldo, longo)).toBeLessThanOrEqual(pontosDoSaldo(saldo, curto));
    });
});

describe('ehInicioDoObjetivo (editar no começo = criar de novo, 40/meta)', () => {
    const R = (v) => BigInt(Math.round(v * 1e8)); // escala não importa: a função só compara os dois

    test('caso Luan: nenhuma meta concluída e R$ 1,00 parado vs parcela de R$ 370,33 → início', () => {
        expect(ehInicioDoObjetivo({ metasConcluidas: 0, saldoPendente: R(1), parcela: R(370.33) })).toBe(true);
    });

    test('sem saldo nenhum → início', () => {
        expect(ehInicioDoObjetivo({ metasConcluidas: 0, saldoPendente: 0n, parcela: R(5) })).toBe(true);
    });

    test('saldo parado que completa uma meta nova → NÃO é início (era o abuso)', () => {
        expect(ehInicioDoObjetivo({ metasConcluidas: 0, saldoPendente: R(1000), parcela: R(10) })).toBe(false);
    });

    test('já tem meta concluída → NÃO é início', () => {
        expect(ehInicioDoObjetivo({ metasConcluidas: 1, saldoPendente: 0n, parcela: R(370.33) })).toBe(false);
    });
});
