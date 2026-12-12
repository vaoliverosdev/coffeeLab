import { apiFetch } from '../shared/api.js';
import { state } from '../shared/state.js';
import { escapeHTML as esc } from '../shared/ui.js';

const search = document.getElementById('discovery-search');
const tabs = document.getElementById('discovery-tabs');
const results = document.getElementById('discover-results');
let revision = 0,
  timer,
  current = 0,
  data;
const labels = ['Para você', 'Cafés', 'Receitas', 'Torrefações', 'Baristas'];
export function previewCard(c) {
  const details =
    c.kind === 'coffee'
      ? [c.roastery, c.origin, c.roast, c.notes, c.rating && c.rating + ' / 5']
      : [
          c.method,
          c.coffee + ' g',
          c.water + ' g de água',
          c.temperature && c.temperature + ' °C',
          c.grind,
        ];
  return `<div class="social-brew"><small>${c.kind === 'coffee' ? 'CAFÉ' : 'RECEITA'}</small><strong>${esc(c.name)}</strong><span>${esc(details.filter(Boolean).join(' · '))}</span></div>`;
}
function tile(r) {
  const score = r.votes
    ? `★ ${r.average.toLocaleString('pt-BR')} · ${r.votes} ${r.votes === 1 ? 'avaliação' : 'avaliações'}`
    : `${r.likes} ${r.likes === 1 ? 'curtida' : 'curtidas'}`;
  return `<a class="discovery-item" href="#/community?post=${r.id}"><small>${score}</small>${previewCard(r.card)}${r.matches?.length ? '<p>Seu perfil · ' + esc(r.matches.join(', ')) + '</p>' : ''}<span>@${esc(r.handle)} · Ver publicação →</span></a>`;
}
function render() {
  tabs.innerHTML = labels
    .map((label, i) => `<button aria-pressed="${i === current}">${label}</button>`)
    .join('');
  if (!data) return;
  const { people, recipes, coffees } = data;
  const matches = coffees
    .filter((r) => r.matches.length)
    .sort((a, b) => b.matches.length - a.matches.length);
  const roasters = new Map();
  for (const item of coffees) {
    const name = item.card.roastery.trim();
    const key = name.toLocaleLowerCase();
    if (!roasters.has(key)) roasters.set(key, { name, items: [] });
    roasters.get(key).items.push(item);
  }
  const section = (title, html) =>
    html ? `<h2>${title}</h2><div class="discovery-grid">${html}</div>` : '';
  const peopleHTML = people
    .slice(0, current ? 40 : 6)
    .map(
      (h) =>
        `<a class="discovery-item" href="/?barista=${encodeURIComponent(h)}" target="_blank" rel="noopener noreferrer">@${esc(h)} ↗</a>`,
    )
    .join('');
  let html = '';
  if (!current) {
    html =
      section('Combinam com seu paladar', matches.slice(0, 4).map(tile).join('')) +
      section('Mais bem avaliados', coffees.slice(0, 4).map(tile).join('')) +
      section('Receitas populares', recipes.slice(0, 4).map(tile).join('')) +
      section('Baristas', peopleHTML);
    if (!matches.length && !search.value)
      html =
        '<p>Registre suas <a href="#/sensory">degustações</a> para encontrar cafés com notas recorrentes ou sua torra preferida.</p>' +
        html;
  } else if (current === 1) html = section('Mais bem avaliados', coffees.map(tile).join(''));
  else if (current === 2) html = section('Receitas populares', recipes.map(tile).join(''));
  else if (current === 3)
    html = Array.from(roasters.values(), (r) => section(esc(r.name), r.items.map(tile).join(''))).join('');
  else html = section('Perfis públicos', peopleHTML);
  results.innerHTML =
    (html || '<p>Nenhum resultado. Tente outro termo.</p>') +
    '<a href="#/community">Publicar na comunidade →</a>';
}
async function load() {
  const id = ++revision,
    token = state.token;
  data = null;
  render();
  results.textContent = 'Buscando na comunidade…';
  try {
    const result = await apiFetch('/api/community/discover?q=' + encodeURIComponent(search.value.trim()), {
      cache: 'no-store',
    });
    if (id !== revision || token !== state.token) return;
    data = result;
    render();
  } catch {
    if (id === revision)
      results.textContent = 'Não foi possível carregar. Confira a conexão e tente novamente.';
  }
}
tabs.onclick = (e) => {
  if (e.target.tagName === 'BUTTON') {
    current = [...tabs.children].indexOf(e.target);
    render();
  }
};
search.oninput = () => {
  clearTimeout(timer);
  revision++;
  timer = setTimeout(load, 280);
};
window.addEventListener('coffee:logout', () => {
  clearTimeout(timer);
  revision++;
  data = null;
  results.replaceChildren();
  search.value = '';
});
export function discover() {
  const query = new URLSearchParams(location.hash.split('?')[1]).get('q');
  search.value = query || '';
  current = query ? 4 : 0;
  load();
}
