// public/js/dashboard/dashboard.js
// Tela inicial do painel: KPIs gerais + evolução mensal das principais métricas.

let dashboardUsuariosChart;
let dashboardLigasChart;
let dashboardFinanceiroChart;
let dashboardAssinaturasChart;
let dashboardEmblemasChart;
let dashboardChatIaChart;
let dashboardErrosChart;
let dashboardWhatsappChart;

// Paleta categórica validada — variante escura (painel é 100% tema escuro),
// ordem fixa (não trocar a ordem entre os gráficos)
const PALETA = {
    azul:    '#3987e5',
    laranja: '#d95926',
    agua:    '#199e70',
    amarelo: '#c98500',
    magenta: '#d55181',
    violeta: '#9085e9',
    alerta:  '#fab219',
};

const NOMES_MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function formatarMoeda(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarChaveMes(ano, mes) {
    return `${ano}-${String(mes).padStart(2, '0')}`;
}

function formatarLabelMes(chaveAnoMes) {
    const [ano, mes] = chaveAnoMes.split('-');
    return `${NOMES_MES[parseInt(mes, 10) - 1]}/${ano.slice(2)}`;
}

function formatarLabelDia(dataIso) {
    const d = new Date(dataIso);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Preenche os dias sem nenhum ticket com 0 — sem isso o gráfico "pula"
// direto de um dia com bug pro próximo, escondendo os dias tranquilos.
function preencherDiasFaltantes(dados, dias) {
    const porDia = new Map(dados.map(d => [String(d.dia).slice(0, 10), Number(d.qtd)]));
    const hoje = new Date();
    const pontos = [];
    for (let i = dias - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - i));
        const chave = d.toISOString().slice(0, 10);
        pontos.push({ dia: chave, qtd: porDia.get(chave) || 0 });
    }
    return pontos;
}

/**
 * Agrupa uma série diária em totais mensais.
 * modo 'soma'   → soma os valores do mês (receita, contagens, emblemas pagos).
 * modo 'ultimo' → mantém o último valor do mês (saldo/patrimônio, que é acumulado).
 */
function agruparPorMes(dados, campoData, campoValor, modo = 'soma') {
    const porMes = new Map();
    for (const item of dados) {
        const data = new Date(item[campoData]);
        const chave = formatarChaveMes(data.getFullYear(), data.getMonth() + 1);
        const valor = parseFloat(item[campoValor]) || 0;
        if (modo === 'soma') {
            porMes.set(chave, (porMes.get(chave) || 0) + valor);
        } else {
            porMes.set(chave, valor); // dados vêm ASC — o último valor lido do mês prevalece
        }
    }
    const chaves = [...porMes.keys()].sort();
    return { labels: chaves.map(formatarLabelMes), valores: chaves.map(k => porMes.get(k)) };
}

function loadDashboardResults() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    centerPanel.innerHTML = `
        <h2>Dashboard</h2>
        <div class="kpi-grid" id="dashboardKpis"></div>
        <div class="dashboard-charts">
            <div class="dashboard-chart-card">
                <h3>📈 Novos usuários por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardUsuariosChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>🏆 Distribuição por liga</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardLigasChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>💰 Patrimônio da plataforma por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardFinanceiroChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>💳 Receita de assinaturas por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardAssinaturasChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>🎖️ Emblemas pagos por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardEmblemasChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>💬 Mensagens do Chat IA por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardChatIaChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>🐞 Bugs abertos por dia (últimos 30 dias)</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardErrosChart"></canvas></div>
            </div>
            <div class="dashboard-chart-card">
                <h3>💬 Primeiros contatos no WhatsApp por dia</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="dashboardWhatsappChart"></canvas></div>
            </div>
        </div>
    `;

    fetch('/api/admin/dashboard')
        .then(response => response.ok ? response.json() : Promise.reject('Erro ao buscar dados do dashboard'))
        .then(dados => {
            renderizarKpis(dados.kpis);
            renderizarGraficoUsuariosPorMes(dados.novos_usuarios_por_mes);
            renderizarGraficoLigas(dados.distribuicao_ligas);
            renderizarGraficoFinanceiro(dados.financeiro_historico);
            renderizarGraficoAssinaturas(dados.assinaturas_historico.receita);
            renderizarGraficoEmblemas(dados.emblemas_historico);
            renderizarGraficoChatIaDashboard(dados.chat_ia_historico);
            renderizarGraficoErrosPorDia(dados.erros_por_dia);
            renderizarGraficoWhatsappPorDia(dados.whatsapp_contatos_por_dia);
        })
        .catch(error => console.error('Erro ao carregar dashboard:', error));
}

