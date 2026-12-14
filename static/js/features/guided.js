import { state } from '../shared/state.js';
import { showToast, isQueuedResponse } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';
import { fetchAndRenderStock } from './stock.js';

const el = (id) => document.getElementById(id);
const review = el('guided-review');
const key = () => 'coffee_lab_brew_' + state.user?.id;
let wake,
  audio,
  wakeVersion = 0;
async function screen() {
  const version = ++wakeVersion;
  if (!isTimerRunning || document.hidden) {
    const old = wake;
    wake = null;
    await old?.release().catch(() => {});
    return;
  }
  if (wake && !wake.released) return;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (version === wakeVersion) wake = lock;
    else await lock?.release();
  } catch {
    /* dispositivo sem permissão ou em economia de bateria */
  }
}
function signal() {
  if (el('guided-haptic').checked) navigator.vibrate?.(80);
  if (!el('guided-sound').checked) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    const tone = audio.createOscillator(),
      volume = audio.createGain();
    volume.gain.setValueAtTime(0.1, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2);
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.21);
  } catch {
    el('guided-sound').checked = false;
  }
}
function draft() {
  try {
    const d = JSON.parse(localStorage.getItem(key()));
    if (d?.recipe?.id && Date.now() - d.saved < 86400000) return d;
  } catch {}
}
function remember() {
  if (!activeRecipeForExtraction || !state.user?.id || (!isTimerRunning && !accumulatedMs)) return;
  try {
    localStorage.setItem(
      key(),
      JSON.stringify({
        recipe: activeRecipeForExtraction,
        saved: Date.now(),
        startedAt,
        accumulatedMs,
        isTimerRunning,
        currentStepIndex,
        preparationId,
        water: el('guided-water').value,
        rating: el('guided-rating').value,
        notes: el('guided-notes').value,
      }),
    );
  } catch {}
}
function forget() {
  try {
    localStorage.removeItem(key());
  } catch {}
  el('guided-resume').hidden = true;
}
function offer() {
  const saved = draft();
  el('guided-resume').hidden = !saved || !!activeRecipeForExtraction;
  if (saved)
    el('guided-resume').querySelector('p').textContent = 'Preparo interrompido · ' + saved.recipe.name;
}
el('discard-brew').onclick = forget;
el('resume-brew').onclick = () => {
  const d = draft();
  if (!d) return offer();
  openGuided(d.recipe, d);
};
el('water-add').onclick = () => {
  el('guided-water').value = Math.min(10000, Number(el('guided-water').value) + 50);
  remember();
};
for (const id of ['guided-water', 'guided-notes', 'guided-rating'])
  el(id).addEventListener('input', remember);
if (!navigator.vibrate) el('guided-haptic').parentElement.hidden = true;
window.addEventListener('pagehide', remember);
window.addEventListener('coffee:signed-in', offer);
window.addEventListener('coffee:signing-out', forget);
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
  if (r) openGuided(selection ? { ...r, ...selection, baseWater: r.water_weight } : r);
};

window.recipeActions.repeatExtraction = (sourceId, preview) => {
  openGuided({
    ...preview.recipe,
    coffee_id: preview.coffee_id,
    coffee_weight: preview.dose,
    baseWater: preview.recipe.water_weight,
    water_weight: preview.water ?? preview.recipe.water_weight,
    repeatOf: sourceId,
    preview,
  });
};

