// public/js/analytics/analytics_financeiro.js
// Painel Analytics > Financeiro: depósitos/saques de clientes reais, cenários de
// projeção e a lista de contas excluídas da conta (edite aqui quando entrar/sair
// alguém da equipe usando conta própria como cliente, ou uma nova conta de teste).

const ANALYTICS_PALETA = { verde: '#2fae5c', laranja: '#d95926', azul: '#3987e5', vermelho: '#d0463b' };
const ANALYTICS_MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

let analyticsFinanceiroChart = null;

function afBRL(v) {
    return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function afMes(mes) {
    const [ano, m] = mes.split('-');
    return `${ANALYTICS_MESES[Number(m) - 1]}/${ano.slice(2)}`;
}
function afEsc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function afFetch(url, opts) {
    const r = await fetch(url, opts);
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dados.error || `HTTP ${r.status}`);
    return dados;
}

async function loadAnalyticsFinanceiroPanel() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;
    centerPanel.innerHTML = '<h2>Analytics — Financeiro</h2><p class="push-intro">Carregando...</p>';

    let dados;
    try { dados = await afFetch('/api/admin/analytics/financeiro'); }
    catch (e) { centerPanel.innerHTML = `<h2>Analytics — Financeiro</h2><p class="push-empty" style="color:var(--status-danger);">${afEsc(e.message)}</p>`; return; }

    const { resumo, por_mes, novos_depositantes_por_mes, cenarios, conversao } = dados;

    centerPanel.innerHTML = `
        <h2>Analytics — Financeiro</h2>
        <p class="push-intro">
            Depósitos e saques de clientes reais (contas internas/teste excluídas — ver lista no fim da página).
            Mediana de ${conversao.mediana_dias} dia(s) entre o cadastro e o 1º depósito, em ${conversao.amostras} clientes.
        </p>

        <div class="cards-basico">
            <div class="card"><div class="card-content"><p><strong>Usuários reais</strong></p><p>${resumo.usuarios_reais}</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Já depositaram</strong></p><p>${resumo.depositantes_unicos} <span style="font-size:13px;opacity:.7;">(${resumo.conversao_pct}%)</span></p></div></div>
            <div class="card"><div class="card-content"><p><strong>Total depositado</strong></p><p>${afBRL(resumo.total_depositado)}</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Ticket médio</strong></p><p>${afBRL(resumo.ticket_medio)}</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Repetem o depósito</strong></p><p>${resumo.depositantes_que_repetem} <span style="font-size:13px;opacity:.7;">(${resumo.repeticao_pct}%)</span></p></div></div>
            <div class="card"><div class="card-content"><p><strong>Total sacado</strong></p><p>${afBRL(resumo.total_sacado)}</p></div></div>
        </div>

        <h2 style="margin-top:24px;">Depósitos por mês</h2>
        <div class="dashboard-chart-canvas-wrap" style="height:280px;"><canvas id="analyticsFinanceiroChart"></canvas></div>

        <h2 style="margin-top:24px;">Novos depositantes por mês</h2>
        <p class="push-intro">1ª vez que cada cliente coloca dinheiro na conta — é a variável que mais explica o formato do gráfico acima.</p>
        <div class="cards-basico">
            ${novos_depositantes_por_mes.map((m) => `
                <div class="card" style="${m.novos_depositantes === 0 ? 'border-top-color:var(--status-danger);' : ''}">
                    <div class="card-content">
                        <p><strong>${afMes(m.mes)}</strong></p>
                        <p style="${m.novos_depositantes === 0 ? 'color:var(--status-danger);' : ''}">${m.novos_depositantes}</p>
                    </div>
                </div>
            `).join('')}
        </div>

        <h2 style="margin-top:24px;">Cenários de projeção</h2>
        <p class="push-intro">Não é regressão estatística — são 3 médias presas a períodos que já aconteceram, pra decidir qual é realista. Recalculado sozinho a cada visita.</p>
        <div class="cards-basico">
            ${['aquisicao_parada', 'ritmo_recente', 'recupera_pico'].map((k) => {
                const c = cenarios[k];
                const titulo = { aquisicao_parada: 'Aquisição parada', ritmo_recente: 'Ritmo recente', recupera_pico: 'Recupera o pico' }[k];
                return `
                <div class="card">
                    <div class="card-content">
                        <p><strong>${titulo}</strong></p>
                        <p style="font-size:12px;opacity:.75;margin-bottom:8px;">${afEsc(c.premissa)}</p>
                        <p style="font-size:13px;">Próx. 3 meses: <strong>${afBRL(c.proximos_3_meses)}</strong></p>
                        <p style="font-size:13px;">Próx. 6 meses: <strong>${afBRL(c.proximos_6_meses)}</strong></p>
                        <p style="font-size:13px;">Próx. 12 meses: <strong>${afBRL(c.proximos_12_meses)}</strong></p>
                    </div>
                </div>`;
            }).join('')}
        </div>

        <h2 style="margin-top:24px;">Contas excluídas da conta</h2>
        <p class="push-intro">Sistema, testes — nunca contas de equipe usando o app como cliente de verdade. Toda tela de Analytics usa esta mesma lista.</p>
        <div id="analyticsContasInternas"><p class="push-empty">Carregando...</p></div>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center;">
            <input id="afNovoId" type="number" placeholder="ID do usuário" style="width:120px;" class="push-input">
            <input id="afNovoMotivo" type="text" placeholder="Motivo" style="flex:1;min-width:200px;" class="push-input">
            <button class="config-button" id="afBtnAdicionar">Adicionar</button>
            <span id="afMsg"></span>
        </div>
    `;

    renderAnalyticsFinanceiroChart(por_mes);
    carregarContasInternas();

    document.getElementById('afBtnAdicionar').addEventListener('click', async () => {
        const msg = document.getElementById('afMsg');
        const usuario_id = document.getElementById('afNovoId').value;
        const motivo = document.getElementById('afNovoMotivo').value;
        try {
            await afFetch('/api/admin/analytics/contas-internas', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ usuario_id, motivo }),
            });
            document.getElementById('afNovoId').value = '';
            document.getElementById('afNovoMotivo').value = '';
            msg.textContent = '';
            carregarContasInternas();
        } catch (e) { msg.textContent = e.message; msg.style.color = 'var(--status-danger)'; }
    });
}

