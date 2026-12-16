import { parseStep, encodeStep } from './brew-steps.js';
import { state } from '../shared/state.js';
import { showToast, isQueuedResponse } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';
import { fetchAndRenderStock } from './stock.js';

const el = (id) => document.getElementById(id);
const review = el('guided-review');
const key = () => 'coffee_lab_brew_' + state.user?.id;
const cold = recipe => recipe?.method === 'Cold Brew';
const clock = seconds => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  .map(n => String(n).padStart(2, '0')).join(':');
function dueAt(saved) {
  const seconds = parseStep(saved.recipe.steps?.[saved.currentStepIndex]).seconds;
  if (!seconds || !saved.isTimerRunning) return '';
  const end = saved.startedAt + saved.stageStartMs + seconds * 1000 - saved.accumulatedMs;
  return end <= Date.now() ? ' · Etapa concluída' : ' · Até ' +
    new Date(end).toLocaleString('pt-BR', {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
}
let wake,
  audio,
  wakeVersion = 0;
async function screen() {
  const version = ++wakeVersion;
  const status = el('wake-status');
  status.textContent = !navigator.wakeLock ? 'Bloqueio de suspensão indisponível neste aparelho.' :
    !isTimerRunning ? 'Ao iniciar, tentaremos manter a tela acesa.' : 'Solicitando tela ativa…';
  if (!isTimerRunning || document.hidden || cold(activeRecipeForExtraction)) {
    const old = wake;
    wake = null;
    await old?.release().catch(() => {});
    return;
  }
  if (wake && !wake.released) { status.textContent='Tela ativa durante o preparo.'; return; }
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (version === wakeVersion) {
      wake = lock;
      if (lock) {
        status.textContent='Tela ativa durante o preparo.';
        lock.addEventListener?.('release',()=>{if(wake===lock) status.textContent='O dispositivo pode apagar a tela.';});
      }
    }
    else await lock?.release();
  } catch {
    if (version===wakeVersion) status.textContent='O dispositivo pode apagar a tela.';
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
    if (d?.recipe?.id && Date.now() - d.saved < (cold(d.recipe) ? 7 : 1) * 86400000) return d;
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
        stageStartMs, finishedAt, durations, checkpoints, stageSignalled, actualWater: el("actual-water").value,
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
    el('guided-resume').querySelector('p').textContent = cold(saved.recipe) && saved.isTimerRunning ? saved.recipe.name + dueAt(saved) : 'Preparo interrompido · ' + saved.recipe.name;
}
el('discard-brew').onclick = () => {
  if (confirm('Descartar o preparo em andamento? O tempo e as anotações serão perdidos.')) forget();
};
window.addEventListener('focus', offer);
el('resume-brew').onclick = () => {
  const d = draft();
  if (!d) return offer();
  for (const notice of el('toast-container')?.children || []) {
    if (notice.textContent.includes('Preparo pausado. Retome na tela inicial.')) notice.remove();
  }
  openGuided(d.recipe, d);
};
el('water-add').onclick = () => {
  el('guided-water').value = Math.min(10000, Number(el('guided-water').value) + 50);
  el('water-hint').textContent='Meta ajustada manualmente';
  remember();
};
el('copy-water').onclick = () => {
  el('actual-water').value = el('guided-water').value;
  remember();
};
for (const id of ['actual-water', 'guided-water', 'guided-notes', 'guided-rating'])
  el(id).addEventListener('input', remember);
if (!navigator.vibrate) el('guided-haptic').parentElement.hidden = true;
window.addEventListener('pagehide', remember);
window.addEventListener('coffee:signed-in', offer);
window.addEventListener('coffee:signing-out', () => {
  if (cold(draft()?.recipe)) remember();
  else forget();
});
window.addEventListener('storage', event => {
  if (event.key !== key()) return;
  if (!activeRecipeForExtraction) offer();
  else if (cold(activeRecipeForExtraction) && preparationId && draft()?.preparationId !== preparationId && !savingExtraction) {
    closeGuided();
    showToast('O preparo foi encerrado ou substituído em outra aba.');
  }
});
let timerInterval = null;

let accumulatedMs = 0;

let startedAt = 0;

let savingExtraction = false;

let preparationId = null;

let secondsElapsed = 0;

let currentStepIndex = 0;
let stageStartMs = 0;
let finishedAt = null;
let stageSignalled = false;
let lastCheckpoint = 0;
let durations = {};
let checkpoints = [];
let fullRequested = false;
let previousFocus;

let activeRecipeForExtraction = null;

let isTimerRunning = false;

export const startExtraction = (id, selection, selectedRecipe) => {
  const r = selectedRecipe ?? state.recipes.find((item) => item.id === id);
  if (r) openGuided(selection ? { ...r, ...selection, baseDose: r.coffee_weight, baseWater: r.water_weight } : r);
};

export const repeatExtraction = (sourceId, preview) => {
  if (preview.recipe.method === 'Cold Brew') {
    window.dispatchEvent(new CustomEvent('coffee:repeat-cold', {detail:preview}));
    return;
  }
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
  const plan = parseStep(step);
  if (plan.grams != null) {
    const amount = Math.round(plan.grams * scale * 10) / 10;
    return Math.max(current, Math.min(Number(target) || 10000,
      plan.mode === 'target' ? amount : Math.round((current + amount) * 10) / 10));
  }
  const text = String(plan.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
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
  const plan = parseStep(step);
  if (plan.grams != null) {
    const scale = recipe.baseWater ? recipe.water_weight / recipe.baseWater : 1;
    return encodeStep({...plan, grams: Math.round(plan.grams * scale * 10) / 10});
  }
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
  previousFocus=document.activeElement;
  durations = restore?.durations || {};
  checkpoints = restore?.checkpoints || [];
  showClock();
  loadPreferences();
  stageStartMs = restore?.stageStartMs || 0;
  finishedAt = restore?.finishedAt || null;
  el('actual-water').value = restore?.actualWater || '';
  stageSignalled = !!restore?.stageSignalled;
  lastCheckpoint = 0;
  waterStep = restore ? restore.currentStepIndex : -1;
  el('water-hint').textContent = restore ? 'Água recuperada' : 'A água será somada a cada etapa';
  el('guided-water').value = restore?.water || 0;
  el('guided-target').textContent = ' / ' + r.water_weight + ' g';
  el('guided-notes').value = restore?.notes || '';
  el('guided-rating').value = restore?.rating || '';
  el('guided-timer').classList.toggle('long-clock', cold(r));
  const reference = document.getElementById('repeat-reference');
  reference.hidden = !r.preview && !r.selectedName;
  if (r.selectedName)
    reference.textContent = `${r.selectedName} · ${r.coffee_weight} g de café · ${r.water_weight} g de água`;
  if (r.preview) {
    const p = r.preview;
    const time =
      cold(r) ? clock(p.previous_seconds) : Math.floor(p.previous_seconds / 60) + ':' + String(p.previous_seconds % 60).padStart(2, '0');
    reference.textContent = [
      p.coffee_name + ' · ' + p.dose + ' g · ' + p.available + ' g em estoque',
      'Anterior: ' +
        time +
        (p.previous_score == null ? ' · sem avaliação' : ' · nota ' + p.previous_score + '/10'),
      p.recorded
        ? (p.historical ? 'Parâmetros originais do preparo.' : 'Dose anterior. Água e etapas da receita atual.')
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
  if (cold(r)) el('guided-timer').innerText = '00:00:00';
  el('guided-mode-modal').classList.remove('hidden');
  el('app').inert = true;
  if (restore) {
    currentStepIndex = restore.currentStepIndex;
    preparationId = restore.preparationId;
    const stopped = restore.isTimerRunning ? Math.max(0, restore.saved - restore.startedAt) : 0;
    if (cold(r) && restore.isTimerRunning) {
      accumulatedMs = restore.accumulatedMs + Math.max(0, Date.now() - restore.startedAt);
      toggleGuidedTimer();
      updateGuidedStepsDisplay();
      return;
    }
    accumulatedMs = Math.min(cold(r) ? 172800000 : 7200000, restore.accumulatedMs + stopped);
    if (restore.isTimerRunning) {
      const gap = Math.max(0, Date.now() - restore.saved);
      if (gap <= 30000) accumulatedMs = Math.min(7200000, accumulatedMs + gap);
      else if (accumulatedMs + gap <= 7200000 &&
        confirm('Somar os ' + Math.round(gap / 1000) + ' segundos desde o último registro?')) accumulatedMs += gap;
      else showToast('Tempo recuperado até o último registro. O cronômetro está pausado.');
    }
    updateGuidedStepsDisplay();
    renderGuidedTime();
  }
  screen();
  el('btn-guided-playpause').focus();
}

function stageLabel(recipe,index) {
  const raw=recipe.steps[index];
  if(cold(recipe)) return parseStep(raw).text;
  const label=scaledStep(raw,recipe);
  if(durations[index]===undefined) return label;
  const step=parseStep(label);
  // Keep the recipe and its history unchanged. Only the session timer changes.
  const seconds=durations[index];
  if(step.grams==null && !seconds) return step.text;
  return encodeStep({...step,seconds});
}

function updateGuidedStepsDisplay() {
  const r = activeRecipeForExtraction;
  if (!r) return;
  const steps = r.steps || [];
  el('next-step-box').hidden = currentStepIndex + 1 >= steps.length;
  const count = Math.max(steps.length, 1);
  el('guided-progress').max = count;
  el('guided-progress').value = currentStepIndex + 1;
  el('stage-seconds').value = duration() || '';
  el('stage-feedback').textContent='Use 0 para remover o alerta. Só vale neste preparo.';
  el('brew-prev').disabled = !checkpoints.length || savingExtraction;
  el('brew-prev').hidden = cold(r);
  el('stage-apply').disabled = cold(r);
  el('guided-stage').textContent = 'Etapa ' + (currentStepIndex + 1) + ' de ' + count;
  document.getElementById('btn-guided-next').innerText =
    currentStepIndex >= steps.length - 1 ? 'Finalizar' : 'Próximo passo';
  syncBrewControls();
  renderStageTime(accumulatedMs + (isTimerRunning ? Date.now() - startedAt : 0));
  if (currentStepIndex < steps.length) {
    document.getElementById('guided-step-indicator').innerText = stageLabel(r,currentStepIndex);
    if (currentStepIndex + 1 < steps.length) {
      document.getElementById('guided-next-step-text').innerText = stageLabel(r,currentStepIndex + 1);
    } else {
      document.getElementById('guided-next-step-text').innerText = 'Finalizar Extração';
    }
  } else {
    document.getElementById('guided-step-indicator').innerText = 'Siga o ritmo da sua receita.';
    document.getElementById('guided-next-step-text').innerText = '-';
  }
}

function duration(){
  return durations[currentStepIndex] ?? (parseStep(activeRecipeForExtraction?.steps?.[currentStepIndex]).seconds || 0);
}

function renderStageTime(ms) {
  const step = {seconds:duration()};
  const progress=el('stage-progress');
  progress.hidden=!step.seconds;
  if(step.seconds){
    progress.max=step.seconds*1000;
    progress.value=Math.min(progress.max,Math.max(0,ms-stageStartMs));
  }
  const timer = el('stage-time');
  timer.hidden = !step.seconds;
  if (!step.seconds) return;
  const remaining = Math.max(0, step.seconds - Math.floor((ms - stageStartMs) / 1000));
  timer.textContent = remaining ? (cold(activeRecipeForExtraction) ? 'Faltam ' + clock(remaining) : remaining + ' s nesta etapa') : 'Tempo da etapa concluído';
  if (!remaining && isTimerRunning && !stageSignalled) {
    stageSignalled = true;
    signal();
  }
}

function renderGuidedTime() {
  let ms = accumulatedMs + (isTimerRunning ? Date.now() - startedAt : 0);
  if (cold(activeRecipeForExtraction) && ms >= 172800000) {
    ms = accumulatedMs = 172800000;
    clearInterval(timerInterval);
    isTimerRunning = false;
    syncBrewControls();
    el('water-hint').textContent = 'Limite de 48 h atingido. Finalize o preparo.';
    remember();
  }
  renderStageTime(ms);
  if (isTimerRunning && Date.now() - lastCheckpoint >= 5000) {
    lastCheckpoint = Date.now();
    remember();
  }
  secondsElapsed = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(secondsElapsed / 60)).padStart(2, '0');
  const secs = String(secondsElapsed % 60).padStart(2, '0');
  document.getElementById('guided-timer').innerText = cold(activeRecipeForExtraction) ? clock(secondsElapsed) : `${mins}:${secs}`;
}

function toggleGuidedTimer() {
  if (savingExtraction || !activeRecipeForExtraction) return;
  if (!isTimerRunning) primeSound();
  if (isTimerRunning) {
    accumulatedMs += Date.now() - startedAt;
    clearInterval(timerInterval);
  } else {
    if (cold(activeRecipeForExtraction)) preparationId ??= crypto.randomUUID();
    applyStepWater();
    finishedAt = null;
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
  el('brew-state').textContent = isTimerRunning ? 'Em preparo' : accumulatedMs ? 'Pausado' : 'Pronto para iniciar';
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
  if (document.hidden) remember();
  if (isTimerRunning && !document.hidden) renderGuidedTime();
});

document.getElementById('btn-guided-playpause')?.addEventListener('click', toggleGuidedTimer);

document.getElementById('btn-guided-next')?.addEventListener('click', () => {
  if (!activeRecipeForExtraction) return;
  const steps = activeRecipeForExtraction.steps || [];
  if (currentStepIndex < steps.length - 1) {
    if (cold(activeRecipeForExtraction)) {
      const planned = parseStep(steps[currentStepIndex]).seconds || 0;
      const used = accumulatedMs + (isTimerRunning ? Date.now() - startedAt : 0) - stageStartMs;
      if (planned * 1000 > used && !confirm('A infusão ainda não terminou. Avançar mesmo assim?')) return;
    }
    checkpoints.push({index:currentStepIndex,water:el('guided-water').value,start:stageStartMs,signalled:stageSignalled});
    stageStartMs = accumulatedMs + (isTimerRunning ? Date.now() - startedAt : 0);
    stageSignalled = false;
    currentStepIndex++;
    showClock();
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
  durations={};
  checkpoints=[];
  showClock();
  stageStartMs = 0;
  finishedAt = null;
  stageSignalled = false;
  el('actual-water').value = '';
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
  finishedAt ??= new Date(Date.now()).toISOString();
  const expected = Number(el('guided-water').value);
  el('copy-water').disabled = !(expected > 0 && expected <= 10000);
  el('copy-water').textContent = expected > 0 ? 'Usar ' + expected + ' g' : 'Sem previsão';
  remember();
  signal();
  el('guided-summary').textContent = el('guided-timer').innerText + ' · ' + message;
  review.returnValue = '';
  const decision = new Promise((resolve) =>
    review.addEventListener('close', () => resolve(review.returnValue), { once: true }),
  );
  paintStars();
  review.showModal();
  const choice = await decision;
  if (activeRecipeForExtraction !== recipe) return;
  if (choice !== 'save') {
    if (resume) toggleGuidedTimer();
    return;
  }
  savingExtraction = true;
  el('guided-mode-modal').inert=true;
  const next = document.getElementById('btn-guided-next');
  next.disabled = true;
  try {
    preparationId ??= crypto.randomUUID();
    remember();
    const result = await apiFetch('/api/extractions', {
      method: 'POST',
      body: {
        operation_id: preparationId,
        finished_at: finishedAt,
        actual_water: Number(el('actual-water').value) || null,
        ...(recipe.selectedName && !recipe.repeatOf ? {recipe_at_start: {
          name: recipe.name, method: recipe.method,
          coffee_weight: recipe.baseDose || recipe.coffee_weight,
          water_weight: recipe.baseWater || recipe.water_weight,
          water_temp: recipe.water_temp, grind_size: recipe.grind_size,
          steps: recipe.steps, description: recipe.description,
        }} : {}),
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
    el('guided-mode-modal').inert=false;
    next.disabled = false;
  }
}

function closeGuided() {
  if (review.open) review.close();
  if(fullRequested && document.fullscreenElement) document.exitFullscreen?.().catch(()=>{});
  fullRequested=false;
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
  if (previousFocus?.isConnected) previousFocus.focus();
  previousFocus=null;
}

window.addEventListener('coffee:logout', closeGuided);
document.getElementById('btn-close-guided')?.addEventListener('click', () => {
  if (savingExtraction) return;
  if (isTimerRunning && cold(activeRecipeForExtraction)) {
    remember();
    closeGuided();
    showToast('Infusão em andamento. Retome na tela inicial.');
    return;
  }
  if (isTimerRunning) toggleGuidedTimer();
  if (accumulatedMs) {
    remember();
    showToast('Preparo pausado. Retome na tela inicial.');
  }
  closeGuided();
});

offer();

function showClock(){
  el('brew-settings').open=false;
  el('guided-mode-modal').querySelector?.('.modal-body')?.scrollTo(0,0);
}
function primeSound(){
  if(!el('guided-sound').checked) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(()=>{el('guided-sound').checked=false;});
  } catch {el('guided-sound').checked=false;}
}

const preferences=['guided-sound','guided-haptic','brew-left'];
function loadPreferences(){
  let saved;
  try { saved=JSON.parse(localStorage.getItem(key()+'_prefs')); } catch {}
  for(const id of preferences) el(id).checked=saved?.[id]===true;
  el('guided-mode-modal').classList.toggle('brew-left',el('brew-left').checked);
}
for(const id of preferences) el(id).addEventListener('change',()=>{
  if(id==='guided-sound') primeSound();
  el('guided-mode-modal').classList.toggle('brew-left',el('brew-left').checked);
  try {localStorage.setItem(key()+'_prefs',JSON.stringify(Object.fromEntries(preferences.map(k=>[k,el(k).checked]))));}catch{}
});

el('stage-apply').onclick=()=>{
  const input=el('stage-seconds');
  if(!activeRecipeForExtraction || cold(activeRecipeForExtraction) || !input.reportValidity()) return;
  const seconds=Number(input.value);
  durations[currentStepIndex]=seconds;
  if(activeRecipeForExtraction.steps?.[currentStepIndex])
    el('guided-step-indicator').innerText=stageLabel(activeRecipeForExtraction,currentStepIndex);
  stageSignalled=false;
  renderGuidedTime();
  el('stage-feedback').textContent=seconds?'Meta ajustada para '+seconds+' s desde o início da etapa.':'Alerta removido desta etapa.';
  remember();
};
el('brew-prev').onclick=()=>{
  if(!activeRecipeForExtraction || savingExtraction || !checkpoints.length) return;
  const last=checkpoints.pop();
  currentStepIndex=waterStep=last.index;
  stageStartMs=last.start;
  stageSignalled=last.signalled;
  el('guided-water').value=last.water;
  el('water-hint').textContent='Meta anterior recuperada. Confira a balança.';
  showClock();
  updateGuidedStepsDisplay();
  remember();
};

const expand=el('brew-expand');
expand.hidden=!document.fullscreenEnabled;
expand.onclick=async()=>{
  try {
    if(document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      fullRequested=true;
      if(!activeRecipeForExtraction) await document.exitFullscreen();
    }
  } catch {showToast('Tela cheia indisponível neste navegador.','info');}
};
document.addEventListener('fullscreenchange',()=>{
  expand.textContent=document.fullscreenElement?'Sair da tela cheia':'Tela cheia';
  if(!document.fullscreenElement) fullRequested=false;
});
function paintStars(){
  const score=Number(el('guided-rating').value);
  for(const btn of el('brew-stars').querySelectorAll?.('button')||[]){
    btn.classList.toggle('lit',+btn.dataset.score<=score);
    btn.setAttribute('aria-pressed',String(+btn.dataset.score===score));
  }
  el('brew-score').textContent=score?['','Ruim','Regular','Bom','Muito bom','Excelente'][score]+' · '+score+'/5':'Sem nota · toque nas estrelas para avaliar';
}
el('brew-stars').onclick=event=>{
  const score=event.target.closest('[data-score]')?.dataset.score;
  if(!score) return;
  const field=el('guided-rating');
  field.value=field.value===score?'':score;
  paintStars();
  remember();
};

el('brew-settings').addEventListener('toggle',()=>{
  if(el('brew-settings').open) el('brew-settings').scrollIntoView({block:'nearest'});
});
el('guided-mode-modal').addEventListener('keydown',event=>{
  if(event.key==='Escape' && !document.fullscreenElement && !savingExtraction) {
    event.preventDefault();
    el('btn-close-guided').click();
  }
});