function renderizarKpis(kpis) {
    const container = document.getElementById('dashboardKpis');
    if (!container || !kpis) return;

    const tiles = [
        { icone: '👥', label: 'Usuários totais',       valor: kpis.total_usuarios,                       cor: 'azul' },
        { icone: '📊', label: 'Usuários investindo',   valor: kpis.usuarios_investindo,                  cor: 'laranja' },
        { icone: '💵', label: 'Total investido',       valor: formatarMoeda(kpis.investido_total),       cor: 'agua' },
        { icone: '🏢', label: 'Investido — Purg',      valor: formatarMoeda(kpis.investido_purg),        cor: 'violeta' },
        { icone: '🧑‍🤝‍🧑', label: 'Investido — Clientes', valor: formatarMoeda(kpis.investido_clientes), cor: 'violeta' },
        { icone: '⏳', label: 'Saques pendentes',      valor: kpis.saques_pendentes,                     cor: 'alerta' },
        { icone: '⏳', label: 'Depósitos pendentes',   valor: kpis.depositos_pendentes,                  cor: 'alerta' },
        { icone: '💬', label: 'Mensagens Chat IA (hoje)', valor: kpis.mensagens_chat_ia_hoje,            cor: 'magenta' },
        { icone: '🐞', label: 'Erros em aberto',          valor: kpis.erros_abertos,                    cor: 'alerta' },
        { icone: '💬', label: 'Nunca falaram no WhatsApp', valor: kpis.nunca_contataram_whatsapp,       cor: 'magenta' },
    ];

    container.innerHTML = tiles.map(t => `
        <div class="card kpi-card" style="border-top-color:${PALETA[t.cor]}">
            <div class="kpi-icon">${t.icone}</div>
            <div class="kpi-value">${t.valor}</div>
            <div class="kpi-label">${t.label}</div>
        </div>
    `).join('');
}

function renderizarGraficoUsuariosPorMes(dados) {
    const canvas = document.getElementById('dashboardUsuariosChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardUsuariosChart) dashboardUsuariosChart.destroy();

    dashboardUsuariosChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: dados.map(d => formatarLabelMes(d.mes)),
            datasets: [{
                label: 'Novos usuários',
                data: dados.map(d => d.qtd),
                borderColor: PALETA.azul,
                backgroundColor: PALETA.azul,
                borderWidth: 2,
                tension: 0.25,
                fill: false,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'Usuários' } },
                x: { title: { display: true, text: 'Mês' } },
            },
        },
    });
}

function renderizarGraficoLigas(dados) {
    const canvas = document.getElementById('dashboardLigasChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardLigasChart) dashboardLigasChart.destroy();

    // Só as ligas com pelo menos 1 usuário, para não poluir o gráfico com 50 barras vazias
    const comUsuarios = dados.filter(d => d.qtd > 0);

    dashboardLigasChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: comUsuarios.map(d => d.liga),
            datasets: [{
                label: 'Usuários',
                data: comUsuarios.map(d => d.qtd),
                backgroundColor: PALETA.agua,
                borderRadius: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'Usuários' } },
            },
        },
    });
}

