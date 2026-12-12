import { state } from '../shared/state.js';
import { showToast, isQueuedResponse } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';
import { fetchAndRenderStock } from './stock.js';

let timerInterval = null;

let accumulatedMs = 0;

let startedAt = 0;

let savingExtraction = false;

let preparationId = null;

let secondsElapsed = 0;

let currentStepIndex = 0;

let activeRecipeForExtraction = null;

let isTimerRunning = false;

window.recipeActions = window.recipeActions || {};

window.recipeActions.startExtraction = (id, selection) => {
  const r = state.recipes.find((item) => item.id === id);
  if (r) openGuided(selection ? { ...r, ...selection } : r);
};

window.recipeActions.repeatExtraction = (sourceId, preview) => {
  openGuided({
    ...preview.recipe,
    coffee_id: preview.coffee_id,
    coffee_weight: preview.dose,
    water_weight: preview.water ?? preview.recipe.water_weight,
    repeatOf: sourceId,
    preview,
  });
};

function openGuided(r) {
  if (savingExtraction) return;
  const reference = document.getElementById('repeat-reference');
  reference.hidden = !r.preview && !r.selectedName;
  if (r.selectedName) reference.textContent = `${r.selectedName} · ${r.coffee_weight} g de café · ${r.water_weight} g de água`;
  if (r.preview) {
    const p = r.preview;
    const time = Math.floor(p.previous_seconds / 60) + ':' + String(p.previous_seconds % 60).padStart(2, '0');
    reference.textContent = [
      p.coffee_name + ' · ' + p.dose + ' g · ' + p.available + ' g em estoque',
      'Anterior: ' + time + (p.previous_score == null ? ' · sem avaliação' : ' · nota ' + p.previous_score + '/10'),
      p.recorded ? 'Dose anterior. Água e etapas da receita atual.' : 'Dose anterior desconhecida. Usando a receita atual.',
      'Água: ' + r.water_weight + ' g · Moagem: ' + (r.grind_size || 'não informada'),
    ].join('\n');
  }
  document.getElementById('btn-guided-playpause').innerText = 'Iniciar';
  clearInterval(timerInterval);
  preparationId = null;
  accumulatedMs = 0;
  activeRecipeForExtraction = r;
  secondsElapsed = 0;
  currentStepIndex = 0;
  isTimerRunning = false;
  document.getElementById('guided-recipe-title').innerText = r.name;
  document.getElementById('guided-method-badge').innerText = r.method;
  document.getElementById('guided-timer').innerText = '00:00';
  updateGuidedStepsDisplay();
  document.getElementById('guided-mode-modal').classList.remove('hidden');
}

function updateGuidedStepsDisplay() {
  const r = activeRecipeForExtraction;
  if (!r) return;
  const steps = r.steps || [];
  document.getElementById('btn-guided-next').innerText =
    currentStepIndex >= steps.length - 1 ? 'Finalizar' : 'Próxima';
  if (currentStepIndex < steps.length) {
    document.getElementById('guided-step-indicator').innerText = steps[currentStepIndex];
    if (currentStepIndex + 1 < steps.length) {
      document.getElementById('guided-next-step-text').innerText = steps[currentStepIndex + 1];
    } else {
      document.getElementById('guided-next-step-text').innerText = 'Finalizar Extração';
    }
  } else {
    document.getElementById('guided-step-indicator').innerText =
      'Extração concluída! Despejos finalizados.';
    document.getElementById('guided-next-step-text').innerText = '-';
  }
}

function renderGuidedTime() {
  const ms = accumulatedMs + (isTimerRunning ? Date.now() - startedAt : 0);
  secondsElapsed = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(secondsElapsed / 60)).padStart(2, '0');
  const secs = String(secondsElapsed % 60).padStart(2, '0');
  document.getElementById('guided-timer').innerText = `${mins}:${secs}`;
}

