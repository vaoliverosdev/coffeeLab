import { bindActions } from '../shared/actions.js';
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
    recipeGrid.innerHTML = emptyStateHTML({
      title: 'Nenhuma receita calibrada ainda',
      copy: 'Crie uma receita base para repetir seus melhores preparos e usar o modo guiado com cronômetro.',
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
          ? `<details><summary>Ver ${r.steps.length} etapas</summary><ol class="recipe-preview-steps">${r.steps.map((s) => `<li>${escapeHTML(r.method === 'Cold Brew' ? s.replace(/(\d+) s\]$/, (match, n) => n % 900 ? match : Number(n) / 3600 + ' h]') : s)}</li>`).join('')}</ol></details>`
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
  adaptTime(div);

}

const methodInput = document.getElementById('recipe-method-input');
function adaptTime(row) {
  const input = row.querySelector('.step-seconds');
  const seconds = Number(input.value) * Number(input.dataset.unit || 1);
  const cold = methodInput.value === 'Cold Brew';
  document.getElementById('cold-tip').hidden = !cold;
  const hours = cold && seconds % 900 === 0;
  input.dataset.unit = hours ? '3600' : '1';
  input.min = input.step = hours ? '0.25' : '1';
  input.max = hours ? '48' : cold ? '172800' : '7200';
  input.inputMode = hours ? 'decimal' : 'numeric';
  input.value = seconds ? String(seconds / Number(input.dataset.unit)) : '';
  row.querySelector('.step-unit').textContent = hours ? 'Horas' : 'Segundos';
}
methodInput.addEventListener('change', () => {
  recipeStepsBuilder.querySelectorAll('.recipe-step-entry').forEach(adaptTime);
});
// Keep a full-immersion target tied to the recipe volume until edited separately.
const volume = document.getElementById('recipe-water-weight');
volume.addEventListener('focus', () => { volume.dataset.previous = volume.value; });
volume.addEventListener('change', () => {
  const first = recipeStepsBuilder.querySelector('.recipe-step-entry');
  if (methodInput.value !== 'Cold Brew' || !first || !volume.validity.valid) return;
  const grams = first.querySelector('.step-grams');
  if (first.querySelector('.step-mode').value === 'target' &&
      Number(grams.value) === Number(volume.dataset.previous)) grams.value = volume.value;
  volume.dataset.previous = volume.value;
});
document.getElementById('cold-template').onclick = () => {
  document.getElementById('btn-add-recipe').click();
  methodInput.value = 'Cold Brew';
  for (const [suffix, value] of Object.entries({
    'name-input': 'Cold Brew da casa', 'coffee-weight': 50, 'water-weight': 500,
    'grind-input': 'Grossa', 'temp-input': 4,
  })) document.getElementById('recipe-' + suffix).value = value;
  recipeStepsBuilder.replaceChildren();
  addStepRow(encodeStep({text:'Misture toda a água e o café. Tampe e deixe em infusão na geladeira.',mode:'target',grams:500,seconds:43200}));
  addStepRow('Filtre o café e sirva com gelo.');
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
    recipeModal.classList.remove('hidden');
  },
};

document.getElementById('btn-add-recipe')?.addEventListener('click', async () => {

  document.getElementById('recipe-form').reset();
  document.getElementById('form-recipe-id').value = '';
  document.getElementById('modal-recipe-title').innerText = 'Criar Nova Receita';
  if (recipeStepsBuilder) recipeStepsBuilder.innerHTML = '';
  addStepRow('Pré-infusão inicial com 50g de água por 30 segundos.');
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
  const stepsArray = rows.map(row => {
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
