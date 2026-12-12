import { fetchAndRenderDashboard } from './features/dashboard.js';
import { fetchAndRenderCoffees } from './features/coffees.js';
import { fetchAndRenderStock } from './features/stock.js';
import { fetchAndRenderRecipes } from './features/recipes.js';
import { fetchAndRenderExtractions } from './features/extractions.js';
import { fetchAndRenderSensoryLogs, fetchAndRenderSensoryExplorer } from './features/sensory.js';
import { fetchAndRenderBeverages } from './features/beverages.js';
import { refreshAiUsage, loadAiSessions } from './features/barista.js';
import { discover } from './features/discover.js';
import { refreshNotifications } from './features/notifications.js';
import { openCommunity } from './features/community.js';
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
let previousView;


function route() {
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

  if (name === 'dashboard') fetchAndRenderDashboard();
  if (name === 'coffees') fetchAndRenderCoffees();
  if (name === 'stock') fetchAndRenderStock();
  if (name === 'extractions') fetchAndRenderExtractions();
  if (name === 'recipes') fetchAndRenderRecipes();
  if (name === 'sensory') fetchAndRenderSensoryLogs();
  if (name === 'explorer') fetchAndRenderSensoryExplorer();
  if (name === 'beverages') fetchAndRenderBeverages();
  if (name === 'ai') {
    refreshAiUsage();
    loadAiSessions(true);
  }
  if (name === 'discover') discover();
  if (name === 'inbox') refreshNotifications();
  if (name === 'community') openCommunity();
  if (name === 'profile') window.dispatchEvent(new Event('coffee:studio'));
  if (name === 'stats') loadStats();

  setTimeout(() => {
    const motorCoffee = document.getElementById('motor-coffee');
    const motorRatio = document.getElementById('motor-ratio');
    const motorWater = document.getElementById('motor-water');
    const motorFeedback = document.getElementById('motor-feedback');

    if (motorCoffee && motorRatio && motorWater) {
      const newCoffee = motorCoffee.cloneNode(true);
      const newRatio = motorRatio.cloneNode(true);
      const newWater = motorWater.cloneNode(true);

      motorCoffee.parentNode.replaceChild(newCoffee, motorCoffee);
      motorRatio.parentNode.replaceChild(newRatio, motorRatio);
      motorWater.parentNode.replaceChild(newWater, motorWater);

      function calculate(trigger) {
        let c = parseFloat(newCoffee.value) || 0;
        let r = parseFloat(newRatio.value) || 0;
        let w = parseFloat(newWater.value) || 0;

        if (trigger === 'coffee' || trigger === 'ratio') {
          if (c > 0 && r > 0) {
            w = c * r;
            newWater.value = Math.round(w);
          }
        } else if (trigger === 'water') {
          if (w > 0 && r > 0) {
            c = w / r;
            newCoffee.value = c.toFixed(1);
          } else if (w > 0 && c > 0) {
            r = w / c;
            newRatio.value = r.toFixed(1);
          }
        }

        if (motorFeedback) {
          if (w > 500) {
            motorFeedback.innerText = `Atenção: volume alto (1:${r.toFixed(1)}). Recomendamos engrossar a granulometria para evitar super-extração.`;
          } else if (w < 150 && w > 0) {
            motorFeedback.innerText = `Dica: volume baixo (1:${r.toFixed(1)}). Sugere-se moagem levemente mais fina para reter o fluxo.`;
          } else if (w > 0) {
            motorFeedback.innerText = `OK: proporção equilibrada 1:${r.toFixed(1)} calculada com sucesso.`;
          }
        }
      }

      newCoffee.addEventListener('input', () => calculate('coffee'));
      newRatio.addEventListener('input', () => calculate('ratio'));
      newWater.addEventListener('input', () => calculate('water'));
    }
  }, 50);
}

export { route };
