// public/js/pix_automatico/pix_automatico.js
// Painel do Pix Automático (Efí): saúde, recorrências, cobranças e trilha de
// eventos. Backend: routes/route_pix_automatico.js (/api/admin/pix-automatico/*).

let pixAutoAba = 'recorrencias';

function escPa(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const brlPa = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHoraPa = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const dataPa = (iso) => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—';

function badgePa(status) {
    const ok = ['ATIVA', 'LIQUIDADA', 'info'];
    const ruim = ['FALHA', 'ERRO_CRIACAO', 'DIVERGENTE', 'REJEITADA', 'error'];
    const cls = ok.includes(status) ? 'badge-success' : ruim.includes(status) ? 'badge-danger' : 'badge-warning';
    return `<span class="badge ${cls}">${escPa(status)}</span>`;
}

function statusRotinaPa(ultima, limiteHoras) {
    if (!ultima) return '<span class="badge badge-danger">nunca executou</span>';
    const horas = (Date.now() - new Date(ultima).getTime()) / 3600000;
    const cls = horas > limiteHoras ? 'badge-danger' : 'badge-success';
    return `<span class="badge ${cls}">${dataHoraPa(ultima)}</span>`;
}

async function pixAutoFetch(url, opts) {
    const r = await fetch(url, opts);
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dados.error || `HTTP ${r.status}`);
    return dados;
}

