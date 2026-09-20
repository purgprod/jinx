// public/js/chart_defaults.js
// Padroniza a aparência dos tooltips de TODOS os gráficos Chart.js do painel.
// Configs por gráfico (callbacks de formatação de valor, cores de dataset etc.)
// continuam funcionando normalmente — isso só define o visual comum do tooltip
// e não é sobrescrito porque o Chart.js faz merge por chave com Chart.defaults.
(function () {
    if (typeof Chart === 'undefined') return;

    Chart.defaults.font.family = "Arial, sans-serif";

    // Painel é 100% tema escuro — texto, eixos e grades precisam de contraste
    // claro-sobre-escuro. Isso cobre as ~35 instâncias de gráfico do painel
    // inteiro num único ponto (nenhuma delas define essas cores individualmente).
    Chart.defaults.color = '#A9B2C0';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.08)';
    Chart.defaults.scale.grid.color = 'rgba(255, 255, 255, 0.08)';
    Chart.defaults.scale.ticks.color = '#A9B2C0';
    Chart.defaults.scale.title.color = '#A9B2C0';
    Chart.defaults.plugins.legend.labels.color = '#F5F6F8';

    Chart.defaults.plugins.tooltip.mode = 'index';
    Chart.defaults.plugins.tooltip.intersect = false;
    Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(32, 42, 55, 0.92)';
    Chart.defaults.plugins.tooltip.titleColor = '#ffffff';
    Chart.defaults.plugins.tooltip.bodyColor = '#e8ebf0';
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.cornerRadius = 6;
    Chart.defaults.plugins.tooltip.titleFont = { weight: 'bold' };
    Chart.defaults.plugins.tooltip.displayColors = true;
    Chart.defaults.plugins.tooltip.boxPadding = 4;

    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.padding = 12;
})();
