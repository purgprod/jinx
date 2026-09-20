// public/js/saude_usuarios/saude_usuarios.js
// Saúde dos Usuários: evolução do parque (esperado x realizado nas metas) e
// filtro para abrir o comportamento individual de uma pessoa.

const saudeUsuariosCharts = {};
let saudeUsuariosMapaUsuarios = {};

function loadSaudeUsuariosResults() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    centerPanel.innerHTML = `
        <h2>Saúde dos Usuários</h2>

        <div class="dashboard-charts">
            <div class="dashboard-chart-card" style="flex: 1 1 460px;">
                <h3>🎯 Histórico — Metas (esperado x realizado)</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="saudeUsuariosChartHistoricoMetas"></canvas></div>
            </div>
            <div class="dashboard-chart-card" style="flex: 1 1 460px;">
                <h3>💰 Histórico — Depósitos (esperado x realizado)</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="saudeUsuariosChartHistoricoDepositos"></canvas></div>
            </div>
            <div class="dashboard-chart-card" style="flex: 1 1 460px;">
                <h3>🔮 Previsto — Metas futuras</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="saudeUsuariosChartPrevisto"></canvas></div>
            </div>
            <div class="dashboard-chart-card" style="flex: 1 1 460px;">
                <h3>📉 Diferença acumulada — previsto x depositado</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="saudeUsuariosChartDiferencaAcumulada"></canvas></div>
            </div>
        </div>

        <div class="card" style="margin-top:20px;">
            <h3 style="margin-top:0;">Buscar pessoa</h3>
            <input type="text" id="saudeUsuariosBusca" class="input-busca" placeholder="Buscar por nome ou email..." style="width:100%;max-width:420px;">
            <div id="saudeUsuariosResultadosBusca" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;"></div>
        </div>

        <div id="saudeUsuariosDetalhePessoa" style="margin-top:20px;"></div>
    `;

    carregarParqueMensal();
    carregarUsuariosParaBusca();

    let debounceBusca;
    document.getElementById('saudeUsuariosBusca').addEventListener('input', (e) => {
        clearTimeout(debounceBusca);
        debounceBusca = setTimeout(() => filtrarUsuariosBusca(e.target.value), 250);
    });
}

// Mês atual no formato YYYY-MM — divisor entre "já aconteceu" e "previsto".
function saudeUsuariosMesAtual() {
    const hoje = new Date();
    return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
}

function carregarParqueMensal() {
    fetch('/api/admin/saude-usuarios/parque-mensal')
        .then(response => response.ok ? response.json() : Promise.reject('Erro ao buscar dados de saúde dos usuários'))
        .then(dados => {
            const mapaEsperado           = PurgMonthly.agruparMapa(dados.esperado, 'mes', 'valor', 'soma');
            const mapaRealizadoMetas     = PurgMonthly.agruparMapa(dados.realizado_metas, 'mes', 'valor', 'soma');
            const mapaRealizadoDepositos = PurgMonthly.agruparMapa(dados.realizado_depositos, 'mes', 'valor', 'soma');
            const mesAtual = saudeUsuariosMesAtual();

            // Histórico: só meses já vencidos/em curso — esperado x realizado tem sentido de comparação real.
            renderizarGraficoComparativo(
                'saudeUsuariosChartHistoricoMetas',
                mapaEsperado, mapaRealizadoMetas,
                'Realizado (saldo alocado)',
                chave => chave <= mesAtual
            );
            renderizarGraficoComparativo(
                'saudeUsuariosChartHistoricoDepositos',
                mapaEsperado, mapaRealizadoDepositos,
                'Realizado (depósitos)',
                chave => chave <= mesAtual
            );

            // Previsto: meses futuros — só existe o valor esperado (pipeline de metas programadas).
            renderizarGraficoPrevisto(mapaEsperado, mesAtual);

            // Diferença acumulada: soma corrida de (esperado - depositado) mês a mês, só no histórico.
            renderizarGraficoDiferencaAcumulada(mapaEsperado, mapaRealizadoDepositos, mesAtual);
        })
        .catch(error => console.error('Erro ao carregar parque mensal de saúde dos usuários:', error));
}

function saudeUsuariosDestruirGrafico(canvasId) {
    if (saudeUsuariosCharts[canvasId]) {
        saudeUsuariosCharts[canvasId].destroy();
        delete saudeUsuariosCharts[canvasId];
    }
}

