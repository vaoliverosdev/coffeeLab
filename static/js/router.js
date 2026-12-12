import { fetchAndRenderDashboard } from './features/dashboard.js';
import { fetchAndRenderCoffees } from './features/coffees.js';
import { fetchAndRenderStock } from './features/stock.js';
import { fetchAndRenderRecipes } from './features/recipes.js';
import { fetchAndRenderExtractions } from './features/extractions.js';
import { fetchAndRenderSensoryLogs, fetchAndRenderSensoryExplorer } from './features/sensory.js';
import { fetchAndRenderBeverages } from './features/beverages.js';
import { refreshAiUsage, loadAiSessions } from './features/barista.js';
import { loadStats } from './features/theme.js';

const views = document.querySelectorAll('.view');

const navLinks = document.querySelectorAll('.nav-link, .quick-nav a');
const paths = {
  dashboard: 'M3 10 12 3l9 7v10H15v-6H9v6H3Z',
  coffees: 'M5 19C-3 10 12 -2 19 5S12 27 5 19ZM5 19C15 18 8 6 19 5',
  recipes: 'M3 9h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 10h2a3 3 0 0 1 0 6h-2M7 5V3m5 2V3',
  stock: 'M6 2H18Q19 2 19 3V6C22 13 20 18 21 22H3C4 17 2 14 5 6V3Q5 2 6 2Z',
  extractions: 'M4 6v5h5M4 11a8.5 8.5 0 1 1 1 6M12 8v5l3 2',
  sensory: 'M4 4h12a3 3 0 0 1 3 3v13H4ZM8 4v16m3-11h5m-5 4h3',
  explorer: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM16 8l-2 6-6 2 2-6Z',
  beverages: 'M5 8h14l-2 13H7ZM12 8l2-5h4M6 13h12',
  ai: 'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4ZM19 2v6m-3-3h6',
  stats: 'M4 20v-8m8 8V4m8 16V9',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('lab-icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  if (name === 'stock') {
    svg.classList.add('coffee-bag');
    const layer = (d, color, width = 1.2) => {
      const detail = document.createElementNS(ns, 'path');
      detail.setAttribute('d', d);
      detail.setAttribute('fill', color);
      detail.setAttribute('stroke-width', width);
      svg.append(detail);
      return detail;
    };
    layer('M5 6C4 11 3 10 3 22H8C7 17 10 12 5 6Z', '#874b32');
    layer('M5 6H19M11 4H19M3 22L6 20L8 22M12 19.5H17', 'none');
    layer('M18.7 13a4.4 4.4 0 1 1-8.8 0 4.4 4.4 0 1 1 8.8 0', '#ffe3b7');
    layer('M12 15C10 12 15 8 16.5 11S14 17 12 15Z', '#60301d', 0);
    layer('M12 15C15 14 13.5 12 16.5 11', 'none', 0.85).setAttribute('stroke', '#ffe3b7');
  }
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
  const hash = location.hash.replace('#', '') || '/dashboard';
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
