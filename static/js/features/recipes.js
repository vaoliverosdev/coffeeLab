import { bindActions } from '../shared/actions.js';
import { preferredMethod } from './onboarding.js';
import { coldSettings } from './cold.js';
import { plan } from './studio.js';
import { parseStep, encodeStep } from './brew-steps.js';
import { withSubmission } from '../shared/ui.js';
import { state, collectionLoader } from '../shared/state.js';
import {
  showToast,
  isQueuedResponse,
  escapeHTML,
  safeNumber,
  safeId,
  emptyStateHTML,
  showMutationResult,
  closeModal,
} from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

const recipeGrid = document.getElementById('recipe-grid');

const recipeModal = document.getElementById('recipe-modal');

const recipeStepsBuilder = document.getElementById('recipe-steps-builder');

const loadCollection = collectionLoader('recipes');
async function fetchAndRenderRecipes() {
  if (!state.token || location.hash !== '#/recipes') return;
  const search = document.getElementById('recipe-search')?.value || '';
  const method = document.getElementById('filter-recipe-method')?.value || '';
  let url = `/api/recipes?search=${encodeURIComponent(search)}&method=${method}`;
  if (state.recipeFilterFav) url += '&favorites_only=true';
  return loadCollection(() => apiFetch(url), renderRecipeGrid, err => {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }, recipeGrid);
}