function renderizarGraficoComparativo(canvasId, mapaEsperado, mapaRealizado, labelRealizado, filtroChave) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const chaves = [...new Set([...mapaEsperado.keys(), ...mapaRealizado.keys()])]
        .filter(filtroChave)
        .sort();
    const labels = chaves.map(PurgMonthly.formatarLabelMes);
    const valoresEsperado  = chaves.map(k => mapaEsperado.get(k) || 0);
    const valoresRealizado = chaves.map(k => mapaRealizado.get(k) || 0);

    saudeUsuariosDestruirGrafico(canvasId);

    saudeUsuariosCharts[canvasId] = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Esperado',
                    data: valoresEsperado,
                    borderColor: PURG_COLORS.chart.blue,
                    backgroundColor: PURG_COLORS.chart.blue,
                    fill: false,
                },
                {
                    label: labelRealizado,
                    data: valoresRealizado,
                    borderColor: PURG_COLORS.chart.orange,
                    backgroundColor: PURG_COLORS.chart.orange,
                    fill: false,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { title: { display: true, text: 'Mês' } },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: 'R$' },
                    ticks: {
                        callback: (valor) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
                    },
                },
            },
        },
    });
}

function renderizarGraficoPrevisto(mapaEsperado, mesAtual) {
    const canvasId = 'saudeUsuariosChartPrevisto';
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const chaves = [...mapaEsperado.keys()].filter(k => k > mesAtual).sort();
    const labels = chaves.map(PurgMonthly.formatarLabelMes);
    const valores = chaves.map(k => mapaEsperado.get(k) || 0);

    saudeUsuariosDestruirGrafico(canvasId);

    saudeUsuariosCharts[canvasId] = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Esperado (pipeline futuro)',
                    data: valores,
                    backgroundColor: PURG_COLORS.chart.blue,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { title: { display: true, text: 'Mês' } },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: 'R$' },
                    ticks: {
                        callback: (valor) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
                    },
                },
            },
        },
    });
}

function renderizarGraficoDiferencaAcumulada(mapaEsperado, mapaRealizadoDepositos, mesAtual) {
    const canvasId = 'saudeUsuariosChartDiferencaAcumulada';
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const chaves = [...new Set([...mapaEsperado.keys(), ...mapaRealizadoDepositos.keys()])]
        .filter(k => k <= mesAtual)
        .sort();

    let acumulado = 0;
    const valores = chaves.map(k => {
        const esperado = mapaEsperado.get(k) || 0;
        const realizado = mapaRealizadoDepositos.get(k) || 0;
        acumulado += (esperado - realizado);
        return acumulado;
    });
    const labels = chaves.map(PurgMonthly.formatarLabelMes);

    saudeUsuariosDestruirGrafico(canvasId);

    saudeUsuariosCharts[canvasId] = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Diferença acumulada (esperado − depositado)',
                    data: valores,
                    borderColor: PURG_COLORS.chart.magenta,
                    backgroundColor: PURG_COLORS.chart.magenta,
                    fill: true,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { title: { display: true, text: 'Mês' } },
                y: {
                    title: { display: true, text: 'R$' },
                    ticks: {
                        callback: (valor) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
                    },
                },
            },
        },
    });
}

function carregarUsuariosParaBusca() {
    fetch('/api/usuarios')
        .then(response => response.ok ? response.json() : Promise.reject('Erro ao buscar usuários'))
        .then(usuarios => {
            saudeUsuariosMapaUsuarios = {};
            (usuarios || []).forEach(u => { saudeUsuariosMapaUsuarios[u.usuario_id] = u; });
        })
        .catch(error => console.error('Erro ao carregar usuários para busca:', error));
}

function filtrarUsuariosBusca(termo) {
    const container = document.getElementById('saudeUsuariosResultadosBusca');
    if (!container) return;

    const termoBusca = termo.trim().toLowerCase();
    if (!termoBusca) {
        container.innerHTML = '';
        return;
    }

    const encontrados = Object.values(saudeUsuariosMapaUsuarios)
        .filter(u => u.usuario_id !== 1 && (
            (u.apelido || '').toLowerCase().includes(termoBusca) ||
            (u.nome_completo || '').toLowerCase().includes(termoBusca) ||
            (u.email || '').toLowerCase().includes(termoBusca)
        ))
        .slice(0, 20);

    if (encontrados.length === 0) {
        container.innerHTML = '<p style="color:var(--text-muted);margin:0;">Nenhum usuário encontrado.</p>';
        return;
    }

    container.innerHTML = encontrados.map(u => `
        <button type="button" class="config-button" style="width:auto;" data-usuario-id="${u.usuario_id}">
            ${u.apelido || u.nome_completo || u.email}
        </button>
    `).join('');

    container.querySelectorAll('button[data-usuario-id]').forEach(btn => {
        btn.addEventListener('click', () => carregarDetalhePessoa(btn.getAttribute('data-usuario-id')));
    });
}

