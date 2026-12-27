document.addEventListener("DOMContentLoaded", () => {
    console.log("DOM fully loaded and parsed");

    // Referências aos elementos do DOM
    const padraoButton = document.getElementById("padraoButton");
    const personalizadoButton = document.getElementById("personalizadoButton");
    const atualizarButton = document.getElementById("atualizarButton");
    const flagSelect = document.getElementById("flag-select");
    const mainContainer = document.getElementById("main-container");
    const dashboardButton = document.getElementById("dashboardButton");
    const usuariosButton = document.getElementById("usuariosButton");
    const resultadosButton = document.getElementById("resultadosButton");
    const pinsButton = document.getElementById("pinsButton");
    const ecossistemaButton = document.getElementById("ecossistemaButton");
    const receitasButton = document.getElementById("receitasButton");
    const rotinasButton = document.getElementById("rotinasButton");
    const assinaturasButton = document.getElementById("assinaturasButton");
    const emblemasButton = document.getElementById("emblemasButton");
    const saquesButton = document.getElementById("saquesButton");
    const depositosButton = document.getElementById("depositosButton");
    const rankingButton   = document.getElementById("rankingButton");
    const saudeUsuariosButton = document.getElementById("saudeUsuariosButton");
    const luluButton      = document.getElementById("luluButton");
    const analyticsFinanceiroButton = document.getElementById("analyticsFinanceiroButton");
    const analyticsAquisicaoButton  = document.getElementById("analyticsAquisicaoButton");
    const pixAutomaticoButton = document.getElementById("pixAutomaticoButton");
    const chatIaButton    = document.getElementById("chatIaButton");
    const familiaButton   = document.getElementById("familiaButton");
    const pushButton      = document.getElementById("pushButton");
    const errosButton     = document.getElementById("errosButton");
    const adminButton     = document.getElementById("adminButton");

    console.log("Element references initialized");

    // -------------------------------------------------------
    // Roteamento client-side via History API
    // -------------------------------------------------------

    // Atualiza a URL sem recarregar a página (no-op se já estiver no mesmo path)
    function pushRoute(path) {
        if (window.location.pathname !== path) {
            window.history.pushState({ path }, '', path);
        }
    }

    // Mapa de path → botão responsável por carregar o conteúdo da aba
    const tabRouteMap = {
        '/dashboard':              dashboardButton,
        '/usuarios':               usuariosButton,
        '/resultados-financeiros': resultadosButton,
        '/pins':                   pinsButton,
        '/ecossistema':            ecossistemaButton,
        '/receitas':               receitasButton,
        '/assinaturas':            assinaturasButton,
        '/emblemas':               emblemasButton,
        '/saques':                 saquesButton,
        '/depositos':              depositosButton,
        '/rotinas':                rotinasButton,
        '/ranking':                rankingButton,
        '/saude-usuarios':         saudeUsuariosButton,
        '/lulu':                   luluButton,
        '/analytics-financeiro':   analyticsFinanceiroButton,
        '/analytics-aquisicao':    analyticsAquisicaoButton,
        '/pix-automatico':         pixAutomaticoButton,
        '/chat-ia':                chatIaButton,
        '/familia':                familiaButton,
        '/push':                   pushButton,
        '/erros':                  errosButton,
        '/admin':                  adminButton,
    };

    // Carrega o conteúdo da aba correspondente ao path (simula clique no botão).
    // Path desconhecido ou raiz ('/') cai no Dashboard, que agora é a tela padrão.
    function loadTabFromPath(pathname) {
        const btn = tabRouteMap[pathname] || dashboardButton;
        if (btn) btn.click();
    }

    // Navegar pelo histórico do browser (botões Voltar / Avançar)
    window.addEventListener('popstate', (event) => {
        loadTabFromPath(event.state?.path || '/dashboard');
    });

    // Após autenticação confirmada: define o estado inicial do histórico e
    // carrega a aba correspondente à URL atual (ex: acesso direto a /usuarios)
    document.addEventListener('jinx:auth-ready', () => {
        const currentPath = window.location.pathname;
        window.history.replaceState({ path: currentPath }, '', currentPath);
        loadTabFromPath(currentPath);
    });

    // -------------------------------------------------------
    // Event listeners dos botões (com atualização de URL)
    // -------------------------------------------------------

    if (dashboardButton) {
        dashboardButton.addEventListener("click", () => {
            pushRoute('/dashboard');
            loadDashboardResults();
        });
    }

    if (usuariosButton) {
        usuariosButton.addEventListener("click", () => {
            console.log("Botão 'Usuários' clicado");
            pushRoute('/usuarios');
            showUserCards();
        });
    }

    if (resultadosButton) {
        resultadosButton.addEventListener("click", () => {
            console.log("Botão 'Resultados Financeiros' clicado");
            pushRoute('/resultados-financeiros');
            loadFinancialResults();
        });
    }

    if (pinsButton) {
        pinsButton.addEventListener("click", () => {
            console.log("Botão 'Pins' clicado");
            pushRoute('/pins');
            loadPinsResults();
        });
    }

    if (ecossistemaButton) {
        ecossistemaButton.addEventListener("click", () => {
            console.log("Botão 'Ecossistema' clicado");
            pushRoute('/ecossistema');
            loadEcossistemaResults();
        });
    }

    if (receitasButton) {
        receitasButton.addEventListener("click", () => {
            console.log("Botão 'Receitas' clicado");
            pushRoute('/receitas');
            loadReceitasResults();
        });
    }

    if (rotinasButton) {
        rotinasButton.addEventListener("click", () => {
            console.log("Botão 'Rotinas' clicado");
            pushRoute('/rotinas');
            loadRotinasResults();
        });
    }

    if (assinaturasButton) {
        assinaturasButton.addEventListener("click", () => {
            console.log("Botão 'Assinaturas' clicado");
            pushRoute('/assinaturas');
            loadAssinaturasResults();
        });
    }

    if (emblemasButton) {
        emblemasButton.addEventListener("click", () => {
            console.log("Botão 'Emblemas' clicado");
            pushRoute('/emblemas');
            loadEmblemasResults();
        });
    }

    if (saquesButton) {
        saquesButton.addEventListener("click", () => {
            console.log("Botão 'Saques' clicado");
            pushRoute('/saques');
            loadSaquesResults();
        });
    }

    if (depositosButton) {
        depositosButton.addEventListener("click", () => {
            console.log("Botão 'Depositos' clicado");
            pushRoute('/depositos');
            loadDepositosResults();
        });
    }

    if (rankingButton) {
        rankingButton.addEventListener("click", () => {
            console.log("Botão 'Ranking' clicado");
            pushRoute('/ranking');
            loadRankingResults();
        });
    }

    if (saudeUsuariosButton) {
        saudeUsuariosButton.addEventListener("click", () => {
            pushRoute('/saude-usuarios');
            loadSaudeUsuariosResults();
        });
    }

    if (luluButton) {
        luluButton.addEventListener("click", () => {
            console.log("Botão 'Lulu' clicado");
            pushRoute('/lulu');
            loadLuluResults();
        });
    }

    if (chatIaButton) {
        chatIaButton.addEventListener("click", () => {
            pushRoute('/chat-ia');
            loadChatIaResults();
        });
    }

    if (familiaButton) {
        familiaButton.addEventListener("click", () => {
            pushRoute('/familia');
            loadFamiliaResults();
        });
    }

    if (pushButton) {
        pushButton.addEventListener("click", () => {
            pushRoute('/push');
            loadPushPanel();
        });
    }

    if (analyticsFinanceiroButton) {
        analyticsFinanceiroButton.addEventListener("click", () => {
            pushRoute('/analytics-financeiro');
            loadAnalyticsFinanceiroPanel();
        });
    }

    if (analyticsAquisicaoButton) {
        analyticsAquisicaoButton.addEventListener("click", () => {
            pushRoute('/analytics-aquisicao');
            loadAnalyticsAquisicaoPanel();
        });
    }

    if (pixAutomaticoButton) {
        pixAutomaticoButton.addEventListener("click", () => {
            pushRoute('/pix-automatico');
            loadPixAutomaticoPanel();
        });
    }

    if (errosButton) {
        errosButton.addEventListener("click", () => {
            pushRoute('/erros');
            loadErrosPanel();
        });
    }

    if (adminButton) {
        adminButton.addEventListener("click", () => {
            console.log("Botão 'Admin' clicado");
            pushRoute('/admin');
            loadAdminPanel();
        });
    }

    // -------------------------------------------------------
    // Gaveta de navegação (mobile): abre/fecha via hambúrguer,
    // clique no overlay, ou ao escolher qualquer item do menu.
    // -------------------------------------------------------
    const navToggle = document.getElementById("navToggle");
    const navOverlay = document.getElementById("navOverlay");
    const leftPanel = document.querySelector(".left-panel");

    function closeNavDrawer() {
        if (leftPanel) leftPanel.classList.remove("open");
        if (navOverlay) navOverlay.classList.remove("visible");
        if (navToggle) navToggle.setAttribute("aria-expanded", "false");
    }

    function toggleNavDrawer() {
        if (!leftPanel) return;
        const isOpen = leftPanel.classList.toggle("open");
        if (navOverlay) navOverlay.classList.toggle("visible", isOpen);
        if (navToggle) navToggle.setAttribute("aria-expanded", String(isOpen));
    }

    if (navToggle) navToggle.addEventListener("click", toggleNavDrawer);
    if (navOverlay) navOverlay.addEventListener("click", closeNavDrawer);

    // Destaca no menu qual seção está aberta agora — único listener delegado,
    // cobre clique direto do usuário e os .click() sintéticos disparados por
    // loadTabFromPath (navegação por URL, botão voltar/avançar do browser).
    if (leftPanel) {
        leftPanel.addEventListener("click", (event) => {
            const btn = event.target.closest("button.config-button");
            if (!btn) return;
            leftPanel.querySelectorAll("button.config-button.nav-active").forEach((b) => b.classList.remove("nav-active"));
            btn.classList.add("nav-active");
        });
    }

    // Fecha a gaveta automaticamente ao escolher qualquer seção do menu
    if (leftPanel) {
        leftPanel.querySelectorAll("button.config-button").forEach((btn) => {
            btn.addEventListener("click", closeNavDrawer);
        });
    }

});
