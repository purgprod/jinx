// public/js/design_tokens.js
// Espelho em JS dos tokens de cor definidos em :root no style.css — usado pelos
// módulos que montam cor dinamicamente (badges, indicadores, cards de KPI),
// pra não espalhar hex soltos de novo pelos arquivos.
window.PURG_COLORS = {
    accent: '#4682B4',
    accentHover: '#1E90FF',

    success: '#0ca30c',
    warning: '#fab219',
    danger: '#d03b3b',

    textPrimary: '#F5F6F8',
    textSecondary: '#A9B2C0',
    textMuted: '#7C8494',

    chart: {
        blue: '#3987e5',
        orange: '#d95926',
        aqua: '#199e70',
        yellow: '#c98500',
        magenta: '#d55181',
        violet: '#9085e9',
    },
};
