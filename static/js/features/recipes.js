import { withSubmission } from '../shared/ui.js';
import { state } from '../shared/state.js';
import {
  showToast,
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

async function populateRecipeCoffeeDropdown() {
  const select = document.getElementById('recipe-coffee-select');
  if (!select) return;

  select.required = false;

  try {
    const response = await apiFetch('/api/coffees?search=&process=&roast_level=&sort_by=name');

    let coffeesList = Array.isArray(response) ? response : response?.coffees || response?.data || [];

    select.innerHTML = '<option value="" disabled selected>Selecione um café...</option>';

    if (coffeesList.length === 0) {
      select.innerHTML = '<option value="" disabled selected>Nenhum café no estoque</option>';
      return;
    }

    coffeesList.forEach((coffee) => {
      const option = document.createElement('option');
      option.value = coffee.id;
      option.textContent = `${coffee.name}${coffee.roaster ? ` (${coffee.roaster})` : ''}`;
      select.appendChild(option);
    });
  } catch (err) {
    console.error('Erro ao carregar cafés para a receita:', err);
  }
}

async function fetchAndRenderRecipes() {
  if (!state.token || location.hash !== '#/recipes') return;
  const search = document.getElementById('recipe-search')?.value || '';
  const method = document.getElementById('filter-recipe-method')?.value || '';
  try {
    let url = `/api/recipes?search=${encodeURIComponent(search)}&method=${method}`;
    if (state.recipeFilterFav) url += '&favorites_only=true';
    state.recipes = await apiFetch(url);
    renderRecipeGrid();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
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
          ? `<ol class="recipe-preview-steps">${r.steps.map((s) => `<li>${escapeHTML(s)}</li>`).join('')}</ol>`
          : '';
      const coffeeBind = r.coffee
        ? `<span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-coffees"></use></svg></span> <b>Gr&#227;o:</b> ${escapeHTML(r.coffee.name)}`
        : `<span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-ai"></use></svg></span> <b>Gr&#227;o:</b> Qualquer gr&#227;o livre`;
      return `
                <div class="coffee-card recipe-card">
                    <button class="coffee-card-fav" aria-label="${r.is_favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}" onclick="window.recipeActions.toggleFav(${id}, ${r.is_favorite})">${r.is_favorite ? '<svg class="inline-icon filled" aria-hidden="true"><use href="#lab-star"></use></svg>' : '<svg class="inline-icon" aria-hidden="true"><use href="#lab-star"></use></svg>'}</button>
                    <div class="coffee-card-content recipe-card-content">
                        <div class="recipe-method-badge">${escapeHTML(r.method)}</div>
                        <h3 class="coffee-card-title">${escapeHTML(r.name)}</h3>
                        <div class="recipe-coffee-bind">${coffeeBind}</div>
                        <div class="coffee-meta-grid recipe-meta-grid">
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-scale"></use></svg></span> <b>Caf&#233;:</b> ${escapeHTML(coffeeWeight)}g</div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-water"></use></svg></span> <b>&#193;gua:</b> ${escapeHTML(waterWeight)}g <span class="recipe-ratio-tag">1:${escapeHTML(ratio)}</span></div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg></span> <b>Moagem:</b> ${escapeHTML(r.grind_size || 'N/A')}</div>
                            <div><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-temp"></use></svg></span> <b>Temp:</b> ${r.water_temp ? `${escapeHTML(safeNumber(r.water_temp))}&deg;C` : 'N/A'}</div>
                        </div>
                        ${r.description ? `<p class="recipe-card-description"><span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-note"></use></svg></span> ${escapeHTML(r.description)}</p>` : ''}
                        ${stepsList}
                        <div class="coffee-card-actions recipe-card-actions">
                            <button class="btn btn-sm btn-prepare" onclick="window.recipeActions.startExtraction(${id})"><span><svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg></span> Preparar</button>
                            <button class="btn btn-sm btn-secondary" onclick="window.recipeActions.openEdit(${id})">Editar</button>
                            <button class="btn btn-sm btn-secondary" onclick="window.recipeActions.duplicate(${id})">Duplicar</button>
                            <button class="btn btn-sm btn-share" onclick="window.shareCoffeeLabItem('recipe', ${id})">Compartilhar</button>
                            <button class="btn-danger-text" onclick="window.recipeActions.deleteRecipe(${id})">Excluir</button>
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
  div.innerHTML = `
            <input type="text" class="recipe-step-input-field" required placeholder="Ex: Despejar
    50g de água..." value="${escapeHTML(val)}">
            <button type="button" class="btn-remove-step"
    onclick="this.parentElement.remove()">&times;</button>
            `;
  recipeStepsBuilder.appendChild(div);
}

window.recipeActions = {
  ...(window.recipeActions || {}),
  toggleFav: async (id, status) => {
    try {
      const result = await apiFetch(`/api/recipes/${id}`, {
        method: 'PUT',
        body: { is_favorite: !status },
      });
      if (!showMutationResult(result, 'Alteracao salva!')) return;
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
    document.getElementById('recipe-temp-input').value = r.water_temp || '';
    document.getElementById('recipe-desc-input').value = r.description || '';
    if (recipeStepsBuilder) recipeStepsBuilder.innerHTML = '';
    if (r.steps && Array.isArray(r.steps)) {
      r.steps.forEach((s) => addStepRow(s));
    }
    const select = document.getElementById('recipe-coffee-select');
    try {
      state.coffees = await apiFetch('/api/coffees');
      if (select) {
        select.innerHTML =
          '<option value="">Receita Livre (Qualquer grão)</option>' +
          state.coffees
            .map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`)
            .join('');
        select.value = r.coffee_id || '';
      }
    } catch (e) {}
    recipeModal.classList.remove('hidden');
  },
};

document.getElementById('btn-add-recipe')?.addEventListener('click', async () => {
  populateRecipeCoffeeDropdown();
  document.getElementById('recipe-form').reset();
  document.getElementById('form-recipe-id').value = '';
  document.getElementById('modal-recipe-title').innerText = 'Criar Nova Receita';
  if (recipeStepsBuilder) recipeStepsBuilder.innerHTML = '';
  const select = document.getElementById('recipe-coffee-select');
  try {
    state.coffees = await apiFetch('/api/coffees');
    if (select) {
      select.innerHTML =
        '<option value="">Receita Livre (Qualquer grão)</option>' +
        state.coffees
          .map(
            (c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}
    (${escapeHTML(c.roastery)})</option>`,
          )
          .join('');
    }
  } catch (e) {}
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
  const stepInputs = document.querySelectorAll('.recipe-step-input-field');
  const stepsArray = Array.from(stepInputs)
    .map((i) => i.value.trim())
    .filter((v) => v !== '');
  const body = {
    name: document.getElementById('recipe-name-input').value,
    method: document.getElementById('recipe-method-input').value,
    coffee_id: document.getElementById('recipe-coffee-select').value
      ? parseInt(document.getElementById('recipe-coffee-select').value)
      : null,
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

export { fetchAndRenderRecipes };