async function loadPixAutomaticoPanel() {
    const centerPanel = document.querySelector('.center-panel');
    if (!centerPanel) return;
    centerPanel.innerHTML = '<h2>Pix Automático</h2><p class="push-intro">Carregando...</p>';

    let resumo;
    try { resumo = await pixAutoFetch('/api/admin/pix-automatico/resumo'); }
    catch (e) { centerPanel.innerHTML = `<h2>Pix Automático</h2><p class="push-empty" style="color:var(--status-danger);">${escPa(e.message)}</p>`; return; }

    const cont = (lista, st) => Number((lista.find(x => x.status === st) || {}).total || 0);
    const valorCob = (st) => Number((resumo.cobrancas.find(x => x.status === st) || {}).valor || 0);
    const ultima = (tipo) => (resumo.ultimas.find(x => x.tipo === tipo) || {}).ultima;
    const alertas = [];
    if (!resumo.ativo) alertas.push('Recurso DESLIGADO (PIX_AUTOMATICO_ATIVO=false): o app não oferece e as rotinas não fazem nada.');
    if (!resumo.webhook_configurado) alertas.push('PIX_AUTOMATICO_WEBHOOK_SECRET não configurado no servidor.');
    if (resumo.erros_24h > 0) alertas.push(`${resumo.erros_24h} evento(s) de ERRO nas últimas 24h — veja a aba Eventos.`);
    if (resumo.cobrancas_atrasadas > 0) alertas.push(`${resumo.cobrancas_atrasadas} cobrança(s) abertas há mais de 8 dias do vencimento — possível webhook perdido.`);
    if (cont(resumo.cobrancas, 'DIVERGENTE') > 0) alertas.push('Há cobrança(s) com valor DIVERGENTE: NÃO foram creditadas, revisar manualmente.');

    centerPanel.innerHTML = `
        <h2>Pix Automático</h2>
        <p class="push-intro">Débito mensal da parcela de cada objetivo (Efí). Cada passo fica gravado na trilha de eventos; erros abrem ticket em Erros.</p>

        ${alertas.length ? `<div class="card" style="border-left:4px solid var(--status-danger);margin-bottom:12px;"><div class="card-content">${alertas.map(a => `<p>⚠️ ${escPa(a)}</p>`).join('')}</div></div>` : '<p style="color:var(--status-success);">✅ Nenhum alerta.</p>'}

        <div class="cards-basico">
            <div class="card"><div class="card-content"><p><strong>Recorrências ativas</strong></p><p>${cont(resumo.recorrencias, 'ATIVA')}</p><p style="font-size:12px;">pendentes: ${cont(resumo.recorrencias, 'PENDENTE')} · canceladas: ${cont(resumo.recorrencias, 'CANCELADA')} · inativas: ${cont(resumo.recorrencias, 'INATIVA')}</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Liquidado (90 dias)</strong></p><p>${brlPa(valorCob('LIQUIDADA'))}</p><p style="font-size:12px;">${cont(resumo.cobrancas, 'LIQUIDADA')} cobrança(s)</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Falhas (90 dias)</strong></p><p>${cont(resumo.cobrancas, 'FALHA') + cont(resumo.cobrancas, 'ERRO_CRIACAO')}</p><p style="font-size:12px;">divergentes: ${cont(resumo.cobrancas, 'DIVERGENTE')}</p></div></div>
            <div class="card"><div class="card-content"><p><strong>Taxa Efí a recuperar (Lulu)</strong></p><p>${brlPa(Number(resumo.lulu.taxa) - Number(resumo.lulu.recuperado))}</p><p style="font-size:12px;">total ${brlPa(resumo.lulu.taxa)} · recuperado ${brlPa(resumo.lulu.recuperado)}</p></div></div>
        </div>

        <h3 style="margin-top:16px;">Monitoria</h3>
        <table style="max-width:640px;">
            <tbody>
                <tr><td style="text-align:left;">Última criação de cobranças (diário 07:30)</td><td>${statusRotinaPa(ultima('cron_criar_cobrancas_fim'), 26)}</td></tr>
                <tr><td style="text-align:left;">Última sincronização (a cada 30 min)</td><td>${statusRotinaPa(ultima('cron_sincronizar_fim'), 2)}</td></tr>
                <tr><td style="text-align:left;">Último webhook recebido da Efí</td><td>${ultima('webhook_recebido') ? dataHoraPa(ultima('webhook_recebido')) : '—'}</td></tr>
                <tr><td style="text-align:left;">Erros nas últimas 24h</td><td>${resumo.erros_24h > 0 ? `<span class="badge badge-danger">${resumo.erros_24h}</span>` : '<span class="badge badge-success">0</span>'}</td></tr>
            </tbody>
        </table>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:16px 0;">
            <button class="config-button" id="paBtnWebhooks">Registrar webhooks na Efí</button>
            <button class="config-button" id="paBtnCriar">Executar criação de cobranças agora</button>
            <button class="config-button" id="paBtnSync">Sincronizar agora</button>
            <button class="config-button" id="paBtnConvite">Enviar convite (push) aos elegíveis</button>
            <span id="paMsg" style="align-self:center;"></span>
        </div>

        <div class="push-escopo-toggle" style="max-width:520px;margin-bottom:8px;">
            <button type="button" class="push-escopo-opt paAba ${pixAutoAba === 'recorrencias' ? 'active' : ''}" data-aba="recorrencias">Recorrências</button>
            <button type="button" class="push-escopo-opt paAba ${pixAutoAba === 'cobrancas' ? 'active' : ''}" data-aba="cobrancas">Cobranças</button>
            <button type="button" class="push-escopo-opt paAba ${pixAutoAba === 'eventos' ? 'active' : ''}" data-aba="eventos">Eventos</button>
            <button type="button" class="push-escopo-opt paAba ${pixAutoAba === 'erros' ? 'active' : ''}" data-aba="erros">Só erros</button>
        </div>
        <div id="paTabela"><p class="push-empty">Carregando...</p></div>
    `;

    const msg = (t, ok = true) => { const el = document.getElementById('paMsg'); el.textContent = t; el.style.color = ok ? 'var(--status-success)' : 'var(--status-danger)'; };
    const acao = (id, url, confirmTxt) => document.getElementById(id).addEventListener('click', async () => {
        if (confirmTxt && !confirm(confirmTxt)) return;
        msg('Executando...');
        try { const r = await pixAutoFetch(url, { method: 'POST' }); msg(`OK ${JSON.stringify(r).slice(0, 120)}`); carregarPixAutoTabela(); }
        catch (e) { msg(e.message, false); }
    });
    acao('paBtnWebhooks', '/api/admin/pix-automatico/webhooks/registrar', 'Registrar/atualizar os webhooks de recorrência e cobrança na Efí?');
    acao('paBtnCriar', '/api/admin/pix-automatico/executar/criar-cobrancas', 'Rodar a criação de cobranças agora?');
    acao('paBtnSync', '/api/admin/pix-automatico/executar/sincronizar');
    document.getElementById('paBtnConvite').addEventListener('click', async () => {
        msg('Contando elegíveis...');
        try {
            const post = (simular) => pixAutoFetch('/api/admin/pix-automatico/convite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ simular }) });
            const previa = await post(true);
            if (!previa.elegiveis) { msg('Nenhum usuário elegível sem convite anterior.'); return; }
            if (!confirm(`Enviar o convite de débito automático para ${previa.elegiveis} usuário(s)? Cada usuário recebe uma única vez.`)) { msg(''); return; }
            const r = await post(false);
            msg(`Convite enviado: ${r.enviados} de ${r.elegiveis}.`);
            carregarPixAutoTabela();
        } catch (e) { msg(e.message, false); }
    });

    document.querySelectorAll('.paAba').forEach(b => b.addEventListener('click', () => {
        pixAutoAba = b.dataset.aba;
        document.querySelectorAll('.paAba').forEach(x => x.classList.toggle('active', x === b));
        carregarPixAutoTabela();
    }));
    carregarPixAutoTabela();
}

async function carregarPixAutoTabela() {
    const wrap = document.getElementById('paTabela');
    if (!wrap) return;
    try {
        if (pixAutoAba === 'recorrencias') {
            const l = await pixAutoFetch('/api/admin/pix-automatico/recorrencias');
            wrap.innerHTML = tabelaPa(['#', 'Usuário', 'Objetivo', 'Dia', 'Parcela ref.', 'Início', 'Status', 'Motivo', 'Criada'],
                l.map(r => [r.id, `${escPa(r.apelido || '—')} (${r.usuario_id})`, escPa(r.objetivo_descricao || r.objetivo_id), r.dia_pagamento, brlPa(r.valor_referencia), dataPa(r.data_inicial), badgePa(r.status), escPa(r.motivo_status || '—'), dataHoraPa(r.criado_em)]));
        } else if (pixAutoAba === 'cobrancas') {
            const l = await pixAutoFetch('/api/admin/pix-automatico/cobrancas');
            wrap.innerHTML = tabelaPa(['#', 'Rec.', 'Usuário', 'Ciclo', 'Vencimento', 'Valor', 'Status', 'Efí', 'Tent.', 'Motivo', 'Creditado'],
                l.map(c => [c.id, c.recorrencia_id, c.usuario_id, dataPa(c.ciclo), dataPa(c.data_vencimento), brlPa(c.valor), badgePa(c.status), escPa(c.status_efi || '—'), c.tentativas, escPa(c.motivo || '—'), dataHoraPa(c.creditado_em)]));
        } else {
            const nivel = pixAutoAba === 'erros' ? '?nivel=error' : '';
            const l = await pixAutoFetch('/api/admin/pix-automatico/eventos' + nivel);
            wrap.innerHTML = tabelaPa(['Quando', 'Nível', 'Origem', 'Tipo', 'Rec.', 'Cobr.', 'Usuário', 'Detalhe'],
                l.map(e => [dataHoraPa(e.criado_em), badgePa(e.nivel), escPa(e.origem), `<code>${escPa(e.tipo)}</code>`, e.recorrencia_id ?? '—', e.cobranca_id ?? '—', e.usuario_id ?? '—', `<span title="${escPa(e.detalhe || '')}">${escPa((e.detalhe || '').slice(0, 140))}</span>`]));
        }
    } catch (e) {
        wrap.innerHTML = `<p class="push-empty" style="color:var(--status-danger);">${escPa(e.message)}</p>`;
    }
}

function tabelaPa(cabecalho, linhas) {
    if (!linhas.length) return '<p class="push-empty">Nada por aqui ainda.</p>';
    return `<table><thead><tr>${cabecalho.map(h => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${linhas.map(l => `<tr>${l.map(c => `<td>${c ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
