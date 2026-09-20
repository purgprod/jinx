// services/projecao_service.js
// Gera duas projeções mês a mês pro usuário, as duas como uma simulação
// HIPOTÉTICA "se tivesse seguido o plano à risca desde o início" — começam no
// mês de criação do primeiro objetivo ativo (não em "hoje"), do zero (sem
// olhar carteira/saldo reais), só com os aportes programados. Isso é o que dá
// pra comparar ponto a ponto com o realizado desde o início; não é "o que vai
// acontecer dado o estado real de hoje".
//
//   patrimonio: soma acumulada só dos APORTES (objetivo_investir de cada
//   objetivo ativo, somado no mês da sua data_limite) — sem rendimento nenhum.
//
//   rendimento: simulação mês a mês de compra de Pins com os aportes
//   programados, começando do zero. A cada mês:
//     1. Tokens que vencem naquele mês retornam o valor (qtd × R$0,01) como saldo.
//     2. Rendimento do mês = SUM(quantidade × rendimento_token × 30) dos pins vigentes.
//     3. Aporte do mês = soma dos objetivo_investir dos objetivos com data_limite naquele mês.
//     4. Capital disponível = rendimento + aporte + saldo_residual + retorno_vencimentos.
//     5. Novos pins comprados (50% EMB, 50% empresa) com rendimento médio atual.
//     6. Rendimento_mensal = SUM(quantidade × rendimento_token × 30) pós-compra.

'use strict';

const ProjecaoLeitura = require('../models/projecao/model_projecao_leitura');

const TOKEN_PRICE = 0.01;
const MESES_PT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

function mesCod(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function mesLabel(d) {
    return `${MESES_PT[d.getMonth()]} ${d.getFullYear()}`;
}

function inicioMes(d) {
    return new Date(d.getFullYear(), d.getMonth(), 1);
}

/**
 * Patrimônio projetado = aportes programados acumulados, mês a mês, desde a
 * criação do primeiro objetivo ativo até a data_limite do último. Sem
 * rendimento — é só "quanto eu disse que ia colocar, até quando".
 */
function gerarProjecaoPatrimonio(objetivos) {
    let dataInicio = null;
    let dataFim = null;
    const mapaAportes = {};

    for (const obj of objetivos) {
        const dCriacao = inicioMes(new Date(obj.data_criacao));
        const dLimite = inicioMes(new Date(obj.data_limite));
        if (!dataInicio || dCriacao < dataInicio) dataInicio = dCriacao;
        if (!dataFim || dLimite > dataFim) dataFim = dLimite;

        const key = mesCod(dLimite);
        mapaAportes[key] = (mapaAportes[key] || 0) + parseFloat(obj.objetivo_investir);
    }

    const pontos = [];
    let acumulado = 0;
    let cursor = dataInicio;

    while (cursor <= dataFim) {
        const mesKey = mesCod(cursor);
        acumulado += mapaAportes[mesKey] || 0;
        pontos.push({ mes: mesKey, label: mesLabel(cursor), valor: parseFloat(acumulado.toFixed(2)) });
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }

    return pontos;
}

/**
 * Rendimento mensal projetado — simulação hipotética de compra de Pins
 * partindo do zero (sem carteira real), desde o mês de criação do primeiro
 * objetivo ativo até a data_limite do último, usando só os aportes
 * programados. Não há tokens com vencimento real nessa simulação (tudo é
 * comprado dentro dela mesma), então o bloco de "vencimento" nunca dispara —
 * mantido pra ficar simétrico com a mecânica real de compra de Pins.
 */
function gerarProjecaoRendimento(objetivos, rendMedioEmb, rendMedioEmpresa) {
    const mapaAportes = {};
    let dataInicio = null;
    let dataFim = null;
    for (const obj of objetivos) {
        const dCriacao = inicioMes(new Date(obj.data_criacao));
        const dLimite = new Date(obj.data_limite);
        if (!dataInicio || dCriacao < dataInicio) dataInicio = dCriacao;
        if (!dataFim || dLimite > dataFim) dataFim = dLimite;

        const key = mesCod(dLimite);
        mapaAportes[key] = (mapaAportes[key] || 0) + parseFloat(obj.objetivo_investir);
    }

    const pinGroups = [];
    let saldoResidual = 0;
    const pontos = [];

    let cursor = dataInicio;
    const fim = inicioMes(dataFim);

    while (cursor <= fim) {
        const mesKey = mesCod(cursor);
        const label  = mesLabel(cursor);
        const cAno   = cursor.getFullYear();
        const cMes   = cursor.getMonth();

        let saldoDeVencimentos = 0;
        for (const g of pinGroups) {
            if (g.anoVenc === cAno && g.mesVenc === cMes) {
                saldoDeVencimentos += g.quantidade * TOKEN_PRICE;
                g.quantidade = 0;
            }
        }

        const rendimentoMes = pinGroups.reduce((s, g) => s + g.quantidade * g.rendimentoToken * 30, 0);
        const aporteMes = mapaAportes[mesKey] || 0;
        const capital = rendimentoMes + aporteMes + saldoResidual + saldoDeVencimentos;

        const totalNovos   = Math.floor(capital / TOKEN_PRICE);
        const novosEmb     = Math.floor(totalNovos * 0.5);
        const novosEmpresa = totalNovos - novosEmb;
        saldoResidual = capital - totalNovos * TOKEN_PRICE;

        if (novosEmb > 0) {
            pinGroups.push({ quantidade: novosEmb, rendimentoToken: rendMedioEmb, anoVenc: null, mesVenc: null });
        }
        if (novosEmpresa > 0) {
            pinGroups.push({ quantidade: novosEmpresa, rendimentoToken: rendMedioEmpresa, anoVenc: null, mesVenc: null });
        }

        const rendimentoFinal = pinGroups.reduce((s, g) => s + g.quantidade * g.rendimentoToken * 30, 0);
        pontos.push({ mes: mesKey, label, valor: parseFloat(rendimentoFinal.toFixed(8)) });

        cursor = new Date(cAno, cMes + 1, 1);
    }

    return pontos;
}

/**
 * Gera a projeção de patrimônio e rendimento mensal para o usuário.
 *
 * @param {number} usuarioId
 * @returns {{ patrimonio: Array, rendimento: Array }}
 *   patrimonio: [{mes, label, valor}]
 *   rendimento: [{mes, label, valor}]
 */
async function gerarProjecao(usuarioId) {
    const [objetivos, rendMedioEmb, rendMedioEmpresa] = await Promise.all([
        ProjecaoLeitura.buscarMetasAtivas(usuarioId),
        ProjecaoLeitura.buscarRendimentoMedioEmb(),
        ProjecaoLeitura.buscarRendimentoMedioEmpresa(),
    ]);

    if (!objetivos.length) {
        return { patrimonio: [], rendimento: [] };
    }

    const patrimonio = gerarProjecaoPatrimonio(objetivos);
    const rendimento = gerarProjecaoRendimento(objetivos, rendMedioEmb, rendMedioEmpresa);

    return { patrimonio, rendimento };
}

module.exports = { gerarProjecao };
