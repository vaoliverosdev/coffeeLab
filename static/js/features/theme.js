import { loadVendor } from '../shared/vendor.js';
import { showToast } from '../shared/ui.js';

export async function loadStats() {
  try {
    const [stats] = await Promise.all([
      import('./stats.js'),
      window.Chart || loadVendor('chart.umd.js').catch(() => null),
    ]);
    await stats.fetchAndRenderStats();
  } catch {
    showToast('Nao foi possivel abrir as estatisticas. Recarregue a pagina.', 'error');
  }
}

function toggleTheme() {
  const root = document.documentElement;
  const currentTheme = root.getAttribute('data-theme') || 'dark';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

  // Aplica o tema visual
  root.classList.add('theme-switching');
  root.setAttribute('data-theme', newTheme);
  requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.remove('theme-switching')));
  localStorage.setItem('coffeelab-theme', newTheme);

  // Redesenha os gráficos com as cores do novo tema se estiver na página de estatísticas.
  if (location.hash === '#/stats') {
    loadStats();
  }
}

function initTheme() {
  const savedTheme = localStorage.getItem('coffeelab-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
}

document.getElementById('theme-toggle').addEventListener('click', toggleTheme);

initTheme();
