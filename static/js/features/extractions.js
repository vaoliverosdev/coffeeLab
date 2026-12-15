import { parseStep, encodeStep } from './brew-steps.js';
import { brewInstant, brewZone } from '../shared/ui.js';
import { repeatExtraction } from './guided.js';
import { state } from '../shared/state.js';
import { showToast, escapeHTML, safeId, emptyStateHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';


const pageSize = 20;
const tools = document.getElementById('history-tools');
const form = document.getElementById('brew-filters');
const picks = document.getElementById('brew-picks');
const selection = document.getElementById('brew-selection');
const status = document.getElementById('brew-status');
let mode = 'all';
let sequence = 0;
let highlightRequest = 0;
let pairs = [];
let chosen = [];
let searchTimer;

const scoreLabel = score => score == null ? 'Sem nota' : score.toFixed(1).replace('.', ',') + '/10';
const brewName = row => row.recipe?.name || row.coffee?.name || 'Preparo manual';
const brewDate = row => brewInstant(row.extraction_date).toLocaleString('pt-BR', { timeZone: brewZone, dateStyle: 'short', timeStyle: 'short' });

function filters() {
  const params = new URLSearchParams();
  for (const [key, value] of new FormData(form)) {
    if (value.trim()) params.set(key, value.trim());
  }
  if (mode === 'favorites') params.set('favorites', 'true');
  return params;
}

function setMode(next) {
  mode = next;
  form.hidden = mode === 'pairs';
  selection.hidden = mode === 'pairs' || !chosen.length;
  picks.hidden = mode !== 'all';
  tools.querySelectorAll('[data-mode]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
}

async function loadHighlights() {
  const ticket = ++highlightRequest;
  const token = state.token;
  try {
    const { best, recipe, methods } = await apiFetch('/api/history/highlights');
    if (token !== state.token || ticket !== highlightRequest) return;
    const method = form.elements.method;
    const current = method.value;
    if (current && !methods.includes(current)) methods.push(current);
    method.replaceChildren(new Option('Todos', ''), ...methods.map(m => new Option(m, m)));
    method.value = current;
    picks.innerHTML = best ? `<article>
      <small>Melhor preparo · ${scoreLabel(best.score)}</small>
      <strong>${escapeHTML(brewName(best))}</strong>
      <small>${escapeHTML(best.coffee?.name || '')} · ${brewDate(best)}</small><br>
      <button type="button" class="btn btn-secondary" data-best>Ver melhores</button></article>` : '';
    if (recipe) picks.insertAdjacentHTML('beforeend', `<article>
      <small>Melhor receita · ${scoreLabel(recipe.score)} em ${recipe.count} ${recipe.count === 1 ? 'preparo' : 'preparos'}</small>
      <strong>${escapeHTML(recipe.name)}</strong>
      <small>Média da última nota de cada preparo</small><br>
      <button type="button" class="btn btn-secondary" data-recipe="${safeId(recipe.id)}" aria-pressed="${recipe.favorite}">
        ${recipe.favorite ? 'Remover dos favoritos' : 'Favoritar receita'}</button></article>`);
  } catch {
    if (ticket === highlightRequest) picks.textContent = 'Destaques indisponíveis no momento.';
  }
}

function historicalStep(raw, ext) {
  const step = parseStep(raw);
  if (step.grams == null || !ext.planned_water || !ext.recipe.water_weight) return raw;
  return encodeStep({...step, grams: Math.round(step.grams * ext.planned_water / ext.recipe.water_weight * 10)/10});
}

function renderPairs() {
  function metrics(a, b) {
    const labels = ['Aroma', 'Acidez', 'Corpo', 'Doçura', 'Finalização'];
    const row = (label, left, right) => `<tr><th scope="row">${label}</th><td>${left ?? '—'}</td><td>${right ?? '—'}</td></tr>`;
    return `<table class="pair-scores">
      <thead><tr><th>Medidas</th><th>#${safeId(a.id)}</th><th>#${safeId(b.id)}</th></tr></thead>
      <tbody>${row('Dose (g)', a.coffee_weight ?? a.dose, b.coffee_weight ?? b.dose)}
      ${row('Água prevista (g)',a.planned_water,b.planned_water)}
      ${row('Água usada (g)',a.actual_water,b.actual_water)}
      ${labels.map((label, index) => row(label, a.attributes?.[index], b.attributes?.[index])).join('')}</tbody>
    </table>`;
  }
  const column = row => `<div><small>${brewDate(row)} · #${safeId(row.id)}</small>
    <strong>${escapeHTML(brewName(row))}</strong>${escapeHTML(row.coffee?.name || 'Sem café')}
    <strong>${scoreLabel(row.score)} · ${row.total_time} s</strong>
    ${escapeHTML(row.recipe?.method || 'Manual')}</div>`;
  timeline.innerHTML = pairs.map(([a, b]) => {
    const change = b.score == null || a.score == null ? 'Avalie os dois preparos para comparar as notas.'
      : 'Nota ' + (b.score > a.score ? '+' : '') + (b.score - a.score).toFixed(1).replace('.', ',');
    const seconds = b.total_time - a.total_time;
    return `<article class="brew-pair"><div class="pair-columns">${column(a)}${column(b)}</div>
      ${metrics(a,b)}\n      <p class="moka-delta"><span class="moka moka-think" aria-hidden="true"></span>${change} · Tempo ${seconds > 0 ? '+' : ''}${seconds} s</p>
      <button class="btn btn-secondary" data-unpair="${safeId(a.id)}/${safeId(b.id)}">Remover comparação</button></article>`;
  }).join('') || emptyStateHTML({title:'Compare duas xícaras', copy:'No histórico, toque em Comparar em dois preparos. As repetições também aparecem aqui.'});
}

async function fetchAndRenderExtractions(offset = 0, refresh = true, cursor = null) {
  if (!state.token || location.hash !== '#/extractions') return;
  clearTimeout(searchTimer);
  const ticket = ++sequence;
  const token = state.token;
  const params = filters();
  if (!offset && refresh) loadHighlights();
  const previous = document.getElementById('more-extractions');
  if (previous) previous.disabled = true;
  if (mode === 'pairs') {
    const thinking = document.createElement('span');
    thinking.className = 'moka moka-think';
    thinking.setAttribute('aria-hidden', 'true');
    status.replaceChildren(thinking, 'Tô comparando o que mudou entre os preparos…');
  } else status.textContent = 'Carregando…';
  if (!offset) timeline.replaceChildren();
  try {
    const url = mode === 'pairs' ? '/api/history/comparisons?offset=' + offset :
      '/api/history?' + (cursor ? 'cursor=' + encodeURIComponent(cursor) : 'offset=' + offset) + (params.size ? '&' + params : '');
    const page = await apiFetch(url, params.size && mode !== 'pairs' ? {cache: 'no-store'} : {});
    if (token !== state.token || ticket !== sequence) return;
    if (mode === 'pairs') {
      pairs = offset ? pairs.concat(page.items) : page.items;
      renderPairs();
    } else {
      const combined = offset ? [...state.extractions, ...page.items] : page.items;
      state.extractions = [...new Map(combined.map(row => [row.id, row])).values()];
      renderExtractionsTimeline();
    }
    status.textContent = !navigator.onLine ? 'Dados salvos neste aparelho.' :
      mode === 'pairs' && pairs.length ? 'Do mais antigo ao mais novo. Traços indicam dados ausentes.' : '';
    if (page.more) {
      const more = document.createElement('button');
      more.id = 'more-extractions';
      more.className = 'btn btn-secondary';
      more.textContent = mode === 'pairs' ? 'Ver mais comparações' : 'Ver mais preparos';
      more.onclick = () => fetchAndRenderExtractions(offset + pageSize, false, page.next_cursor);
      timeline.append(more);
    }
  } catch (err) {
    if (ticket !== sequence || token !== state.token) return;
    if (previous) previous.disabled = false;
    status.textContent = err.message === 'OFFLINE_NO_CACHE' ? 'Conecte-se para consultar este histórico.' : err.message;
  }
}

function renderExtractionsTimeline() {
  const container = document.getElementById('extractions-timeline');
  if (!container) return;
  if (!state.extractions || !Array.isArray(state.extractions) || state.extractions.length === 0) {
    if (filters().size) {
      container.innerHTML = emptyStateHTML({ title: 'Nenhum preparo encontrado',
        copy: mode === 'favorites' ? 'Marque preparos no histórico ou limpe os filtros.' : 'Tente outra busca ou limpe os filtros.' });
      return;
    }
    container.innerHTML = emptyStateHTML({
      title: 'Seu primeiro preparo começa aqui',
      copy: 'Use o modo guiado para registrar o tempo, o grão e as notas da xícara.',
      href: '#/recipes',
      label: 'Preparar receita',
    });
    return;
  }
  container.innerHTML = state.extractions
    .map((ext) => {
      const id = safeId(ext.id);
      const mins = String(Math.floor((ext.total_time || 0) / 60)).padStart(2, '0');
      const secs = String((ext.total_time || 0) % 60).padStart(2, '0');
      const date = ext.extraction_date
        ? brewInstant(ext.extraction_date).toLocaleDateString('pt-BR', { timeZone: brewZone,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'Data desconhecida';
      const coffeeName = ext.coffee ? ext.coffee.name : ext.coffee_name || 'Grão Livre / Qualquer Grão';
      const recipeName = ext.recipe ? ext.recipe.name : ext.recipe_name || 'Preparo Manual';

      return `
                <div class="card timeline-item" style="margin-bottom: 16px; display: flex;
    flex-direction: column; gap: 8px; background: var(--surface); padding: 16px; border: 1px solid
    var(--border); border-radius: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start;
    border-bottom: 1px solid var(--border); padding-bottom: 8px; margin-bottom: 4px;">
                    <div>
                    <span style="font-size: 12px; color: var(--text-secondary); font-weight: 500;">Data: ${escapeHTML(date)}</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 16px; color:
    var(--text-primary);">${escapeHTML(recipeName)}</h3>
                    </div>
                    <span class="recipe-ratio-tag" style="background: var(--surface-raised);
    font-family: monospace; font-size: 14px; padding: 4px 8px; border-radius: 4px; border: 1px
    solid var(--border);">${ext.total_time >= 3600 ? Math.floor(ext.total_time / 3600) + ':' + String(Number(mins) % 60).padStart(2, '0') : escapeHTML(mins)}:${escapeHTML(secs)}</span>
                </div>
                <div style="font-size: 13px; color: var(--text-secondary);">
                    <b>Grão utilizado:</b> <span style="color:
    var(--text-primary);">${escapeHTML(coffeeName)}</span>
                </div>
                ${
                  ext.notes
                    ? `<div style="font-size: 13px; background: rgba(0,0,0,0.2); padding: 8px;
    border-radius: 6px; font-style: italic; margin-top: 4px; border-left: 3px solid var(--accent);
    color: var(--text-secondary);">
    <span class="recipe-card-icon"><svg class="inline-icon" aria-hidden="true"><use href="#lab-note"></use></svg></span>
    ${escapeHTML(ext.notes)}</div>`
                    : ''
                }
                <div class="brew-record">
                  <span>${ext.coffee_weight != null ? Number(ext.coffee_weight).toLocaleString('pt-BR') + ' g de café' : 'Dose não registrada'}</span>
                  <span>Água usada: ${ext.actual_water != null ? Number(ext.actual_water).toLocaleString('pt-BR') + ' g' : 'não informada'}</span>
                  ${ext.has_snapshot && ext.recipe ? `<details><summary>Parâmetros do preparo</summary>
                    <p>Água prevista: ${Number(ext.planned_water).toLocaleString('pt-BR')} g · Moagem: ${escapeHTML(ext.recipe.grind_size || '—')} · Temperatura: ${ext.recipe.water_temp == null ? '—' : Number(ext.recipe.water_temp)+' °C'}</p>
                    <ol>${(ext.recipe.steps || []).map(step => '<li>'+escapeHTML(historicalStep(step,ext))+'</li>').join('')}</ol>
                  </details>` : ext.recipe ? '<small>Registro antigo · receita atual como referência</small>' : ''}
                </div>
                <div class="brew-meta">
                  <strong>${scoreLabel(ext.score)}${ext.rating ? ' · ★ ' + Number(ext.rating) + '/5' : ''}</strong>
                  <span>${escapeHTML(ext.recipe?.method || 'Manual')} · #${id}</span>
                  <button type="button" class="btn btn-secondary" data-favorite="${id}" aria-pressed="${ext.favorite}">
                    <svg class="inline-icon" aria-hidden="true"><use href="#lab-star"></use></svg>${ext.favorite ? 'Favorito' : 'Favoritar'}
                  </button>
                </div>
                <div class="coffee-card-actions" style="margin-top:8px;">
                    ${ext.recipe && ext.coffee ? '<button type="button" class="btn btn-primary" data-repeat="' + id + '">Repetir preparo</button>' : ''}
                    ${ext.cold_result ? '<small>Filtrado ' + Number(ext.cold_result.filtered) + ' ml · Diluição ' + Number(ext.cold_result.dilution) + ' ml · Total ' + Number(ext.cold_result.volume) + ' ml</small>' : ''}
                    ${ext.coffee ? '<button type="button" class="btn btn-secondary" data-taste="' + id + '">Avaliar</button>' : ''}
                    <button type="button" class="btn btn-secondary" data-choose="${id}" aria-pressed="${chosen.includes(id)}">Comparar</button>
                    <button class="btn btn-sm btn-share" data-story="extraction" data-item-id="${id}">Compartilhar PNG</button>
                </div>
                </div>
            `;
    })
    .join('');
}

export { fetchAndRenderExtractions };

const timeline = document.getElementById('extractions-timeline');
const comparison = document.getElementById('tasting-comparison');
let lastRepeat;
window.addEventListener('coffee:logout', () => { lastRepeat = null; });

window.addEventListener('coffee:repeated', ({ detail }) => {
  lastRepeat = detail;
  setMode('all');
  form.reset();
  if (location.hash !== '#/extractions') return;
  comparison.hidden = false;
  comparison.textContent = detail.previous == null
    ? 'Preparo registrado. Avalie a nova xícara para criar uma referência.'
    : 'Nota anterior: ' + detail.previous + '/10. Avalie o novo preparo para comparar.';
  fetchAndRenderExtractions();
  comparison.scrollIntoView({ block: 'center' });
});

timeline.addEventListener('click', async event => {
  const button = event.target.closest('button[data-repeat],button[data-taste]');
  if (!button) return;
  const id = Number(button.dataset.repeat || button.dataset.taste);
  const row = state.extractions.find(item => item.id === id);
  if (!row?.coffee) return;
  if (button.dataset.taste) {
    window.dispatchEvent(new CustomEvent('coffee:taste', {
      detail: { row, previous: lastRepeat?.id === id ? lastRepeat.previous : null },
    }));
    return;
  }
  const token = state.token;
  button.disabled = true;
  button.textContent = 'Verificando estoque…';
  try {
    const preview = await apiFetch('/api/extractions/' + id + '/repeat', { cache: 'no-store' });
    if (!button.isConnected || state.token !== token || location.hash !== '#/extractions') return;
    if (preview.available < preview.dose) {
      showToast('Disponível: ' + preview.available + ' g. Reponha o estoque para usar ' + preview.dose + ' g.', 'error');
      return;
    }
    repeatExtraction(id, preview);
  } catch (err) {
    if (token === state.token) showToast(err.message === 'OFFLINE_NO_CACHE'
      ? 'Conecte-se para consultar a dose e o saldo deste preparo.' : err.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Repetir preparo';
  }
});

function updateSelection() {
  selection.hidden = !chosen.length;
  selection.innerHTML = chosen.length ? `<span>${chosen.map(id => '#' + id).join(' e ')} · ${chosen.length}/2</span>
    <button class="btn btn-primary" data-save-pair ${chosen.length === 2 ? '' : 'disabled'}>Salvar comparação</button>
    <button class="btn btn-secondary" data-clear-pair>Cancelar</button>` : '';
  timeline.querySelectorAll('[data-choose]').forEach(button =>
    button.setAttribute('aria-pressed', String(chosen.includes(Number(button.dataset.choose)))));
}

form.addEventListener('input', event => {
  clearTimeout(searchTimer);
  sequence++;
  searchTimer = setTimeout(() => fetchAndRenderExtractions(0, false), event.target.name === 'q' ? 300 : 0);
});
form.addEventListener('submit', event => { event.preventDefault(); fetchAndRenderExtractions(0, false); });
form.addEventListener('reset', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => fetchAndRenderExtractions(0, false), 0);
});
window.addEventListener('coffee:rated', () => fetchAndRenderExtractions());
window.addEventListener('coffee:logout', () => {
  sequence++;
  highlightRequest++;
  chosen = [];
  pairs = [];
  updateSelection();
  picks.replaceChildren();
  status.textContent = '';
  setMode('all');
  form.reset();
  clearTimeout(searchTimer);
  form.elements.method.replaceChildren(new Option('Todos', ''));
});

document.getElementById('view-extractions').addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const data = button.dataset;
  if (data.mode || 'best' in data) {
    setMode(data.mode || 'all');
    comparison.hidden = true;
    if ('best' in data) {
      form.reset();
      form.elements.order.value = 'best';
      form.elements.minimum.value = '1';
      form.querySelector('details').open = true;
    }
    return fetchAndRenderExtractions();
  }
  if (data.choose || 'clearPair' in data) {
    const id = Number(data.choose);
    if (!id) chosen = [];
    else if (chosen.includes(id)) chosen = chosen.filter(value => value !== id);
    else if (chosen.length === 2) return showToast('Remova uma seleção para trocar de preparo.', 'info');
    else chosen.push(id);
    updateSelection();
    if (chosen.length === 2) selection.scrollIntoView({block:'center'});
    return;
  }
  const savePair = 'savePair' in data;
  if (!(data.favorite || data.recipe || data.unpair || savePair)) return;
  const token = state.token;
  const enabled = button.getAttribute('aria-pressed') !== 'true';
  button.disabled = true;
  try {
    if (data.recipe) {
      const result = await apiFetch('/api/recipes/' + data.recipe, {method:'PUT', body:{is_favorite:enabled}});
      if (!result.offlineQueued && token === state.token) {
        if (enabled) showToast('Essa vale repetir. Receita salva nos favoritos!', 'moka-saved');
        await loadHighlights();
      }
    } else if (data.favorite) {
      await apiFetch('/api/history/favorites/' + data.favorite + '?enabled=' + enabled, {method:'PUT'});
      if (token !== state.token) return;
      if (mode === 'favorites') return fetchAndRenderExtractions(0, false);
      const row = state.extractions.find(item => item.id === Number(data.favorite));
      if (row) row.favorite = enabled;
      button.setAttribute('aria-pressed', String(enabled));
      button.lastChild.textContent = enabled ? 'Favorito' : 'Favoritar';
    } else {
      const pair = savePair ? chosen.join('/') : data.unpair;
      await apiFetch('/api/history/comparisons/' + pair + '?enabled=' + savePair, {method:'PUT'});
      if (token !== state.token) return;
      chosen = [];
      updateSelection();
      setMode('pairs');
      comparison.hidden = true;
      await fetchAndRenderExtractions();
    }
  } catch (err) {
    if (token === state.token) showToast(err.message, 'error');
  } finally { button.disabled = false; }
});
