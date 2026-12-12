import { state } from '../shared/state.js';
import { escapeHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

async function fetchAndRenderDashboard() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'dashboard') return;
  const token = state.token;
  try {
    const summary = await apiFetch('/api/dashboard');
    if (state.token !== token) return;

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
        ? 'Seu ritual ja entrou no historico. Avalie a xicara no Diario Sensorial.'
        : 'Comece por uma receita guiada e registre a extracao para acompanhar sua evolucao.',
    );
    setText('dashboard-fav-coffee', summary.favorite ? summary.favorite : 'Cadastre seu primeiro grao');
    setText('dashboard-low-stock', `${summary.low_stock} item${summary.low_stock === 1 ? '' : 's'}`);
    setText('dashboard-recipes-count', String(summary.recipes));

    if (summary.low_stock > 0) {
      setText('dashboard-next-title', 'Revise o estoque antes do proximo preparo');
      setText(
        'dashboard-next-copy',
        `${summary.low_name || 'Um cafe'} esta perto do limite. Ajuste a quantidade ou registre uma compra.`,
      );
      setHref('dashboard-next-link', '#/stock');
    } else if (summary.recipes > 0) {
      setText('dashboard-next-title', 'Prepare sua melhor receita salva');
      setText(
        'dashboard-next-copy',
        'Escolha uma receita, use o modo guiado e deixe o Coffee Lab registrar o resultado.',
      );
      setHref('dashboard-next-link', '#/recipes');
    } else if (summary.coffees > 0) {
      setText('dashboard-next-title', 'Transforme seu grao em receita');
      setText(
        'dashboard-next-copy',
        'Voce ja tem cafe cadastrado. Agora crie uma receita para padronizar o preparo.',
      );
      setHref('dashboard-next-link', '#/recipes');
    } else {
      setText('dashboard-next-title', 'Comece pela biblioteca de cafes');
      setText(
        'dashboard-next-copy',
        'Cadastre seu primeiro grao para liberar estoque, receitas e estatisticas mais interessantes.',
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
    if (token !== state.token) return;
    document.getElementById('dashboard-main-note').textContent = 'Resumo indisponivel. Tente novamente ao reconectar.';
    console.warn('Dashboard indisponivel:', err);
  }
}

function renderOnboardingSteps({ coffeesCount, stockCount, recipesCount, extractionsCount }) {
  const panel = document.getElementById('dashboard-onboarding');
  const list = document.getElementById('dashboard-onboarding-steps');
  if (!panel || !list) return;

  const steps = [
    {
      done: coffeesCount > 0,
      title: 'Cadastre um grao especial',
      copy: 'Nome, torrefacao, origem, processo e notas para montar sua prateleira.',
      href: '#/coffees',
      action: coffeesCount > 0 ? 'Feito' : 'Adicionar',
    },
    {
      done: stockCount > 0,
      title: 'Ajuste o estoque',
      copy: 'Informe gramas disponiveis e limite minimo para receber alertas uteis.',
      href: '#/stock',
      action: stockCount > 0 ? 'Feito' : 'Revisar',
    },
    {
      done: recipesCount > 0,
      title: 'Crie uma receita base',
      copy: 'Transforme um cafe em preparo repetivel com ratio, moagem e etapas.',
      href: '#/recipes',
      action: recipesCount > 0 ? 'Feito' : 'Criar',
    },
    {
      done: extractionsCount > 0,
      title: 'Registre a primeira xicara',
      copy: 'Use o modo guiado para gerar historico, estatisticas e memoria sensorial.',
      href: '#/recipes',
      action: extractionsCount > 0 ? 'Feito' : 'Preparar',
    },
  ];
  const complete = steps.every((step) => step.done);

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
