import { fetchAndRenderStats } from './stats.js';

function toggleTheme() {
  const root = document.documentElement;
  const currentTheme = root.getAttribute('data-theme') || 'dark';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

  // Aplica o tema visual
  root.setAttribute('data-theme', newTheme);
  localStorage.setItem('coffeelab-theme', newTheme);

  // Redesenha os gráficos com as cores do novo tema se estiver na página de estatísticas.
  if (location.hash === '#/stats' && typeof fetchAndRenderStats === 'function') {
    fetchAndRenderStats();
  }
}

function initTheme() {
  const savedTheme = localStorage.getItem('coffeelab-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
}

window.toggleTheme = toggleTheme;

initTheme();
