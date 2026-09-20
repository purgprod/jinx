// public/js/chat_ia/chat_ia.js
// Tela de uso do chat com IA (Nami) — app e WhatsApp.

let chatIaHistoricoChart;
let chatIaFiltroCanal = '';
let chatIaBusca = '';
let chatIaOffset = 0;
const CHAT_IA_LIMITE_PAGINA = 50;

const PALETA_CHAT_IA = {
    chat: '#3987e5',
    whatsapp: '#199e70',
};

function formatarDataHora(dataStr) {
    return new Date(dataStr).toLocaleString('pt-BR');
}

function chatIaFormatarLabelMes(chaveAnoMes) {
    const nomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const [ano, mes] = chaveAnoMes.split('-');
    return `${nomes[parseInt(mes, 10) - 1]}/${ano.slice(2)}`;
}

function loadChatIaResults() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    chatIaFiltroCanal = '';
    chatIaBusca = '';
    chatIaOffset = 0;

    centerPanel.innerHTML = `
        <h2>Chat IA</h2>
        <div class="kpi-grid" id="chatIaKpis"></div>
        <div class="dashboard-charts">
            <div class="dashboard-chart-card" style="flex: 1 1 100%;">
                <h3>💬 Mensagens por mês</h3>
                <div class="dashboard-chart-canvas-wrap"><canvas id="chatIaHistoricoChart"></canvas></div>
            </div>
        </div>

        <div class="push-header" style="padding: 0 20px;">
            <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                <select id="chatIaFiltroCanal" class="input-busca">
                    <option value="">Todos os canais</option>
                    <option value="chat">Chat (app)</option>
                    <option value="whatsapp">WhatsApp</option>
                </select>
                <input type="text" id="chatIaBusca" class="input-busca" placeholder="Buscar por telefone, usuário ou mensagem...">
            </div>
        </div>

        <div style="padding: 20px; overflow-x: auto;">
            <table class="rotinas-table table-cards" id="chatIaTabela">
                <thead>
                    <tr>
                        <th>Data</th>
                        <th>Canal</th>
                        <th>Usuário/Telefone</th>
                        <th>Mensagem</th>
                        <th>Resposta</th>
                    </tr>
                </thead>
                <tbody id="chatIaTabelaBody"></tbody>
            </table>
            <div style="text-align:center; margin-top: 16px;">
                <button id="chatIaCarregarMais" class="button-azul">Carregar mais</button>
            </div>
        </div>
    `;

    document.getElementById('chatIaFiltroCanal').addEventListener('change', (e) => {
        chatIaFiltroCanal = e.target.value;
        chatIaOffset = 0;
        carregarMensagensChatIa(true);
    });

    let debounceBusca;
    document.getElementById('chatIaBusca').addEventListener('input', (e) => {
        clearTimeout(debounceBusca);
        debounceBusca = setTimeout(() => {
            chatIaBusca = e.target.value.trim();
            chatIaOffset = 0;
            carregarMensagensChatIa(true);
        }, 400);
    });

    document.getElementById('chatIaCarregarMais').addEventListener('click', () => {
        carregarMensagensChatIa(false);
    });

    carregarEstatisticasChatIa();
    carregarMensagensChatIa(true);
}

function carregarEstatisticasChatIa() {
    fetch('/api/admin/chat-ia/estatisticas')
        .then(response => response.ok ? response.json() : Promise.reject('Erro ao buscar estatísticas do chat IA'))
        .then(dados => {
            renderizarKpisChatIa(dados);
            renderizarGraficoChatIa(dados.mensagens_por_mes);
        })
        .catch(error => console.error('Erro ao carregar estatísticas do chat IA:', error));
}

function renderizarKpisChatIa(dados) {
    const container = document.getElementById('chatIaKpis');
    if (!container) return;

    const tiles = [
        { icone: '💬', label: 'Total de mensagens',  valor: dados.total_mensagens,   cor: '#2a78d6' },
        { icone: '📅', label: 'Mensagens hoje',       valor: dados.mensagens_hoje,    cor: '#eb6834' },
        { icone: '📱', label: 'Via chat (app)',       valor: dados.total_chat,        cor: '#1baf7a' },
        { icone: '🟢', label: 'Via WhatsApp',         valor: dados.total_whatsapp,    cor: '#1baf7a' },
        { icone: '👤', label: 'Usuários únicos',      valor: dados.usuarios_unicos,   cor: '#4a3aa7' },
    ];

    container.innerHTML = tiles.map(t => `
        <div class="card kpi-card" style="border-top-color:${t.cor}">
            <div class="kpi-icon">${t.icone}</div>
            <div class="kpi-value">${t.valor}</div>
            <div class="kpi-label">${t.label}</div>
        </div>
    `).join('');
}

function renderizarGraficoChatIa(dados) {
    const canvas = document.getElementById('chatIaHistoricoChart');
    if (!canvas || !dados) return;
    const ctx = canvas.getContext('2d');
    if (chatIaHistoricoChart) chatIaHistoricoChart.destroy();

    chatIaHistoricoChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: dados.map(d => chatIaFormatarLabelMes(d.mes)),
            datasets: [
                {
                    label: 'Chat (app)',
                    data: dados.map(d => d.chat),
                    backgroundColor: PALETA_CHAT_IA.chat,
                },
                {
                    label: 'WhatsApp',
                    data: dados.map(d => d.whatsapp),
                    backgroundColor: PALETA_CHAT_IA.whatsapp,
                },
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

function carregarMensagensChatIa(reiniciar) {
    const params = new URLSearchParams();
    if (chatIaFiltroCanal) params.set('canal', chatIaFiltroCanal);
    if (chatIaBusca) params.set('busca', chatIaBusca);
    params.set('limit', CHAT_IA_LIMITE_PAGINA);
    params.set('offset', chatIaOffset);

    fetch(`/api/admin/chat-ia/mensagens?${params.toString()}`)
        .then(response => response.ok ? response.json() : Promise.reject('Erro ao buscar mensagens do chat IA'))
        .then(dados => {
            const tbody = document.getElementById('chatIaTabelaBody');
            if (!tbody) return;
            if (reiniciar) tbody.innerHTML = '';

            tbody.innerHTML += dados.mensagens.map(m => `
                <tr>
                    <td data-label="Data">${formatarDataHora(m.created_at)}</td>
                    <td data-label="Canal">${m.canal === 'chat' ? '📱 Chat' : '🟢 WhatsApp'}</td>
                    <td data-label="Usuário/Telefone">${m.apelido || m.telefone || m.usuario_id || '—'}</td>
                    <td data-label="Mensagem">${m.mensagem}</td>
                    <td data-label="Resposta">${m.resposta}</td>
                </tr>
            `).join('');

            chatIaOffset += dados.mensagens.length;

            const botaoMais = document.getElementById('chatIaCarregarMais');
            if (botaoMais) botaoMais.style.display = dados.mensagens.length < CHAT_IA_LIMITE_PAGINA ? 'none' : 'inline-block';
        })
        .catch(error => console.error('Erro ao carregar mensagens do chat IA:', error));
}