function renderAnalyticsFinanceiroChart(porMes) {
    const canvas = document.getElementById('analyticsFinanceiroChart');
    if (!canvas) return;
    if (analyticsFinanceiroChart) analyticsFinanceiroChart.destroy();

    analyticsFinanceiroChart = new Chart(canvas.getContext('2d'), {
        data: {
            labels: porMes.map((m) => afMes(m.mes)),
            datasets: [
                {
                    type: 'bar', label: 'Depositado no mês', data: porMes.map((m) => m.total_depositado),
                    backgroundColor: ANALYTICS_PALETA.verde, yAxisID: 'y', order: 2,
                },
                {
                    type: 'line', label: 'Acumulado', data: porMes.map((m) => m.acumulado),
                    borderColor: ANALYTICS_PALETA.laranja, backgroundColor: ANALYTICS_PALETA.laranja,
                    borderWidth: 2, tension: 0.25, yAxisID: 'y1', order: 1,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${afBRL(ctx.raw)}` } } },
            scales: {
                y:  { position: 'left',  title: { display: true, text: 'No mês (R$)' }, beginAtZero: true },
                y1: { position: 'right', title: { display: true, text: 'Acumulado (R$)' }, beginAtZero: true, grid: { drawOnChartArea: false } },
            },
        },
    });
}

async function carregarContasInternas() {
    const wrap = document.getElementById('analyticsContasInternas');
    if (!wrap) return;
    try {
        const lista = await afFetch('/api/admin/analytics/contas-internas');
        if (!lista.length) { wrap.innerHTML = '<p class="push-empty">Nenhuma.</p>'; return; }
        wrap.innerHTML = `
            <table>
                <thead><tr><th>ID</th><th>Usuário</th><th>Motivo</th><th>Desde</th><th></th></tr></thead>
                <tbody>
                    ${lista.map((c) => `
                        <tr>
                            <td>${c.usuario_id}</td>
                            <td>${afEsc(c.apelido || c.email || '—')}</td>
                            <td>${afEsc(c.motivo)}</td>
                            <td>${new Date(c.criado_em).toLocaleDateString('pt-BR')}</td>
                            <td><button class="config-button af-remover" data-id="${c.usuario_id}" style="padding:4px 10px;">Remover</button></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        wrap.querySelectorAll('.af-remover').forEach((btn) => btn.addEventListener('click', async () => {
            if (!confirm(`Remover a conta ${btn.dataset.id} da lista de contas internas? Ela passa a contar como cliente em toda a Analytics.`)) return;
            try { await afFetch(`/api/admin/analytics/contas-internas/${btn.dataset.id}`, { method: 'DELETE' }); carregarContasInternas(); }
            catch (e) { alert(e.message); }
        }));
    } catch (e) {
        wrap.innerHTML = `<p class="push-empty" style="color:var(--status-danger);">${afEsc(e.message)}</p>`;
    }
}
