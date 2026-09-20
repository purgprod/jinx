// Formata um valor numérico (string ou number) no padrão R$ brasileiro,
// sem o símbolo — ex.: formatarValorReais('62.5') -> '62,50'
function formatarValorReais(valor) {
    return Number(valor).toFixed(2).replace('.', ',');
}

module.exports = { formatarValorReais };
