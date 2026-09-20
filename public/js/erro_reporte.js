// public/js/erro_reporte.js
// Reporta erros JS não tratados do PRÓPRIO painel Jinx pro mesmo sistema de
// tickets usado pelo app Purg (ver services/erros_service.js) — sem isso,
// um bug na interface do painel nunca virava ticket, só os erros que vinham
// do app dos usuários. Cobre o painel inteiro de uma vez (script global),
// já que ele tem ~20 telas e instrumentar catch por catch não escala.
(function () {
    function telaAtual() {
        return window.location.pathname || 'painel_desconhecido';
    }

    function reportar(mensagem, extra) {
        if (!mensagem) return;
        fetch('/api/v1/erros/reportar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                mensagem,
                tela: telaAtual(),
                contexto: { plataforma: 'jinx-admin', ...extra },
            }),
        }).catch(() => {});
    }

    window.addEventListener('error', (event) => {
        reportar(event.error?.message || event.message || 'Erro desconhecido no painel.', {
            stack: event.error?.stack || null,
        });
    });

    window.addEventListener('unhandledrejection', (event) => {
        const motivo = event.reason;
        reportar(motivo?.message || String(motivo ?? 'Promise rejeitada sem motivo.'), {
            stack: motivo?.stack || null,
        });
    });
})();
