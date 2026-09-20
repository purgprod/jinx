function loadPushPanel() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    centerPanel.innerHTML = `
        <div class="push-header">
            <h2 style="margin:0;">Push</h2>
            <button id="pushNovoTemplateBtn" class="config-button" style="background:var(--status-success);border-color:var(--status-success);">+ Novo Template</button>
        </div>
        <p class="push-intro">Textos usados nas notificações push do app. <b>Individuais</b> (depósito, saque, etc.)
           disparam sozinhos quando o evento de negócio acontece no backend. <b>Broadcast</b> não disparam
           sozinhos — ficam prontos aqui pra você enviar manualmente pra todo mundo quando quiser
           (ex: mudança na taxa Selic).</p>

        <div class="push-section-title">Individuais — disparados pelo sistema</div>
        <div class="push-grid" id="pushListaIndividual"></div>

        <div class="push-section-title">Broadcast — você dispara manualmente</div>
        <div class="push-grid" id="pushListaBroadcast"></div>
    `;

    iniciarPainelPushTemplates();
    iniciarModalNovoTemplate();
}

function escapeHtmlPush(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

function extrairVariaveisTemplate(texto) {
    const encontradas = new Set();
    for (const m of String(texto ?? '').matchAll(/\{\{(\w+)\}\}/g)) encontradas.add(m[1]);
    return [...encontradas];
}

// Escapa o texto e destaca visualmente os {{placeholders}}, pra prévia da notificação.
function renderPreviewHtml(texto) {
    const escapado = escapeHtmlPush(texto || '');
    return escapado.replace(/\{\{(\w+)\}\}/g, '<span class="push-preview-var">{{$1}}</span>');
}

function atualizarPreviewEm(previewEl, titulo, corpo) {
    if (!previewEl) return;
    previewEl.querySelector('.push-preview-title').innerHTML = renderPreviewHtml(titulo) || '<span style="color:var(--text-muted);">Título da notificação</span>';
    previewEl.querySelector('.push-preview-body').innerHTML = renderPreviewHtml(corpo) || '<span style="color:var(--text-muted);">Corpo da notificação</span>';
}

function renderPushTemplateCard(t) {
    const variaveis = extrairVariaveisTemplate(t.titulo + ' ' + t.corpo);
    const dicaVariaveis = variaveis.length
        ? `<div class="push-var-chips">Variáveis: ${variaveis.map(v => `<code>{{${escapeHtmlPush(v)}}}</code>`).join(' ')}</div>`
        : '';
    const corBadge = t.escopo === 'broadcast' ? '#5b3fa0' : '#3A4A5E';

    return `
        <div class="push-card" data-tipo="${escapeHtmlPush(t.tipo)}">
            <div class="push-card-header">
                <div class="push-card-header-left">
                    <code class="push-tipo-badge" title="${escapeHtmlPush(t.tipo)}">${escapeHtmlPush(t.tipo)}</code>
                    <span class="push-escopo-badge" style="background:${corBadge};">${t.escopo === 'broadcast' ? 'Broadcast' : 'Individual'}</span>
                </div>
                <label class="switch" style="transform:scale(0.8);" title="Ativo">
                    <input type="checkbox" class="tplAtivoToggle" ${t.ativo ? 'checked' : ''}>
                    <span class="slider"></span>
                </label>
            </div>

            <label class="push-field-label">Título</label>
            <input type="text" class="tplTitulo push-input" value="${escapeHtmlPush(t.titulo)}">

            <label class="push-field-label">Corpo</label>
            <textarea class="tplCorpo push-textarea" rows="2">${escapeHtmlPush(t.corpo)}</textarea>
            ${dicaVariaveis}

            <label class="push-field-label">Prévia</label>
            <div class="push-preview">
                <div class="push-preview-icon">P</div>
                <div class="push-preview-text">
                    <div class="push-preview-title">${renderPreviewHtml(t.titulo)}</div>
                    <div class="push-preview-body">${renderPreviewHtml(t.corpo)}</div>
                </div>
            </div>

            <div class="push-card-actions">
                <button class="config-button tplSalvarBtn" style="padding:6px 18px;">Salvar</button>
                ${t.escopo === 'broadcast' ? '<button class="config-button tplEnviarBtn" style="padding:6px 18px;background:var(--accent);border-color:var(--accent);">Enviar agora</button>' : ''}
                <span class="tplStatus" style="font-size:13px;color:var(--text-muted);"></span>
            </div>

            <div class="tplEnviarPainel" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid #333;"></div>
        </div>
    `;
}

function carregarPushTemplates() {
    const listaIndividual = document.getElementById('pushListaIndividual');
    const listaBroadcast = document.getElementById('pushListaBroadcast');
    if (!listaIndividual || !listaBroadcast) return;

    listaIndividual.innerHTML = '<p class="push-empty">Carregando...</p>';
    listaBroadcast.innerHTML = '';

    fetch('/api/admin/push-templates')
        .then(r => r.json())
        .then(templates => {
            const individuais = templates.filter(t => t.escopo !== 'broadcast');
            const broadcasts = templates.filter(t => t.escopo === 'broadcast');

            listaIndividual.innerHTML = individuais.map(renderPushTemplateCard).join('')
                || '<p class="push-empty">Nenhum template individual cadastrado.</p>';
            listaBroadcast.innerHTML = broadcasts.map(renderPushTemplateCard).join('')
                || '<p class="push-empty">Nenhum template broadcast cadastrado.</p>';
        })
        .catch(() => {
            listaIndividual.innerHTML = '<p class="push-empty" style="color:var(--status-danger);">Erro ao carregar templates.</p>';
            listaBroadcast.innerHTML = '';
        });
}

function montarPainelEnvioBroadcast(card) {
    const painel = card.querySelector('.tplEnviarPainel');
    if (painel.style.display === 'block') {
        painel.style.display = 'none';
        painel.innerHTML = '';
        return;
    }

    const titulo = card.querySelector('.tplTitulo').value;
    const corpo = card.querySelector('.tplCorpo').value;
    const variaveis = extrairVariaveisTemplate(titulo + ' ' + corpo);

    const camposVariaveis = variaveis.map(v => `
        <div style="margin-bottom:8px;">
            <label class="push-field-label" style="margin-top:0;">${escapeHtmlPush(v)}</label>
            <input type="text" class="tplVarInput push-input" data-var="${escapeHtmlPush(v)}">
        </div>
    `).join('');

    painel.innerHTML = `
        <p style="font-size:13px;color:var(--status-warning);margin:0 0 10px;">⚠ Isso envia a notificação AGORA pra todo mundo que tem o app com push ativado. Use o "Salvar" antes se mudou o texto.</p>
        ${camposVariaveis}
        <button class="config-button tplConfirmarEnvioBtn" style="padding:6px 18px;background:var(--status-danger);border-color:var(--status-danger);">Confirmar envio pra todos</button>
        <span class="tplEnviarStatus" style="margin-left:10px;font-size:13px;color:var(--text-muted);"></span>
    `;
    painel.style.display = 'block';
}

function iniciarPainelPushTemplates() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;

    // Prévia ao vivo enquanto edita título/corpo
    centerPanel.addEventListener('input', (ev) => {
        if (!ev.target.classList.contains('tplTitulo') && !ev.target.classList.contains('tplCorpo')) return;
        const card = ev.target.closest('.push-card');
        if (!card) return;
        atualizarPreviewEm(card.querySelector('.push-preview'), card.querySelector('.tplTitulo').value, card.querySelector('.tplCorpo').value);
    });

    centerPanel.addEventListener('click', (ev) => {
        const card = ev.target.closest('.push-card');
        if (!card) return;
        const tipo = card.dataset.tipo;
        const status = card.querySelector('.tplStatus');

        if (ev.target.classList.contains('tplSalvarBtn')) {
            const titulo = card.querySelector('.tplTitulo').value.trim();
            const corpo = card.querySelector('.tplCorpo').value.trim();
            const ativo = card.querySelector('.tplAtivoToggle').checked;
            if (!titulo || !corpo) {
                status.textContent = 'Preencha título e corpo.';
                status.style.color = '#e74c3c';
                return;
            }
            ev.target.disabled = true;
            status.textContent = 'Salvando...';
            status.style.color = '#aaa';
            fetch(`/api/admin/push-templates/${encodeURIComponent(tipo)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ titulo, corpo, ativo }),
            })
                .then(r => r.json())
                .then(data => {
                    if (data.success) {
                        status.textContent = 'Salvo!';
                        status.style.color = '#2ecc71';
                    } else {
                        status.textContent = data.error || 'Erro ao salvar.';
                        status.style.color = '#e74c3c';
                    }
                })
                .catch(() => {
                    status.textContent = 'Erro de conexão.';
                    status.style.color = '#e74c3c';
                })
                .finally(() => { ev.target.disabled = false; });
            return;
        }

        if (ev.target.classList.contains('tplEnviarBtn')) {
            montarPainelEnvioBroadcast(card);
            return;
        }

        if (ev.target.classList.contains('tplConfirmarEnvioBtn')) {
            const painel = card.querySelector('.tplEnviarPainel');
            const enviarStatus = painel.querySelector('.tplEnviarStatus');
            const variaveis = {};
            painel.querySelectorAll('.tplVarInput').forEach(input => {
                variaveis[input.dataset.var] = input.value;
            });

            if (!confirm('Confirma o envio dessa notificação pra TODOS os usuários com push ativado?')) return;

            ev.target.disabled = true;
            enviarStatus.textContent = 'Enviando...';
            enviarStatus.style.color = '#aaa';
            fetch(`/api/admin/push-templates/${encodeURIComponent(tipo)}/enviar`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ variaveis }),
            })
                .then(r => r.json())
                .then(data => {
                    if (data.success) {
                        enviarStatus.textContent = 'Enviado!';
                        enviarStatus.style.color = '#2ecc71';
                    } else {
                        enviarStatus.textContent = data.error || 'Erro ao enviar.';
                        enviarStatus.style.color = '#e74c3c';
                    }
                })
                .catch(() => {
                    enviarStatus.textContent = 'Erro de conexão.';
                    enviarStatus.style.color = '#e74c3c';
                })
                .finally(() => { ev.target.disabled = false; });
        }
    });

    // O toggle "ativo" salva na hora (junto com título/corpo atuais do card),
    // igual ao switch de Debug no painel Admin — sem precisar clicar em Salvar.
    centerPanel.addEventListener('change', (ev) => {
        if (!ev.target.classList.contains('tplAtivoToggle')) return;
        const card = ev.target.closest('.push-card');
        const tipo = card.dataset.tipo;
        const titulo = card.querySelector('.tplTitulo').value.trim();
        const corpo = card.querySelector('.tplCorpo').value.trim();
        const ativo = ev.target.checked;
        const status = card.querySelector('.tplStatus');

        fetch(`/api/admin/push-templates/${encodeURIComponent(tipo)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ titulo, corpo, ativo }),
        })
            .then(r => r.json())
            .then(data => {
                if (data.success) {
                    status.textContent = ativo ? 'Ativado.' : 'Desativado.';
                    status.style.color = '#2ecc71';
                } else {
                    ev.target.checked = !ativo;
                    status.textContent = data.error || 'Erro ao salvar.';
                    status.style.color = '#e74c3c';
                }
            })
            .catch(() => {
                ev.target.checked = !ativo;
                status.textContent = 'Erro de conexão.';
                status.style.color = '#e74c3c';
            });
    });

    carregarPushTemplates();
}