function renderRecipeGrid() {
  if (!recipeGrid) return;
  if (state.recipes.length === 0) {
    const search=document.getElementById('recipe-search');
    const method=document.getElementById('filter-recipe-method');
    if(search.value || method.value || state.recipeFilterFav){
      recipeGrid.innerHTML=emptyStateHTML({
        title:'Nenhuma receita encontrada',
        copy:'Tente outro método ou limpe os filtros para ver suas receitas.'
      });
      const reset=document.createElement('button');
      reset.className='btn btn-secondary';
      reset.type='button';
      reset.textContent='Limpar filtros';
      reset.onclick=()=>{
        search.value=method.value='';
        state.recipeFilterFav=false;
        const fav=document.getElementById('btn-filter-recipe-fav');
        fav.setAttribute('aria-pressed','false');
        fav.classList.remove('active');
        search.focus();
        fetchAndRenderRecipes();
      };
      recipeGrid.firstElementChild.append(reset);
      return;
    }
    recipeGrid.innerHTML = emptyStateHTML({
      title: 'Nenhuma receita calibrada ainda',
      copy: 'Escolha o método e defina a dose e a água. Você seleciona o café ao tocar em Preparar.',
      action: 'btn-add-recipe',
      label: 'Criar receita',
    });
    return;
  }
  recipeGrid.innerHTML = state.recipes
    .map((r) => {
      const id = safeId(r.id);
      const coffeeWeight = safeNumber(r.coffee_weight, 0);
      const waterWeight = safeNumber(r.water_weight, 0);
      const ratio = coffeeWeight > 0 ? (waterWeight / coffeeWeight).toFixed(1) : '-';
      const stepsList =
        r.steps && r.steps.length > 0
          ? `<details><summary>${r.method === 'Cold Brew' ? 'Detalhes da infusão' : 'Ver ' + r.steps.length + ' etapas'}</summary><ol class="recipe-preview-steps">${r.steps.map((s) => `<li>${escapeHTML(r.method === 'Cold Brew' ? s.replace(/(\d+) s\]$/, (match, n) => n % 900 ? match : Number(n) / 3600 + ' h]') : s)}</li>`).join('')}</ol></details>`
          : '';
      return `
                <div class="coffee-card recipe-card">
                    <button class="coffee-card-fav" aria-label="${r.is_favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}" data-recipe="toggleFav" data-item-id="${id}">${r.is_favorite ? '<svg class="inline-icon filled" aria-hidden="true"><use href="#lab-star"></use></svg>' : '<svg class="inline-icon" aria-hidden="true"><use href="#lab-star"></use></svg>'}</button>
                    <div class="coffee-card-content recipe-card-content">
                        <div class="recipe-method-badge">${escapeHTML(r.method)}</div>
                        <h3 class="coffee-card-title">${escapeHTML(r.name)}</h3>
                        <div class="recipe-coffee-bind">Escolha o grão ao preparar</div>
                        <div class="coffee-meta-grid recipe-meta-grid">
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-scale"></use></svg></span> <b>Caf&#233;:</b> ${escapeHTML(coffeeWeight)}g</div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-water"></use></svg></span> <b>&#193;gua:</b> ${escapeHTML(waterWeight)}g <span class="recipe-ratio-tag">1:${escapeHTML(ratio)}</span></div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg></span> <b>Moagem:</b> ${escapeHTML(r.grind_size || 'N/A')}</div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-temp"></use></svg></span> <b>Temp:</b> ${r.water_temp != null ? `${escapeHTML(safeNumber(r.water_temp))}&deg;C` : 'N/A'}</div>
                        </div>
                        ${r.description ? `<p class="recipe-card-description"><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-note"></use></svg></span> ${escapeHTML(r.description)}</p>` : ''}
                        ${stepsList}
                        <div class="coffee-card-actions recipe-card-actions">
                            <button class="btn btn-sm btn-prepare" data-recipe="plan" data-item-id="${id}"><span><svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg></span> Preparar</button>
                            <button class="btn btn-sm btn-secondary" data-recipe="openEdit" data-item-id="${id}">Editar</button>
                            <button class="btn btn-sm btn-secondary" data-recipe="duplicate" data-item-id="${id}">Duplicar</button>
                            <button class="btn btn-sm btn-share" data-story="recipe" data-item-id="${id}">Story</button><button type="button" class="btn btn-secondary" data-link-recipe="${id}">Link e QR</button>
                            <button class="btn-danger-text" data-recipe="deleteRecipe" data-item-id="${id}">Excluir</button>
                        </div>
                    </div>
                </div>
                `;
    })
    .join('');
}

function addStepRow(val = '') {
  if (!recipeStepsBuilder) return;
  const div = document.createElement('div');
  div.className = 'recipe-step-entry';
  const step = parseStep(val);
  div.innerHTML = `
    <div class="step-head">
      <input type="text" class="recipe-step-input-field" aria-label="Instrução" maxlength="500" required
        placeholder="Ex.: Despeje em círculos" value="${escapeHTML(step.text)}">
      <button type="button" class="btn-remove-step" aria-label="Remover etapa">×</button>
    </div>
    <div class="step-plan">
      <label>Água<select class="step-mode"><option value="add">Adicionar</option>
      <option value="target">Até o total</option></select></label>
      <label>Gramas<input class="step-grams" type="number" inputmode="decimal" min="0" max="10000" step="0.1"
        placeholder="Auto" value="${step.grams ?? ''}"></label>
      <label><span class="step-unit">Segundos</span><input class="step-seconds" type="number" inputmode="numeric" min="1" step="1" max="7200"
        placeholder="Livre" value="${step.seconds || ''}"></label>
    </div>`;
  div.querySelector('.step-mode').value = step.mode || 'add';
  div.querySelector('button').onclick = () => div.remove();
  recipeStepsBuilder.appendChild(div);
  div.querySelector('.step-seconds').dataset.unit = '1';

}

const methodInput = document.getElementById('recipe-method-input');
const field = id => document.getElementById(id);
function ratioHint() {
  const dose = Number(field('recipe-coffee-weight').value);
  const water = Number(field('recipe-water-weight').value);
  const guide = field('cold-style').value === 'Concentrado' ? '1:4 a 1:8' : '1:10 a 1:15';
  field('cold-ratio').textContent = (dose && water ? 'Proporção 1:' + (water / dose).toFixed(1).replace('.',',') + ' · ' : '') + 'Sugestão ' + guide;
}
function configureMethod(recipe) {
  const cold = methodInput.value === 'Cold Brew';
  const group = field('cold-fields');
  group.disabled = group.hidden = !cold;
  field('regular-steps').hidden = cold;
  field('regular-steps').querySelectorAll('input, select').forEach(control => control.disabled = cold);
  field('recipe-temp-input').previousElementSibling.textContent = cold ? 'Infusão (°C)' : 'Temperatura (°C)';
  if (cold) {
    const config = coldSettings(recipe || {});
    field('cold-hours').value = config.minutes / 60;
    field('cold-filter').value = config.filtration;
    field('cold-style').value = config.style;
    field('cold-dilution').value = config.dilution;
    ratioHint();
  }
}
methodInput.addEventListener('change', () => {
  const cold = methodInput.value === 'Cold Brew';
  field('recipe-temp-input').value = cold ? 4 : '';
  if (cold && !field('recipe-grind-input').value) field('recipe-grind-input').value = 'Grossa';
  configureMethod();
});
for (const id of ['cold-style','recipe-coffee-weight','recipe-water-weight']) field(id).addEventListener('input', ratioHint);

document.getElementById('cold-template').onclick = () => {
  document.getElementById('btn-add-recipe').click();
  methodInput.value = 'Cold Brew';
  for (const [suffix, value] of Object.entries({
    'name-input': 'Cold Brew da casa', 'coffee-weight': 50, 'water-weight': 500,
    'grind-input': 'Grossa', 'temp-input': 4,
  })) document.getElementById('recipe-' + suffix).value = value;
  configureMethod();
};

const actions = {
  plan,
  toggleFav: async id => {
    const status = state.recipes.find(row => row.id === id)?.is_favorite;
    try {
      const result = await apiFetch(`/api/recipes/${id}`, {
        method: 'PUT',
        body: { is_favorite: !status },
      });
      if (isQueuedResponse(result)) {
        showMutationResult(result);
        return;
      }
      if (status) showToast('Receita removida dos favoritos.');
      else showToast('Essa vale repetir. Receita salva nos favoritos!', 'moka-saved');
      fetchAndRenderRecipes();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },
  deleteRecipe: async (id) => {
    if (!confirm('Deseja excluir permanentemente esta receita?')) return;
    try {
      const result = await apiFetch(`/api/recipes/${id}`, { method: 'DELETE' });
      if (!showMutationResult(result, 'Receita removida.')) return;
      fetchAndRenderRecipes();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },
  duplicate: async (id) => {
    try {
      const result = await apiFetch(`/api/recipes/${id}/duplicate`, { method: 'POST' });
      if (!showMutationResult(result, 'Receita clonada!')) return;
      fetchAndRenderRecipes();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },
  openEdit: async (id) => {
    const r = state.recipes.find((item) => item.id === id);
    if (!r) return;
    document.getElementById('modal-recipe-title').innerText = 'Editar Perfil de Receita';
    document.getElementById('form-recipe-id').value = r.id;
    document.getElementById('recipe-name-input').value = r.name;
    document.getElementById('recipe-method-input').value = r.method;
    document.getElementById('recipe-grind-input').value = r.grind_size || '';
    document.getElementById('recipe-coffee-weight').value = r.coffee_weight;
    document.getElementById('recipe-water-weight').value = r.water_weight;
    document.getElementById('recipe-temp-input').value = r.water_temp ?? '';
    document.getElementById('recipe-desc-input').value = r.description || '';
    if (recipeStepsBuilder) recipeStepsBuilder.innerHTML = '';
    if (r.steps && Array.isArray(r.steps)) {
      r.steps.forEach((s) => addStepRow(s));
    }
    configureMethod(r);
    recipeModal.classList.remove('hidden');
  },
};

document.getElementById('btn-add-recipe')?.addEventListener('click', async () => {

  document.getElementById('recipe-form').reset();
  const preferred = preferredMethod();
  if (preferred) {
    methodInput.value = preferred;
    methodInput.dispatchEvent(new Event('change'));
  }
  document.getElementById('form-recipe-id').value = '';
  document.getElementById('modal-recipe-title').innerText = 'Criar Nova Receita';
  if (recipeStepsBuilder) recipeStepsBuilder.innerHTML = '';
  addStepRow('Pré-infusão inicial com 50g de água por 30 segundos.');
  configureMethod();
  recipeModal.classList.remove('hidden');
});

document.getElementById('btn-add-step-row')?.addEventListener('click', () => addStepRow());

document
  .getElementById('modal-recipe-close')
  ?.addEventListener('click', () => recipeModal.classList.add('hidden'));

document
  .getElementById('modal-recipe-cancel')
  ?.addEventListener('click', () => recipeModal.classList.add('hidden'));

document.getElementById('recipe-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const id = document.getElementById('form-recipe-id').value;
  const rows = [...recipeStepsBuilder.querySelectorAll('.recipe-step-entry')];
  const stepsArray = methodInput.value === 'Cold Brew' ? [
    encodeStep({text:'Infusão na geladeira', seconds:Math.round(Number(field('cold-hours').value)*3600)}),
    'Estilo: ' + field('cold-style').value,
    'Filtro: ' + field('cold-filter').value,
    'Diluição: ' + field('cold-dilution').value + ' ml',
  ] : rows.map(row => {
    const grams = row.querySelector('.step-grams').value;
    const duration = row.querySelector('.step-seconds');
    const text = row.querySelector('.recipe-step-input-field').value.trim();
    return text && encodeStep({text, grams: grams === '' ? null : Number(grams),
      mode: row.querySelector('.step-mode').value, seconds: Number(duration.value) * Number(duration.dataset.unit)});
  });
  if (methodInput.value === 'Cold Brew' &&
      stepsArray.reduce((sum, step) => sum + (parseStep(step).seconds || 0), 0) > 172800) {
    showToast('A soma das etapas do Cold Brew deve ser de até 48 horas.', 'error');
    return;
  }
  if (stepsArray.length > 20 || stepsArray.some(s => !s || s.length > 500)) {
    showToast('Use até 20 etapas com instruções de até 500 caracteres, incluindo água e tempo.', 'error');
    return;
  }
  const body = {
    name: document.getElementById('recipe-name-input').value,
    method: document.getElementById('recipe-method-input').value,
    coffee_id: null,
    grind_size: document.getElementById('recipe-grind-input').value || null,
    coffee_weight: parseFloat(document.getElementById('recipe-coffee-weight').value),
    water_weight: parseFloat(document.getElementById('recipe-water-weight').value),
    water_temp: document.getElementById('recipe-temp-input').value
      ? parseInt(document.getElementById('recipe-temp-input').value)
      : null,
    description: document.getElementById('recipe-desc-input').value || null,
    steps: stepsArray,
  };

  try {
    if (id) {
      const result = await apiFetch(`/api/recipes/${id}`, { method: 'PUT', body });
      if (!showMutationResult(result, 'Receita atualizada!')) {
        closeModal(recipeModal);
        return;
      }
    } else {
      const result = await apiFetch('/api/recipes', { method: 'POST', body });
      if (!showMutationResult(result, 'Receita salva!')) {
        closeModal(recipeModal);
        return;
      }
    }
    closeModal(recipeModal);
    fetchAndRenderRecipes();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}));

['recipe-search', 'filter-recipe-method'].forEach((id) =>
  document.getElementById(id)?.addEventListener('input', fetchAndRenderRecipes),
);

document.getElementById('btn-filter-recipe-fav')?.addEventListener('click', function () {
  state.recipeFilterFav = !state.recipeFilterFav;
  this.classList.toggle('active', state.recipeFilterFav);
  this.setAttribute('aria-pressed', String(state.recipeFilterFav));
  fetchAndRenderRecipes();
});

bindActions(recipeGrid, 'data-recipe', actions);
export { fetchAndRenderRecipes };