// An amount describes this pour unless an explicit target overrides it.
function stepWater(step, current, target, scale = 1, labels = []) {
  const text = String(step || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\b(enxagu\w*|escald\w*|pre-?aquec\w*|descart\w*|sem agua)\b/.test(text)) return current;
  if (/\d+\s*(?:g|ml)?\s*(?:a|ou|-|–)\s*\d+\s*(g|ml)\b/.test(text)) return current;
  const amount = /(\d+(?:[.,]\d+)?)\s*(gramas?|g|ml|mililitros?|l|litros?)\b/g;
  let total = current;
  let last = 0;
  for (const match of text.matchAll(amount)) {
    const before = text.slice(last, match.index);
    last = match.index + match[0].length;
    const after = text.slice(last);
    if (/^\s*(?:de\s+)?(?:cafe|po|graos?|gelo|leite|acucar|mel)\b/.test(after) ||
        /(?:cafe|dose|moa|moer|pese|pesar)\s*:?\s*$/.test(before) ||
        /^\s*\/\s*(?:s|seg|min)\b/.test(after)) continue;
    const goal = /(?:\bate\b|ating\w*|complet\w*|total\w*|acumulad\w*|balanca)\D*$/.test(before) ||
      /^\s*(?:de agua\s*)?(?:no total|ao todo|totais|acumulad[oa]s?)\b/.test(after);
    const multiple = before.match(/\b(\d{1,2})\s*(?:x|×|vezes|despejos?|ataques?|pulsos?|adi[cç]oes|etapas?)\s*(?:de\s*)?$/) ||
      after.match(/^\s*(?:de agua\s*)?(?:x|×)\s*(\d{1,2})\b/);
    const pour = multiple || /agua|despej|vert[ae]|adicione|adicionar|derram|jogu|ataque|aporte|despejo|bloom|pre[- ]?infus|hidrata|molh|satur|mais\s*$|\+\s*$/.test(before);
    if (!goal && !pour && !/^\s*(?:de\s+)?agua\b/.test(after) &&
        !/^\s*(?:\d+[.:)]\s*)?$/.test(before) && !match[2].startsWith('ml')) continue;
    const grams = Number(match[1].replace(',', '.')) * (match[2].startsWith('l') ? 1000 : 1) * scale;
    if (grams > 0 && grams <= 10000) {
      total = goal ? Math.max(current, grams) : total + grams * Number(multiple?.[1] || 1);
      if (scale !== 1) labels.push([match.index, last, (Math.round(grams * 10) / 10).toLocaleString('pt-BR') + ' g']);
    }
  }
  return Math.max(current, Math.min(Number(target) || 10000, Math.round(total * 10) / 10));
}

function scaledStep(step, recipe) {
  if (!recipe.baseWater || !step) return step;
  const labels = [];
  stepWater(step, 0, recipe.water_weight, recipe.water_weight / recipe.baseWater, labels);
  let text = step.normalize('NFC');
  for (const [start, end, amount] of labels.reverse())
    text = text.slice(0, start) + amount + text.slice(end);
  return text;
}

let waterStep = -1;
function applyStepWater() {
  if (waterStep === currentStepIndex) return;
  waterStep = currentStepIndex;
  const recipe = activeRecipeForExtraction;
  const input = el('guided-water');
  const previous = Number(input.value) || 0;
  const scale = recipe.baseWater ? recipe.water_weight / recipe.baseWater : 1;
  const next = stepWater(recipe.steps?.[currentStepIndex], previous, recipe.water_weight, scale);
  input.value = next;
  el('water-hint').textContent = next > previous
    ? 'Meta desta etapa · +' + Number((next - previous).toFixed(1)) + ' g'
    : 'Ajuste a água se necessário';
}

