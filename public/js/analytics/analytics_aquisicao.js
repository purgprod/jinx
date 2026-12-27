// public/js/analytics/analytics_aquisicao.js
// Painel Analytics > Aquisição: funil de cadastro -> tour -> 1º depósito, e coortes
// por mês de cadastro (de quem entrou naquele mês, quantos % já depositaram).

let analyticsAquisicaoChart = null;

async function loadAnalyticsAquisicaoPanel() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;
    centerPanel.innerHTML = '<h2>Analytics — Aquisição</h2><p class="push-intro">Carregando...</p>';

    let dados;
    try { dados = await afFetch('/api/admin/analytics/aquisicao'); }
    catch (e) { centerPanel.innerHTML = `<h2>Analytics — Aquisição</h2><p class="push-empty" style="color:var(--status-danger);">${afEsc(e.message)}</p>`; return; }

    const { funil, coortes, tempo_ate_conversao } = dados;

    centerPanel.innerHTML = `
        <h2>Analytics — Aquisição</h2>
        <p class="push-intro">Do cadastro ao primeiro depósito. Mesma exclusão de contas internas/teste da tela Financeiro.</p>

        ${funil.nota_tour ? `<p class="push-empty" style="color:var(--status-warning);text-align:left;padding:10px 14px;background:rgba(250,178,25,0.1);border-radius:8px;">⚠️ ${afEsc(funil.nota_tour)}</p>` : ''}

        <h2 style="margin-top:20px;">Funil</h2>
        <div class="cards-basico" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
            ${funil.etapas.map((e, i) => `
                <div class="card">
                    <div class="card-content">
                        <p><strong>${i + 1}. ${afEsc(e.nome)}</strong></p>
                        <p>${e.n} <span style="font-size:13px;opacity:.7;">(${e.pct}%)</span></p>
                    </div>
                </div>
            `).join('')}
        </div>

        <p class="push-intro" style="margin-top:14px;">
            Tempo até o 1º depósito: mediana de <strong>${tempo_ate_conversao.mediana_dias} dia(s)</strong>
            (${tempo_ate_conversao.mesmo_dia_pct}% deposita no mesmo dia do cadastro), em ${tempo_ate_conversao.amostras} clientes.
        </p>

        <h2 style="margin-top:24px;">Coortes por mês de cadastro</h2>
        <p class="push-intro">De quem se cadastrou naquele mês, quantos completaram o tour de verdade e quantos já depositaram (a qualquer momento depois).</p>
        <div class="dashboard-chart-canvas-wrap" style="height:280px;"><canvas id="analyticsAquisicaoChart"></canvas></div>

        <table style="margin-top:16px;">
            <thead><tr><th>Mês</th><th>Cadastrados</th><th>Completaram o tour</th><th>Depositaram</th><th>Conversão</th></tr></thead>
            <tbody>
                ${coortes.filter((c) => c.cadastrados > 0).map((c) => `
                    <tr>
                        <td>${afMes(c.mes)}</td>
                        <td>${c.cadastrados}</td>
                        <td>${c.completaram_tour}</td>
                        <td>${c.depositaram}</td>
                        <td><span class="badge ${c.conversao_pct >= 50 ? 'badge-success' : c.conversao_pct > 0 ? 'badge-warning' : 'badge-danger'}">${c.conversao_pct}%</span></td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;

    renderAnalyticsAquisicaoChart(coortes.filter((c) => c.cadastrados > 0));
}

function renderAnalyticsAquisicaoChart(coortes) {
    const canvas = document.getElementById('analyticsAquisicaoChart');
    if (!canvas) return;
    if (analyticsAquisicaoChart) analyticsAquisicaoChart.destroy();

    analyticsAquisicaoChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: coortes.map((c) => afMes(c.mes)),
            datasets: [
                { label: 'Cadastrados', data: coortes.map((c) => c.cadastrados), backgroundColor: ANALYTICS_PALETA.azul },
                { label: 'Depositaram', data: coortes.map((c) => c.depositaram), backgroundColor: ANALYTICS_PALETA.verde },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { beginAtZero: true, title: { display: true, text: 'Usuários' } } },
        },
    });
}