function carregarDetalhePessoa(usuario_id) {
    const container = document.getElementById('saudeUsuariosDetalhePessoa');
    if (!container) return;

    container.innerHTML = '<p style="color:var(--text-muted);">Carregando...</p>';

    fetch(`/api/usuarios/${usuario_id}/objetivos`)
        .then(response => {
            if (!response.ok) throw new Error('Erro ao buscar objetivos da pessoa');
            return response.json();
        })
        .then(({ objetivos }) => {
            const usuario = saudeUsuariosMapaUsuarios[usuario_id];
            const nomePessoa = usuario ? (usuario.apelido || usuario.nome_completo || usuario.email) : `Usuário ${usuario_id}`;

            if (!objetivos || objetivos.length === 0) {
                container.innerHTML = `
                    <h3>${nomePessoa}</h3>
                    <p style="color:var(--text-muted);">Nenhum objetivo cadastrado.</p>
                `;
                return;
            }

            const hoje = new Date();

            container.innerHTML = `
                <h3>${nomePessoa}</h3>
                ${objetivos.map(obj => {
                    const progresso = obj.valor_alvo > 0
                        ? Math.min((obj.saldo_alocado_total / obj.valor_alvo) * 100, 100).toFixed(1)
                        : 0;

                    const linhasMetas = obj.metas.map(m => {
                        const pct = m.meta > 0
                            ? Math.min((m.aporte / m.meta) * 100, 100).toFixed(1)
                            : 0;
                        const dataLimite = m.data_limite ? new Date(m.data_limite) : null;
                        const dataFormatada = dataLimite
                            ? dataLimite.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
                            : '—';
                        const metaFmt   = m.meta.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                        const aporteFmt = m.aporte.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

                        let badge;
                        if (m.completo) {
                            badge = '<span class="badge badge-success">Concluída</span>';
                        } else if (dataLimite && dataLimite < hoje) {
                            badge = '<span class="badge badge-danger">Vencida</span>';
                        } else if (dataLimite) {
                            badge = '<span class="badge badge-warning">Em andamento</span>';
                        } else {
                            badge = '<span class="badge badge-info">Futura</span>';
                        }

                        return `
                            <tr>
                                <td data-label="Meta">Meta ${m.numero}</td>
                                <td data-label="Data Limite">${dataFormatada}</td>
                                <td data-label="Esperado">${metaFmt}</td>
                                <td data-label="Realizado">${aporteFmt}</td>
                                <td data-label="%">${pct}%</td>
                                <td data-label="Status">${badge}</td>
                            </tr>`;
                    }).join('');

                    const totalMetaFmt   = obj.valor_alvo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                    const totalAporteFmt = obj.saldo_alocado_total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

                    return `
                        <div class="card" style="width:100%;max-width:100%;margin-bottom:16px;flex:unset;">
                            <p style="margin:0 0 4px;font-size:15px;font-weight:bold;color:var(--text-primary);">
                                ${obj.descricao}
                            </p>
                            <p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">
                                Alvo: ${totalMetaFmt} &nbsp;|&nbsp; Aportado: ${totalAporteFmt} &nbsp;|&nbsp; Progresso geral: <strong>${progresso}%</strong>
                            </p>
                            <div style="overflow-x:auto;">
                                <table class="rotinas-table table-cards" style="margin-top:0;">
                                    <thead>
                                        <tr>
                                            <th>Meta</th>
                                            <th>Data Limite</th>
                                            <th>Esperado</th>
                                            <th>Realizado</th>
                                            <th>%</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${linhasMetas || '<tr><td colspan="6" style="color:var(--text-muted);">Sem metas cadastradas.</td></tr>'}
                                    </tbody>
                                </table>
                            </div>
                        </div>`;
                }).join('')}
            `;
        })
        .catch(error => {
            console.error('Erro ao carregar detalhe da pessoa:', error);
            container.innerHTML = '<p style="color:var(--status-danger);">Erro ao carregar dados desta pessoa.</p>';
        });
}