function renderizarGraficoFinanceiro(dados) {
    const canvas = document.getElementById('dashboardFinanceiroChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardFinanceiroChart) dashboardFinanceiroChart.destroy();

    // Patrimônio é um saldo acumulado — o valor que representa o mês é o último registrado nele
    const { labels, valores } = agruparPorMes(dados, 'data_criacao', 'carteira_dia', 'ultimo');

    dashboardFinanceiroChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Patrimônio (R$)',
                data: valores,
                borderColor: PALETA.magenta,
                backgroundColor: PALETA.magenta,
                borderWidth: 2,
                tension: 0.25,
                fill: false,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: false, title: { display: true, text: 'Valor em R$' } },
                x: { title: { display: true, text: 'Mês' } },
            },
        },
    });
}

function renderizarGraficoAssinaturas(dados) {
    const canvas = document.getElementById('dashboardAssinaturasChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardAssinaturasChart) dashboardAssinaturasChart.destroy();

    // Receita diária — o valor do mês é a soma dos dias
    const { labels, valores } = agruparPorMes(dados, 'data_criacao', 'pagamento_assinatura', 'soma');

    dashboardAssinaturasChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Receita de assinaturas (R$)',
                data: valores,
                borderColor: PALETA.amarelo,
                backgroundColor: PALETA.amarelo,
                borderWidth: 2,
                tension: 0.25,
                fill: false,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'Valor em R$' } },
                x: { title: { display: true, text: 'Mês' } },
            },
        },
    });
}

function renderizarGraficoChatIaDashboard(dados) {
    const canvas = document.getElementById('dashboardChatIaChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardChatIaChart) dashboardChatIaChart.destroy();

    dashboardChatIaChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: dados.map(d => formatarLabelMes(d.mes)),
            datasets: [
                { label: 'Chat (app)', data: dados.map(d => d.chat), backgroundColor: PALETA.azul },
                { label: 'WhatsApp', data: dados.map(d => d.whatsapp), backgroundColor: PALETA.agua },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { stacked: true, title: { display: true, text: 'Mês' } },
                y: { stacked: true, beginAtZero: true, title: { display: true, text: 'Mensagens' } },
            },
        },
    });
}

function renderizarGraficoErrosPorDia(dados) {
    const canvas = document.getElementById('dashboardErrosChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardErrosChart) dashboardErrosChart.destroy();

    const pontos = preencherDiasFaltantes(dados, 30);

    dashboardErrosChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: pontos.map(p => formatarLabelDia(p.dia)),
            datasets: [{
                label: 'Bugs novos',
                data: pontos.map(p => p.qtd),
                backgroundColor: PALETA.alerta,
                borderRadius: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Tickets novos' } },
                x: { title: { display: true, text: 'Dia' } },
            },
        },
    });
}

function renderizarGraficoWhatsappPorDia(dados) {
    const canvas = document.getElementById('dashboardWhatsappChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardWhatsappChart) dashboardWhatsappChart.destroy();

    const pontos = preencherDiasFaltantes(dados, 30);

    dashboardWhatsappChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: pontos.map(p => formatarLabelDia(p.dia)),
            datasets: [{
                label: 'Primeiros contatos',
                data: pontos.map(p => p.qtd),
                backgroundColor: PALETA.magenta,
                borderRadius: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Usuários' } },
                x: { title: { display: true, text: 'Dia' } },
            },
        },
    });
}

function renderizarGraficoEmblemas(dados) {
    const canvas = document.getElementById('dashboardEmblemasChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (dashboardEmblemasChart) dashboardEmblemasChart.destroy();

    // Emblemas pagos por dia — o valor do mês é a soma dos dias
    const { labels, valores } = agruparPorMes(dados, 'data_criacao', 'emblemas_dia', 'soma');

    dashboardEmblemasChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Emblemas pagos',
                data: valores,
                borderColor: PALETA.laranja,
                backgroundColor: PALETA.laranja,
                borderWidth: 2,
                tension: 0.25,
                fill: false,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'Emblemas' } },
                x: { title: { display: true, text: 'Mês' } },
            },
        },
    });
}
