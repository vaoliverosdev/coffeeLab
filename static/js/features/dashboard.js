import { getOfflineCache, saveOfflineCache } from '../offline/cache.js';
import { brewDay } from '../shared/ui.js';
import { loadCold } from './cold.js';
import { repeatExtraction } from './guided.js';
import { state } from '../shared/state.js';
import { escapeHTML, showToast } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

let loadId = 0;
const el = (id) => document.getElementById(id);
const repeat = el('home-repeat-btn');
window.addEventListener('coffee:brewed', () => fetchAndRenderDashboard());
window.addEventListener('coffee:logout', () => {
  ++loadId;
  el('summary-sync').hidden = true;
  el('home-repeat').hidden = el('home-activity').hidden = true;
  for (const id of [
    'home-last',
    'home-week',
    'home-count',
    'home-balance',
    'home-forecast',
    'dashboard-subtitle',
  ])
    el(id).replaceChildren();
  el('home-activity').querySelector('div').replaceChildren();
  repeat.onclick = null;
});
function showRitual({ recent = [], pick, week = [], grams }, token) {
  const last = recent[0];
  const describe = (r) =>
    [
      r.coffee,
      r.recipe || 'Manual',
      r.total_time >= 3600
        ? Math.floor(r.total_time / 3600) + ' h ' + Math.floor(r.total_time % 3600 / 60) + ' min'
        : Math.floor(r.total_time / 60) + ':' + String(r.total_time % 60).padStart(2, '0'),
      r.rating && r.rating + '/5',
    ]
      .filter(Boolean)
      .join(' · ');
  el('home-repeat').hidden = !last;
  repeat.hidden = !(last?.coffee && last?.recipe);
  if (last) el('home-last').textContent = describe(last);
  repeat.onclick = async () => {
    repeat.disabled = true;
    try {
      const preview = await apiFetch('/api/extractions/' + last.id + '/repeat', { cache: 'no-store' });
      if (token === state.token && el('view-dashboard').classList.contains('active'))
        repeatExtraction(last.id, preview);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      repeat.disabled = false;
    }
  };
  el('dashboard-subtitle').textContent = pick
    ? pick.name + ' · ' + pick.grams + ' g disponíveis'
    : 'Escolha uma receita para começar.';
  el('home-balance').textContent =
    grams == null ? 'Ver estoque' : grams.toLocaleString('pt-BR') + ' g no total';
  el('home-forecast').textContent = pick
    ? pick.name +
      ' · ' +
      (pick.days == null ? 'Ainda sem histórico para estimar a duração' : pick.days + ' dias estimados')
    : 'Reponha seus grãos para preparar.';
  const total = week.reduce((sum, d) => sum + d.count, 0);
  el('home-count').textContent = total + ' preparo' + (total === 1 ? '' : 's');
  const peak = Math.max(1, ...week.map((d) => d.count));
  el('home-week').replaceChildren(
    ...week.map((d) => {
      const day = document.createElement('span');
      const bar = document.createElement('progress');
      bar.max = peak;
      bar.value = d.count;
      day.append(
        String(d.count),
        bar,
        new Date(d.day + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }),
      );
      return day;
    }),
  );
  el('home-activity').hidden = !last;
  el('home-activity')
    .querySelector('div')
    .replaceChildren(
      ...recent.map((r) => {
        const a = document.createElement('a');
        a.href = '#/extractions';
        a.textContent = brewDay(r.extraction_date).split('-').reverse().join('/') + ' · ' + describe(r);
        return a;
      }),
    );
}

const errorPanel = document.getElementById('summary-error');
errorPanel.querySelector('button').addEventListener('click', fetchAndRenderDashboard);

async function fetchAndRenderDashboard() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'dashboard') return;
  const token = state.token;
  loadCold();
  const id = ++loadId;
  const view = document.getElementById('view-dashboard');
  view.setAttribute('aria-busy', 'true');
  view.querySelector('.dashboard-grid').inert = true;
  view.classList.remove('summary-failed');
  errorPanel.hidden = true;
  const sync = el('summary-sync');
  const valid = () => token === state.token && id === loadId;
  const message = text => {
    sync.textContent = text;
    sync.hidden = !text;
  };
  let saved = '';
  let done = false;
  message('Atualizando seu resumo…');
  const preview = getOfflineCache('/api/dashboard', true).then(row => {
    if (!row?.data || !valid() || done) return;
    renderSummary(row.data, token);
    saved = 'Resumo salvo em ' + new Date(row.updatedAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
    message(saved + (navigator.onLine ? ' · Atualizando…' : ' · Sem conexão'));
    view.querySelector('.dashboard-grid').inert = false;
    view.setAttribute('aria-busy','false');
  }).catch(() => {});
  try {
    const summary = await apiFetch('/api/dashboard', {cache:'no-store'});
    if (!valid()) return;
    done = true;
    renderSummary(summary, token);
    message('');
    await saveOfflineCache('/api/dashboard',summary);
  } catch (err) {
    await preview;
    if (!valid()) return;
    if (saved) {
      message(saved + (navigator.onLine ? ' · Atualização indisponível' : ' · Sem conexão'));
      return;
    }
    message('');
    view.classList.add('summary-failed');
    errorPanel.hidden = false;
    errorPanel.querySelector('p').textContent =
      err.message === 'OFFLINE_NO_CACHE'
        ? 'Conecte-se uma vez para salvar o resumo neste aparelho.'
        : 'Não foi possível atualizar o painel. Confira sua conexão.';
  } finally {
    if (id === loadId) {
      view.setAttribute('aria-busy', 'false');
      view.querySelector('.dashboard-grid').inert = false;
    }
  }
}