// ── Modal de criação de novo template ───────────────────────────────────────
function iniciarModalNovoTemplate() {
    const abrirBtn = document.getElementById('pushNovoTemplateBtn');
    if (!abrirBtn) return;

    let escopoSelecionado = 'individual';

    function fecharModal() {
        const overlay = document.getElementById('pushNovoModal');
        if (overlay) overlay.remove();
    }

    function abrirModal() {
        escopoSelecionado = 'individual';
        const overlay = document.createElement('div');
        overlay.className = 'push-modal-overlay';
        overlay.id = 'pushNovoModal';
        overlay.innerHTML = `
            <div class="push-modal">
                <h3>Novo Template</h3>
                <p style="color:var(--text-secondary);font-size:13px;margin:0 0 10px;">Templates ficam disponíveis pra edição e envio assim que criados.</p>

                <label class="push-field-label" style="margin-top:0;">Tipo (identificador único)</label>
                <input type="text" id="pushNovoTipo" class="push-input" placeholder="ex: selic_alterada">

                <label class="push-field-label">Quem recebe?</label>
                <div class="push-escopo-toggle">
                    <button type="button" class="push-escopo-opt active" data-escopo="individual">
                        Individual<small>Uma pessoa, disparado por código</small>
                    </button>
                    <button type="button" class="push-escopo-opt" data-escopo="broadcast">
                        Broadcast<small>Todo mundo, você dispara aqui</small>
                    </button>
                </div>

                <label class="push-field-label">Título</label>
                <input type="text" id="pushNovoTitulo" class="push-input">

                <label class="push-field-label">Corpo</label>
                <textarea id="pushNovoCorpo" class="push-textarea" rows="2" placeholder="Use {{variavel}} pra valores dinâmicos"></textarea>

                <label class="push-field-label">Prévia</label>
                <div class="push-preview" id="pushNovoPreview">
                    <div class="push-preview-icon">P</div>
                    <div class="push-preview-text">
                        <div class="push-preview-title"><span style="color:var(--text-muted);">Título da notificação</span></div>
                        <div class="push-preview-body"><span style="color:var(--text-muted);">Corpo da notificação</span></div>
                    </div>
                </div>

                <div class="push-modal-actions">
                    <span id="pushTemplateCriarStatus" style="font-size:13px;color:var(--text-muted);flex:1;"></span>
                    <button id="pushNovoCancelarBtn" class="config-button" style="background:transparent;">Cancelar</button>
                    <button id="pushTemplateCriarBtn" class="config-button" style="background:var(--status-success);border-color:var(--status-success);">Criar template</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const tipoInput = document.getElementById('pushNovoTipo');
        const tituloInput = document.getElementById('pushNovoTitulo');
        const corpoInput = document.getElementById('pushNovoCorpo');
        const preview = document.getElementById('pushNovoPreview');
        const criarBtn = document.getElementById('pushTemplateCriarBtn');
        const criarStatus = document.getElementById('pushTemplateCriarStatus');

        overlay.addEventListener('click', (ev) => {
            if (ev.target === overlay) fecharModal();
        });
        document.getElementById('pushNovoCancelarBtn').addEventListener('click', fecharModal);

        overlay.querySelectorAll('.push-escopo-opt').forEach(opt => {
            opt.addEventListener('click', () => {
                escopoSelecionado = opt.dataset.escopo;
                overlay.querySelectorAll('.push-escopo-opt').forEach(o => o.classList.toggle('active', o === opt));
            });
        });

        function atualizarPreviewModal() {
            atualizarPreviewEm(preview, tituloInput.value, corpoInput.value);
        }
        tituloInput.addEventListener('input', atualizarPreviewModal);
        corpoInput.addEventListener('input', atualizarPreviewModal);

        criarBtn.addEventListener('click', () => {
            const tipo = tipoInput.value.trim();
            const titulo = tituloInput.value.trim();
            const corpo = corpoInput.value.trim();

            if (!tipo || !titulo || !corpo) {
                criarStatus.textContent = 'Preencha tipo, título e corpo.';
                criarStatus.style.color = '#e74c3c';
                return;
            }
            if (!/^[a-z0-9_]+$/.test(tipo)) {
                criarStatus.textContent = 'Tipo deve ter só letras minúsculas, números e "_" (ex: selic_alterada).';
                criarStatus.style.color = '#e74c3c';
                return;
            }

            criarBtn.disabled = true;
            criarStatus.textContent = 'Criando...';
            criarStatus.style.color = '#aaa';
            fetch('/api/admin/push-templates', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tipo, titulo, corpo, escopo: escopoSelecionado }),
            })
                .then(r => r.json())
                .then(data => {
                    if (data.success) {
                        fecharModal();
                        carregarPushTemplates();
                    } else {
                        criarStatus.textContent = data.error || 'Erro ao criar.';
                        criarStatus.style.color = '#e74c3c';
                    }
                })
                .catch(() => {
                    criarStatus.textContent = 'Erro de conexão.';
                    criarStatus.style.color = '#e74c3c';
                })
                .finally(() => { criarBtn.disabled = false; });
        });
    }

    abrirBtn.addEventListener('click', abrirModal);
}

window.loadPushPanel = loadPushPanel;
