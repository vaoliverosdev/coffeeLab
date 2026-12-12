import { state } from '../shared/state.js';
import { escapeHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

let loadId = 0;
const errorPanel = document.getElementById('summary-error');
errorPanel.querySelector('button').addEventListener('click', fetchAndRenderDashboard);

async function fetchAndRenderDashboard() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'dashboard') return;
  const token = state.token;
  const id = ++loadId;
  const view = document.getElementById('view-dashboard');
  view.setAttribute('aria-busy', 'true');
  view.querySelector('.dashboard-grid').inert = true;
  view.classList.remove('summary-failed');
  errorPanel.hidden = true;
  try {
    const summary = await apiFetch('/api/dashboard');
    if (state.token !== token || id !== loadId) return;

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
    setText('dashboard-fav-coffee', summary.favorite ? summary.favorite : 'Cadastre seu primeiro grão');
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
      setText(
        'dashboard-next-copy',
        'Defina as quantidades de café e água para repetir o preparo.',
      );
      setHref('dashboard-next-link', '#/recipes');
    } else {
      setText('dashboard-next-title', 'Comece pela biblioteca de cafés');
      setText(
        'dashboard-next-copy',
        'Cadastre seu primeiro grão para liberar estoque, receitas e estatísticas mais interessantes.',
      );
      setHref('dashboard-next-link', '#/coffees');
    }

    renderOnboardingSteps({
      coffeesCount: summary.coffees,
      stockCount: summary.stock,
      recipesCount: summary.recipes,
      extractionsCount: Number(summary.has_extractions),
    });
  } catch (err) {
    if (token !== state.token || id !== loadId) return;
    view.classList.add('summary-failed');
    errorPanel.hidden = false;
    errorPanel.querySelector('p').textContent = err.message === 'OFFLINE_NO_CACHE'
      ? 'Conecte-se uma vez para salvar o resumo neste aparelho.'
      : 'Não foi possível atualizar o painel. Confira sua conexão.';
  } finally {
    if (id === loadId) {
      view.setAttribute('aria-busy', 'false');
      view.querySelector('.dashboard-grid').inert = false;
    }
  }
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
  const count = steps.filter(step => step.done).length;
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