function renderSummary(summary, token) {
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  const setHref = (id, href) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute('href', href);
  };

  setText('dashboard-main-metric', String(summary.today));
  setText(
    'dashboard-main-note',
    summary.today > 0
      ? 'Avalie sua última xícara no Diário Sensorial.'
      : 'Escolha uma receita para começar o preparo guiado.',
  );
  setText('dashboard-fav-coffee', summary.favorite || (summary.coffees ? 'Nenhum favorito. Toque para escolher.' : 'Cadastre seu primeiro grão'));
  setText('dashboard-low-stock', summary.low_stock === 1 ? '1 item' : summary.low_stock + ' itens');
  setText('dashboard-recipes-count', String(summary.recipes));

  if (summary.low_stock > 0) {
    setText('dashboard-next-title', 'Revise o estoque antes do próximo preparo');
    setText(
      'dashboard-next-copy',
      `${summary.low_name || 'Um café'} está no limite ou abaixo dele. Ajuste a quantidade ou registre uma compra.`,
    );
    setHref('dashboard-next-link', '#/stock');
  } else if (summary.recipes > 0) {
    setText('dashboard-next-title', 'Escolha uma receita salva');
    setText(
      'dashboard-next-copy',
      'Escolha uma receita, use o modo guiado e deixe o Coffee Lab registrar o resultado.',
    );
    setHref('dashboard-next-link', '#/recipes');
  } else if (summary.coffees > 0) {
    setText('dashboard-next-title', 'Transforme seu grão em receita');
    setText('dashboard-next-copy', 'Defina as quantidades de café e água para repetir o preparo.');
    setHref('dashboard-next-link', '#/recipes');
  } else {
    setText('dashboard-next-title', 'Comece pela biblioteca de cafés');
    setText(
      'dashboard-next-copy',
      'Cadastre seu primeiro grão para liberar estoque, receitas e estatísticas mais interessantes.',
    );
    setHref('dashboard-next-link', '#/coffees');
  }

  showRitual(summary, token);
  const last = summary.recent?.[0];
  if (last?.rating && summary.today) setText('dashboard-main-note', 'Última avaliação · ' + last.rating + '/5');
  if (last && summary.pick) {
    setText(
      'dashboard-next-title',
      last.rating >= 4
        ? 'Repita o que deu certo'
        : last.rating
          ? 'Ajuste uma variável por vez'
          : 'O que achou da última xícara?',
    );
    setText(
      'dashboard-next-copy',
      last.rating >= 4
        ? 'Use a mesma dose e moagem de ' + (last.recipe || 'seu último preparo') + ' como referência.'
        : last.rating
          ? 'Mantenha a dose. Se ficou amargo, teste uma moagem mais grossa. Se ficou ácido, tente uma mais fina.'
          : 'Registre as notas de ' +
            (last.coffee || 'seu café') +
            ' para comparar com o próximo preparo.',
    );
    setHref('dashboard-next-link', last.rating ? '#/recipes' : '#/sensory');
  }
  renderOnboardingSteps({
    coffeesCount: summary.coffees,
    stockCount: summary.stock,
    recipesCount: summary.recipes,
    extractionsCount: Number(summary.has_extractions),
  });
}

function renderOnboardingSteps({ coffeesCount, stockCount, recipesCount, extractionsCount }) {
  const panel = document.getElementById('dashboard-onboarding');
  const list = document.getElementById('dashboard-onboarding-steps');
  if (!panel || !list) return;

  const steps = [
    {
      done: coffeesCount > 0,
      title: 'Cadastre um grão especial',
      copy: 'Nome, torrefação, origem, processo e notas para montar sua prateleira.',
      href: '#/coffees',
      action: coffeesCount > 0 ? 'Feito' : 'Adicionar',
    },
    {
      done: stockCount > 0,
      title: 'Ajuste o estoque',
      copy: 'Informe gramas disponíveis e limite mínimo para receber alertas úteis.',
      href: '#/stock',
      action: stockCount > 0 ? 'Feito' : 'Revisar',
    },
    {
      done: recipesCount > 0,
      title: 'Crie uma receita base',
      copy: 'Defina a proporção de água e café, a moagem e as etapas.',
      href: '#/recipes',
      action: recipesCount > 0 ? 'Feito' : 'Criar',
    },
    {
      done: extractionsCount > 0,
      title: 'Registre a primeira xícara',
      copy: 'Use o modo guiado para gerar histórico, estatísticas e memória sensorial.',
      href: '#/recipes',
      action: extractionsCount > 0 ? 'Feito' : 'Preparar',
    },
  ];
  const count = steps.filter((step) => step.done).length;
  const complete = count === steps.length;
  document.getElementById('setup-count').textContent = count + ' de 4 passos concluídos';
  document.getElementById('setup-progress').value = count;

  panel.classList.toggle('hidden', complete);
  list.innerHTML = steps
    .map(
      (step, index) => `
                <a class="onboarding-step ${step.done ? 'done' : ''}" href="${escapeHTML(step.href)}">
                    <span class="onboarding-step-icon">${step.done ? '&#10003;' : index + 1}</span>
                    <span>
                        <strong>${escapeHTML(step.title)}</strong>
                        <span>${escapeHTML(step.copy)}</span>
                    </span>
                    <span class="onboarding-step-action">${escapeHTML(step.action)}</span>
                </a>
            `,
    )
    .join('');
}

export { fetchAndRenderDashboard };
