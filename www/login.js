'use strict';
// Arquivo à parte: a política de segurança da página não deixa rodar script embutido.
const g = (() => { try { return localStorage.getItem('idioma'); } catch { return null; } })();
const EN = (g || navigator.language || 'pt').slice(0, 2) !== 'pt';
if (EN) { document.documentElement.lang = 'en'; document.title = 'Sign in · AI usage'; for (const e of document.querySelectorAll('[data-en]')) e.textContent = e.dataset.en; }
document.getElementById('idioma').onclick = () => { try { localStorage.setItem('idioma', EN ? 'pt' : 'en'); } catch {} location.reload(); };
