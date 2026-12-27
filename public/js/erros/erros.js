// public/js/erros/erros.js
// Painel de administração do sistema de tickets de erro (5xx, falha de
// rede, crash de tela — ver services/erros_service.js no backend). Dá pra
// ver os tickets agrupados e resolver direto por aqui, sem depender do n8n.

let errosStatusAtual = 'aberto';

function escapeHtmlErros(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

function formatarDataHoraErros(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function badgeStatusErro(status) {
    return status === 'resolvido'
        ? '<span class="badge badge-success">Resolvido</span>'
        : '<span class="badge badge-danger">Aberto</span>';
}

function loadErrosPanel() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    centerPanel.innerHTML = `
        <h2>Erros</h2>
        <p class="push-intro">Erros inesperados (5xx, falha de rede, crash de tela) agrupados por assinatura.
           A primeira ocorrência de cada um dispara aviso pro n8n; as seguintes só somam no mesmo ticket.
           Resolver aqui avisa via push todo usuário que teve aquele erro.</p>

        <div class="push-escopo-toggle" style="max-width:420px;margin-bottom:8px;">
            <button type="button" class="push-escopo-opt errosFiltroBtn active" data-status="aberto">Abertos</button>
            <button type="button" class="push-escopo-opt errosFiltroBtn" data-status="resolvido">Resolvidos</button>
            <button type="button" class="push-escopo-opt errosFiltroBtn" data-status="todos">Todos</button>
        </div>

        <div id="errosTabelaWrap"></div>
    `;

    errosStatusAtual = 'aberto';
    iniciarPainelErros();
}

function renderErrosTabela(tickets) {
    const wrap = document.getElementById('errosTabelaWrap');
    if (!wrap) return;

    if (!tickets.length) {
        wrap.innerHTML = '<p class="push-empty">Nenhum erro por aqui. 🎉</p>';
        return;
    }

    wrap.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th>#</th>
                    <th>Mensagem</th>
                    <th>Rota / Tela</th>
                    <th>Ocorrências</th>
                    <th>Usuários afetados</th>
                    <th>Primeira</th>
                    <th>Última</th>
                    <th>Status</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>
                ${tickets.map(t => `
                    <tr data-ticket-id="${t.id}">
                        <td>${t.id}</td>
                        <td style="text-align:left;max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtmlErros(t.mensagem || '')}">${escapeHtmlErros(t.mensagem || '—')}</td>
                        <td><code>${escapeHtmlErros(t.rota || '—')}</code></td>
                        <td>${t.total_ocorrencias}</td>
                        <td>${t.usuarios_afetados}</td>
                        <td>${formatarDataHoraErros(t.primeira_ocorrencia_em)}</td>
                        <td>${formatarDataHoraErros(t.ultima_ocorrencia_em)}</td>
                        <td>${badgeStatusErro(t.status)}</td>
                        <td><button class="config-button errosVerBtn" style="padding:6px 14px;" data-ticket-id="${t.id}">Ver</button></td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

function carregarErros() {
    const wrap = document.getElementById('errosTabelaWrap');
    if (wrap) wrap.innerHTML = '<p class="push-empty">Carregando...</p>';

    fetch(`/api/admin/erros?status=${encodeURIComponent(errosStatusAtual)}&limit=100`)
        .then(r => r.json())
        .then(data => renderErrosTabela(data.tickets || []))
        .catch(() => {
            if (wrap) wrap.innerHTML = '<p class="push-empty" style="color:var(--status-danger);">Erro ao carregar tickets.</p>';
        });
}

function fecharModalErro() {
    const overlay = document.getElementById('erroDetalheModal');
    if (overlay) overlay.remove();
}

function abrirModalErro(ticketId) {
    fetch(`/api/admin/erros/${ticketId}`)
        .then(r => r.json())
        .then(data => {
            if (!data.ticket) {
                alert(data.error || 'Ticket não encontrado.');
                return;
            }
            renderModalErro(data.ticket, data.ocorrencias || []);
        })
        .catch(() => alert('Erro ao carregar detalhe do ticket.'));
}

// Passo a passo do que o usuário fez em volta da ocorrência (30 min antes
// até 2 min depois — ver models/erros/model_erros_tickets.js). Só vem
// preenchido nas 10 ocorrências mais recentes; `undefined` = não carregado.
function renderReplayOcorrencia(o) {
    if (!o.usuario_id || o.replay === undefined) return '';
    if (!o.replay.length) {
        return '<div style="margin-top:6px;color:var(--text-muted);font-size:12px;">Sem replay gravado pra essa ocorrência.</div>';
    }
    const passos = o.replay.map(e => {
        const corStatus = e.status_code >= 500 ? 'var(--status-danger)' : e.status_code >= 400 ? 'var(--status-warning, #d97706)' : 'var(--text-muted)';
        const body = e.body_request && e.body_request !== '{}'
            ? `<pre style="margin:2px 0 0 0;font-size:11px;white-space:pre-wrap;word-break:break-word;color:var(--text-secondary);">${escapeHtmlErros(String(e.body_request).substring(0, 500))}</pre>`
            : '';
        return `
            <li style="margin:4px 0;">
                <span style="color:var(--text-muted);">${formatarDataHoraErros(e.criado_em)}</span>
                <code>${escapeHtmlErros(e.metodo)} ${escapeHtmlErros(e.rota)}</code>
                <strong style="color:${corStatus};">${e.status_code}</strong>
                ${body}
            </li>`;
    }).join('');
    return `
        <details style="margin-top:6px;">
            <summary style="cursor:pointer;font-size:12px;">O que o usuário fez (${o.replay.length} passo${o.replay.length > 1 ? 's' : ''})</summary>
            <ol style="margin:6px 0 0 18px;padding:0;font-size:12px;">${passos}</ol>
        </details>`;
}

function renderModalErro(ticket, ocorrencias) {
    fecharModalErro();

    const jaResolvido = ticket.status === 'resolvido';
    const painelResolver = jaResolvido
        ? `<div class="erro-solucao-box"><strong>Solução:</strong> ${escapeHtmlErros(ticket.solucao_texto || '')}<br>
             <span style="color:var(--text-muted);font-size:12px;">Resolvido em ${formatarDataHoraErros(ticket.resolvido_em)}</span></div>`
        : `
            <label class="push-field-label" style="margin-top:14px;">Marcar como resolvido</label>
            <textarea id="erroSolucaoTexto" class="push-textarea" rows="2" placeholder="O que foi corrigido? (vai no push pra quem teve esse erro)"></textarea>
            <div class="push-modal-actions">
                <span id="erroResolverStatus" style="font-size:13px;color:var(--text-muted);flex:1;"></span>
                <button id="erroResolverBtn" class="config-button" style="background:var(--status-success);border-color:var(--status-success);" data-ticket-id="${ticket.id}">Marcar resolvido</button>
            </div>
        `;

    const listaOcorrencias = ocorrencias.map(o => `
        <div class="erro-ocorrencia-item">
            <div style="display:flex;justify-content:space-between;gap:10px;">
                <code>${escapeHtmlErros(o.rota || '—')}</code>
                <span style="color:var(--text-muted);font-size:12px;">${formatarDataHoraErros(o.criado_em)}</span>
            </div>
            <div style="margin-top:4px;">${escapeHtmlErros(o.mensagem_erro || '')}</div>
            <div style="margin-top:4px;color:var(--text-muted);font-size:12px;">
                usuário: ${o.usuario_id ?? '—'}${o.notificado_resolucao ? ' · já notificado da resolução' : ''}
            </div>
            ${renderReplayOcorrencia(o)}
        </div>
    `).join('');

    const overlay = document.createElement('div');
    overlay.className = 'push-modal-overlay';
    overlay.id = 'erroDetalheModal';
    overlay.innerHTML = `
        <div class="push-modal" style="width:620px;">
            <h3>Ticket #${ticket.id} ${badgeStatusErro(ticket.status)}</h3>
            <p style="color:var(--text-secondary);font-size:13px;margin:0 0 14px;word-break:break-word;">${escapeHtmlErros(ticket.assinatura)}</p>

            <label class="push-field-label" style="margin-top:0;">Ocorrências (mais recentes primeiro)</label>
            <div class="erro-ocorrencias-lista">${listaOcorrencias || '<p class="push-empty">Nenhuma ocorrência registrada.</p>'}</div>

            ${painelResolver}

            <div class="push-modal-actions" style="margin-top:14px;">
                <button id="erroFecharModalBtn" class="config-button" style="background:transparent;">Fechar</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) fecharModalErro(); });
    document.getElementById('erroFecharModalBtn').addEventListener('click', fecharModalErro);

    const resolverBtn = document.getElementById('erroResolverBtn');
    if (resolverBtn) {
        resolverBtn.addEventListener('click', () => {
            const texto = document.getElementById('erroSolucaoTexto').value.trim();
            const status = document.getElementById('erroResolverStatus');
            if (!texto) {
                status.textContent = 'Descreva a solução antes de marcar como resolvido.';
                status.style.color = '#e74c3c';
                return;
            }
            resolverBtn.disabled = true;
            status.textContent = 'Resolvendo...';
            status.style.color = '#aaa';
            fetch(`/api/admin/erros/${ticket.id}/resolver`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ solucao_texto: texto }),
            })
                .then(r => r.json())
                .then(data => {
                    if (data.success) {
                        fecharModalErro();
                        carregarErros();
                    } else {
                        status.textContent = data.error || 'Erro ao resolver.';
                        status.style.color = '#e74c3c';
                        resolverBtn.disabled = false;
                    }
                })
                .catch(() => {
                    status.textContent = 'Erro de conexão.';
                    status.style.color = '#e74c3c';
                    resolverBtn.disabled = false;
                });
        });
    }
}

function iniciarPainelErros() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    centerPanel.addEventListener('click', (ev) => {
        const filtroBtn = ev.target.closest('.errosFiltroBtn');
        if (filtroBtn) {
            errosStatusAtual = filtroBtn.dataset.status;
            centerPanel.querySelectorAll('.errosFiltroBtn').forEach(b => b.classList.toggle('active', b === filtroBtn));
            carregarErros();
            return;
        }

        const verBtn = ev.target.closest('.errosVerBtn');
        if (verBtn) {
            abrirModalErro(verBtn.dataset.ticketId);
        }
    });

    carregarErros();
}

window.loadErrosPanel = loadErrosPanel;