function toggleGuidedTimer() {
  if (savingExtraction) return;
  if (isTimerRunning) {
    accumulatedMs += Date.now() - startedAt;
    clearInterval(timerInterval);
  } else {
    startedAt = Date.now();
    timerInterval = setInterval(renderGuidedTime, 250);
  }
  isTimerRunning = !isTimerRunning;
  renderGuidedTime();
  document.getElementById('btn-guided-playpause').innerText = isTimerRunning ? 'Pausar' : 'Iniciar';
}

document.addEventListener('visibilitychange', () => {
  if (isTimerRunning && !document.hidden) renderGuidedTime();
});

document.getElementById('btn-guided-playpause')?.addEventListener('click', toggleGuidedTimer);

document.getElementById('btn-guided-next')?.addEventListener('click', () => {
  if (!activeRecipeForExtraction) return;
  const steps = activeRecipeForExtraction.steps || [];
  if (currentStepIndex < steps.length - 1) {
    currentStepIndex++;
    updateGuidedStepsDisplay();
  } else {
    finalizeExtractionProcess();
  }
});

document.getElementById('btn-guided-reset')?.addEventListener('click', () => {
  if (savingExtraction) return;
  accumulatedMs = 0;
  clearInterval(timerInterval);
  secondsElapsed = 0;
  currentStepIndex = 0;
  isTimerRunning = false;
  document.getElementById('guided-timer').innerText = '00:00';
  const btn = document.getElementById('btn-guided-playpause');
  if (btn) btn.innerText = 'Iniciar';
  updateGuidedStepsDisplay();
});

async function finalizeExtractionProcess() {
  if (savingExtraction || !activeRecipeForExtraction) return;
  renderGuidedTime();
  if (!secondsElapsed) return showToast('Inicie o cronômetro antes de finalizar.', 'info');
  const recipe = activeRecipeForExtraction;
  const message = recipe.coffee_id
    ? `Registrar o preparo e descontar ${recipe.coffee_weight} g do estoque?`
    : 'Registrar o preparo sem baixa de estoque? Esta receita não tem café vinculado.';
  if (!confirm(message)) return;
  if (isTimerRunning) toggleGuidedTimer();
  savingExtraction = true;
  const next = document.getElementById('btn-guided-next');
  next.disabled = true;
  try {
    preparationId ??= crypto.randomUUID();
    const result = await apiFetch('/api/extractions', {
      method: 'POST',
      body: {
        operation_id: preparationId,
        ...(recipe.selectedName ? { brew_dose: recipe.coffee_weight } : {}),
        ...(recipe.repeatOf ? { repeat_of: recipe.repeatOf, repeat_dose: recipe.coffee_weight } : {}),
        recipe_id: recipe.id,
        coffee_id: recipe.coffee_id,
        total_time: secondsElapsed,
        notes: `Preparo guiado via método ${recipe.method}`,
      },
    });
    if (recipe !== activeRecipeForExtraction) return;
    if (!isQueuedResponse(result)) {
      if (result.stock_deducted) window.dispatchEvent(new Event('coffee:consumed'));
      showToast(
        result.stock_deducted
          ? `Preparo registrado. Baixa de ${result.stock_deducted} g confirmada.`
          : 'Preparo registrado sem baixa de estoque.',
      );
      if (recipe.repeatOf) {
        window.dispatchEvent(new CustomEvent('coffee:repeated', {
          detail: { id: result.id, previous: recipe.preview.previous_score },
        }));
      }
      if (typeof fetchAndRenderStock === 'function') fetchAndRenderStock();
    }
    activeRecipeForExtraction = null;
    document.getElementById('guided-mode-modal').classList.add('hidden');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    savingExtraction = false;
    next.disabled = false;
  }
}

function closeGuided() {
  activeRecipeForExtraction = null;
  preparationId = null;
  clearInterval(timerInterval);
  isTimerRunning = false;
  document.getElementById('guided-mode-modal').classList.add('hidden');
}

window.addEventListener('coffee:logout', closeGuided);
document.getElementById('btn-close-guided')?.addEventListener('click', () => {
  if (!savingExtraction) closeGuided();
});