function openGuided(r, restore) {
  if (savingExtraction || activeRecipeForExtraction) return;
  if (!restore && draft() && !confirm('Descartar o preparo interrompido e começar outro?')) return;
  if (!restore) forget();
  el('guided-resume').hidden = true;
  waterStep = restore ? restore.currentStepIndex : -1;
  el('water-hint').textContent = restore ? 'Água recuperada' : 'A água será somada a cada etapa';
  el('guided-water').value = restore?.water || 0;
  el('guided-target').textContent = ' / ' + r.water_weight + ' g';
  el('guided-notes').value = restore?.notes || '';
  el('guided-rating').value = restore?.rating || '';
  const reference = document.getElementById('repeat-reference');
  reference.hidden = !r.preview && !r.selectedName;
  if (r.selectedName)
    reference.textContent = `${r.selectedName} · ${r.coffee_weight} g de café · ${r.water_weight} g de água`;
  if (r.preview) {
    const p = r.preview;
    const time =
      Math.floor(p.previous_seconds / 60) + ':' + String(p.previous_seconds % 60).padStart(2, '0');
    reference.textContent = [
      p.coffee_name + ' · ' + p.dose + ' g · ' + p.available + ' g em estoque',
      'Anterior: ' +
        time +
        (p.previous_score == null ? ' · sem avaliação' : ' · nota ' + p.previous_score + '/10'),
      p.recorded
        ? 'Dose anterior. Água e etapas da receita atual.'
        : 'Dose anterior desconhecida. Usando a receita atual.',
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
  el('guided-mode-modal').classList.remove('hidden');
  el('app').inert = true;
  if (restore) {
    currentStepIndex = restore.currentStepIndex;
    preparationId = restore.preparationId;
    accumulatedMs =
      restore.accumulatedMs + (restore.isTimerRunning ? Math.max(0, Date.now() - restore.startedAt) : 0);
    if (accumulatedMs >= 7201000) {
      accumulatedMs =
        restore.accumulatedMs + Math.max(0, restore.isTimerRunning ? restore.saved - restore.startedAt : 0);
      showToast('Intervalo superior ao limite. Voltamos ao último registro.');
    }
    updateGuidedStepsDisplay();
    renderGuidedTime();
  }
  el('btn-guided-playpause').focus();
}

function updateGuidedStepsDisplay() {
  const r = activeRecipeForExtraction;
  if (!r) return;
  const steps = r.steps || [];
  el('next-step-box').hidden = currentStepIndex + 1 >= steps.length;
  const count = Math.max(steps.length, 1);
  el('guided-progress').max = count;
  el('guided-progress').value = currentStepIndex + 1;
  el('guided-stage').textContent = 'Etapa ' + (currentStepIndex + 1) + ' de ' + count;
  document.getElementById('btn-guided-next').innerText =
    currentStepIndex >= steps.length - 1 ? 'Finalizar' : 'Próximo passo';
  syncBrewControls();
  if (currentStepIndex < steps.length) {
    document.getElementById('guided-step-indicator').innerText = scaledStep(steps[currentStepIndex], r);
    if (currentStepIndex + 1 < steps.length) {
      document.getElementById('guided-next-step-text').innerText = scaledStep(steps[currentStepIndex + 1], r);
    } else {
      document.getElementById('guided-next-step-text').innerText = 'Finalizar Extração';
    }
  } else {
    document.getElementById('guided-step-indicator').innerText = 'Siga o ritmo da sua receita.';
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
    applyStepWater();
    startedAt = Date.now();
    timerInterval = setInterval(renderGuidedTime, 250);
  }
  isTimerRunning = !isTimerRunning;
  screen();
  remember();
  renderGuidedTime();
  syncBrewControls();
}

function syncBrewControls() {
  const play = el('btn-guided-playpause');
  const next = el('btn-guided-next');
  play.innerText = isTimerRunning ? 'Pausar' : accumulatedMs ? 'Retomar' : 'Iniciar';
  for (const button of [play, next]) {
    const primary = button === (isTimerRunning ? next : play);
    button.classList.toggle('btn-primary', primary);
    button.classList.toggle('btn-secondary', !primary);
  }
  next.disabled = savingExtraction || (!isTimerRunning && !accumulatedMs);
}

document.addEventListener('visibilitychange', () => {
  screen();
  if (isTimerRunning && !document.hidden) renderGuidedTime();
});

document.getElementById('btn-guided-playpause')?.addEventListener('click', toggleGuidedTimer);

document.getElementById('btn-guided-next')?.addEventListener('click', () => {
  if (!activeRecipeForExtraction) return;
  const steps = activeRecipeForExtraction.steps || [];
  if (currentStepIndex < steps.length - 1) {
    currentStepIndex++;
    applyStepWater();
    signal();
    remember();
    updateGuidedStepsDisplay();
  } else {
    finalizeExtractionProcess();
  }
});

document.getElementById('btn-guided-reset')?.addEventListener('click', () => {
  if (savingExtraction) return;
  if ((isTimerRunning || accumulatedMs) && !confirm('Zerar o tempo e a água?')) return;
  forget();
  waterStep = -1;
  el('water-hint').textContent = 'A água será somada a cada etapa';
  el('guided-water').value = 0;
  el('guided-notes').value = '';
  el('guided-rating').value = '';
  preparationId = null;
  accumulatedMs = 0;
  clearInterval(timerInterval);
  secondsElapsed = 0;
  currentStepIndex = 0;
  isTimerRunning = false;
  document.getElementById('guided-timer').innerText = '00:00';
  screen();
  const btn = document.getElementById('btn-guided-playpause');
  if (btn) btn.innerText = 'Iniciar';
  updateGuidedStepsDisplay();
});

async function finalizeExtractionProcess() {
  if (savingExtraction || review.open || !activeRecipeForExtraction) return;
  renderGuidedTime();
  if (!secondsElapsed) return showToast('Inicie o cronômetro antes de finalizar.', 'info');
  const recipe = activeRecipeForExtraction;
  const message = recipe.coffee_id
    ? `Registrar o preparo e descontar ${recipe.coffee_weight} g do estoque?`
    : 'Registrar o preparo sem baixa de estoque? Esta receita não tem café vinculado.';
  const resume = isTimerRunning;
  if (resume) toggleGuidedTimer();
  const elapsed = secondsElapsed;
  signal();
  el('guided-summary').textContent = el('guided-timer').innerText + ' · ' + message;
  review.returnValue = '';
  const decision = new Promise((resolve) =>
    review.addEventListener('close', () => resolve(review.returnValue), { once: true }),
  );
  review.showModal();
  const choice = await decision;
  if (activeRecipeForExtraction !== recipe) return;
  if (choice !== 'save') {
    if (resume) toggleGuidedTimer();
    return;
  }
  savingExtraction = true;
  const next = document.getElementById('btn-guided-next');
  next.disabled = true;
  try {
    preparationId ??= crypto.randomUUID();
    remember();
    const result = await apiFetch('/api/extractions', {
      method: 'POST',
      body: {
        operation_id: preparationId,
        ...(recipe.selectedName ? { brew_dose: recipe.coffee_weight } : {}),
        ...(recipe.repeatOf ? { repeat_of: recipe.repeatOf, repeat_dose: recipe.coffee_weight } : {}),
        recipe_id: recipe.id,
        coffee_id: recipe.coffee_id,
        total_time: elapsed,
        rating: Number(el('guided-rating').value) || null,
        notes: el('guided-notes').value.trim() || `Preparo guiado via método ${recipe.method}`,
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
        window.dispatchEvent(
          new CustomEvent('coffee:repeated', {
            detail: { id: result.id, previous: recipe.preview.previous_score },
          }),
        );
      }
      if (typeof fetchAndRenderStock === 'function') fetchAndRenderStock();
    }
    forget();
    closeGuided();
    window.dispatchEvent(new Event('coffee:brewed'));
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    savingExtraction = false;
    next.disabled = false;
  }
}

function closeGuided() {
  if (review.open) review.close();
  el('app').inert = false;
  el('guided-notes').value = '';
  el('guided-rating').value = '';
  activeRecipeForExtraction = null;
  preparationId = null;
  clearInterval(timerInterval);
  isTimerRunning = false;
  screen();
  offer();
  document.getElementById('guided-mode-modal').classList.add('hidden');
}

window.addEventListener('coffee:logout', closeGuided);
document.getElementById('btn-close-guided')?.addEventListener('click', () => {
  if (savingExtraction) return;
  if (isTimerRunning) toggleGuidedTimer();
  if (accumulatedMs) {
    remember();
    showToast('Preparo pausado. Retome na tela inicial.');
  }
  closeGuided();
});

offer();
