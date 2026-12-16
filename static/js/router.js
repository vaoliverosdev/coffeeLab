import { loadCold } from './features/cold.js';
import { initCalculator } from './features/calculator.js';
import { state } from './shared/state.js';
import { showToast } from './shared/ui.js';
import { fetchAndRenderDashboard } from './features/dashboard.js';
import { fetchAndRenderCoffees } from './features/coffees.js';
import { fetchAndRenderStock } from './features/stock.js';
import { fetchAndRenderRecipes } from './features/recipes.js';
import { fetchAndRenderExtractions } from './features/extractions.js';
import { fetchAndRenderSensoryLogs, fetchAndRenderSensoryExplorer } from './features/sensory.js';
import { refreshAiUsage, loadAiSessions } from './features/barista.js';
import { refreshNotifications } from './features/notifications.js';
import { loadStats } from './features/theme.js';

const views = document.querySelectorAll('.view');

const navLinks = document.querySelectorAll('.nav-link, .quick-nav a');
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('lab-icon');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#lab-' + name);
  svg.append(use);
  return svg;
}
navLinks.forEach(link => link.prepend(icon(link.dataset.view || 'logout')));
views.forEach(view => {
  const name = view.id.slice(5);
  const title = view.querySelector('h1');
  if (title && !['dashboard', 'ai'].includes(name)) title.prepend(icon(name));
});
document.querySelectorAll('#view-stats select[id^="stats-filter-"]').forEach(select => {
  select.addEventListener('change', loadStats);
});
initCalculator();
let previousView;
let navigation = 0;
const screens = new Map([
  ['dashboard', fetchAndRenderDashboard], ['coffees', fetchAndRenderCoffees],
  ['stock', fetchAndRenderStock], ['recipes', fetchAndRenderRecipes],
  ['extractions', fetchAndRenderExtractions], ['sensory', fetchAndRenderSensoryLogs],
  ['explorer', fetchAndRenderSensoryExplorer], ['stats', loadStats],
  ['inbox', refreshNotifications], ['profile', () => window.dispatchEvent(new Event('coffee:studio'))],
  ['ai', () => Promise.all([refreshAiUsage(), loadAiSessions(true)])],
]);
const deferred = new Map([
  ['beverages', async () => (await import('./features/beverages.js')).fetchAndRenderBeverages],
  ['community', async () => (await import('./features/community.js')).openCommunity],
  ['discover', async () => (await import('./features/discover.js')).discover],
]);


async function route() {
  const id = ++navigation;
  const token = state.token;
  const hash = location.hash.split('?')[0].replace('#', '') || '/dashboard';
  const name = hash.replace('/', '') || 'dashboard';
  navLinks.forEach((link) => {
    const active = link.dataset.view === name;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  views.forEach((v) => v.classList.remove('active'));
  const activeView = document.getElementById('view-' + name);
  if (activeView) {
    activeView.classList.add('active');
    if (previousView !== name) {
      document.getElementById('main').scrollTop = 0;
      document.scrollingElement.scrollTop = 0;
      previousView = name;
    }
  }

  if (!token || !activeView) return;
  const status=document.getElementById('route-status');
  const heading=activeView.querySelector('h1');
  const label=document.querySelector('.nav-link[aria-current="page"]')?.textContent.trim() || heading?.textContent || 'Coffee Lab';
  document.title=label+' · Coffee Lab';
  const main=document.getElementById('main');
  const indicator=document.getElementById('view-loading');
  if (!document.querySelector('dialog[open], .modal-overlay:not(.hidden)') && heading &&
      !activeView.contains(document.activeElement) && !document.activeElement.closest('.quick-nav')) {
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
  }
  const delay=setTimeout(()=>{
    if(id===navigation && token===state.token){
      indicator.hidden=false;
      status.textContent='Carregando '+label+'…';
    }
  },350);
  indicator.hidden=true;
  if (name === 'recipes') loadCold();
  try {
    const render = deferred.has(name) ? await deferred.get(name)() : screens.get(name);
    if (navigation === id && token === state.token) await render?.();
  } catch (error) {
    if (id === navigation && token === state.token) {
      showToast('Não foi possível abrir esta tela. Confira a conexão e tente novamente.', 'error');
      console.error('Falha ao carregar a tela', name, error.name);
    }
  } finally {
    clearTimeout(delay);
    if(id===navigation){
      indicator.hidden=true;
      status.textContent=token===state.token?label:'';
    }
  }
}

export { route };
