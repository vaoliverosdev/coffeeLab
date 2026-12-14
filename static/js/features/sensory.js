import { brewInstant, brewZone } from '../shared/ui.js';
import { withSubmission, safeId } from '../shared/ui.js';
import { state } from '../shared/state.js';
import { showToast, escapeHTML, emptyStateHTML, showMutationResult } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

async function fetchAndRenderSensoryLogs() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'sensory') return;
  try {
    state.sensoryLogs = await apiFetch('/api/sensory-logs');
    renderSensoryLogsList();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');
      return;
    }
    showToast(err.message || 'Erro ao buscar registros sensoriais', 'error');
  }
}

function renderSensoryLogsList() {
  const container = document.getElementById('sensory-logs-list');
  if (!container) return;

  if (!state.sensoryLogs || !Array.isArray(state.sensoryLogs) || state.sensoryLogs.length === 0) {
    container.innerHTML = emptyStateHTML({
      icon: '<svg class="inline-icon" aria-hidden="true"><use href="#lab-note"></use></svg>',
      title: 'Como foi a primeira xícara?',
      copy: 'Avalie o aroma, a acidez, o corpo, a doçura e a finalização para descobrir seu perfil.',
      action: 'btn-open-sensory-modal',
      label: 'Nova degustação',
    });
    return;
  }

  container.innerHTML = state.sensoryLogs
    .map((log) => {
      const coffeeName = log.coffee ? log.coffee.name : log.coffee_name || 'Café não identificado';
      const roastery = log.coffee && log.coffee.roastery ? ` (${log.coffee.roastery})` : '';
      const date = log.created_at
        ? brewInstant(log.created_at).toLocaleDateString('pt-BR', { timeZone: brewZone,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })
        : 'Data não registrada';

      const scores = [
        log.aroma_score,
        log.acidity_score,
        log.body_score,
        log.sweetness_score,
        log.aftertaste_score,
      ].filter((n) => typeof n === 'number');
      const avgScore =
        scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '-';

      return `
            <div class="card" style="margin-bottom: 16px; background: var(--surface); padding: 18px; border: 1px solid var(--border); border-radius: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 12px;">
                    <div>
                        <span style="font-size: 12px; color: var(--text-secondary); font-weight: 500;">Data: ${escapeHTML(date)}</span>
                        <h3 style="margin: 4px 0 0 0; font-size: 18px; color: var(--text-primary);">${escapeHTML(coffeeName)}${escapeHTML(roastery)}</h3>
                    </div>
                    <span style="background: var(--accent-light, rgba(230, 81, 0, 0.1)); color: var(--accent); font-weight: bold; font-size: 14px; padding: 4px 10px; border-radius: 20px; border: 1px solid var(--accent);">
                        <svg class="inline-icon filled" aria-hidden="true"><use href="#lab-star"></use></svg> ${escapeHTML(avgScore)} / 10
                    </span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-bottom: 12px; background: var(--surface-raised); padding: 10px; border-radius: 6px; font-size: 13px; text-align: center;">
                    <div><b>Aroma:</b> ${escapeHTML(log.aroma_score ?? '-')}/10</div>
                    <div><b>Acidez:</b> ${escapeHTML(log.acidity_score ?? '-')}/10</div>
                    <div><b>Corpo:</b> ${escapeHTML(log.body_score ?? '-')}/10</div>
                    <div><b>Doçura:</b> ${escapeHTML(log.sweetness_score ?? '-')}/10</div>
                    <div><b>Finalização:</b> ${escapeHTML(log.aftertaste_score ?? '-')}/10</div>
                </div>
                ${log.perceived_notes ? `<div style="font-size: 13px; color: var(--text-primary); margin-bottom: 4px;"><b>Notas Percebidas:</b> ${escapeHTML(log.perceived_notes)}</div>` : ''}
                ${log.unperceived_notes ? `<div style="font-size: 13px; color: var(--text-secondary); margin-bottom: 4px;"><b>Não Percebidas:</b> ${escapeHTML(log.unperceived_notes)}</div>` : ''}
                ${log.comments ? `<div style="font-size: 13px; background: rgba(0,0,0,0.15); padding: 8px; border-radius: 6px; font-style: italic; margin-top: 8px; color: var(--text-secondary);">${escapeHTML(log.comments)}</div>` : ''}
                <button type="button" class="moka-test" data-moka-taste="${safeId(log.id)}">
                  <span class="moka moka-v60" aria-hidden="true"></span>
                  <span><small>Perguntar à Moka</small>O que eu testo na próxima?</span>
                  <span aria-hidden="true">→</span>
                </button>
            </div>
        `;
    })
    .join('');
}

document.getElementById('sensory-logs-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-moka-taste]');
  if (!button) return;
  const log = state.sensoryLogs.find(item => item.id === Number(button.dataset.mokaTaste));
  if (!log) return;
  const coffee = log.coffee?.name || log.coffee_name;
  const draft = [
    'Moka, o que eu testo na próxima? Sugira um ajuste por vez.',
    coffee && 'Café: ' + coffee.slice(0,120),
    `Notas de 1 a 10: aroma ${log.aroma_score}, acidez ${log.acidity_score}, corpo ${log.body_score}, doçura ${log.sweetness_score}, finalização ${log.aftertaste_score}.`,
    log.perceived_notes && 'Percebi: ' + log.perceived_notes.slice(0,200),
    log.unperceived_notes && 'Não percebi: ' + log.unperceived_notes.slice(0,150),
    log.comments && 'Anotação: ' + log.comments.slice(0,400),
  ].filter(Boolean).join('\n');
  window.dispatchEvent(new CustomEvent('coffee:moka-draft', {detail:draft}));
});

async function populateSensoryCoffeeDropdown() {
  const select = document.getElementById('sensory-coffee-id');
  if (!select) return;

  const token = state.token;
  select.innerHTML = '<option value="">Carregando estoque de cafés...</option>';

  try {
    let stockItems = [];

    // 1. Busca do estoque (/api/stock)
    try {
      const response = await apiFetch('/api/stock');
      stockItems = Array.isArray(response)
        ? response
        : response.stock || response.data || response.items || [];
    } catch (stockErr) {
      console.warn('Não foi possível carregar via /api/stock, tentando state/coffees:', stockErr);
    }

    if (tasting || token !== state.token) return;
    // 2. Se o estoque veio vazio da API, tenta usar o estado local do app
    if ((!stockItems || stockItems.length === 0) && state.stock && state.stock.length > 0) {
      stockItems = state.stock;
    }

    // 3. Fallback: Se não houver módulo de estoque atrelado, busca a lista de cafés (/api/coffees)
    if (!stockItems || stockItems.length === 0) {
      const coffeeRes = await apiFetch('/api/coffees');
      stockItems = Array.isArray(coffeeRes) ? coffeeRes : coffeeRes.coffees || coffeeRes.data || [];
    }

    if (tasting || token !== state.token) return;
    // 4. Se realmente não houver nenhum café disponível
    if (!stockItems || stockItems.length === 0) {
      select.innerHTML = '<option value="">Nenhum café em estoque no momento</option>';
      return;
    }

    // 5. Normaliza os dados (seja item de estoque ou objeto direto de café)
    const optionsHTML = stockItems
      .filter((item) => {
        const qty = item.quantity ?? item.weight_grams ?? item.stock_quantity ?? 1;
        return qty > 0;
      })
      .map((item) => {
        const coffee = item.coffee || item;
        const coffeeId = coffee.id || item.coffee_id || item.id;
        const name = coffee.name || item.coffee_name || item.name || 'Café Sem Nome';
        const roastery = coffee.roastery || coffee.roaster || item.roastery || '';
        const roasteryText = roastery ? ` (${roastery})` : '';

        return `<option value="${escapeHTML(coffeeId)}">${escapeHTML(name)}${escapeHTML(roasteryText)}</option>`;
      })
      .join('');

    if (!optionsHTML) {
      select.innerHTML = '<option value="">Nenhum café com estoque disponível</option>';
      return;
    }

    select.innerHTML = '<option value="">Selecione um café...</option>' + optionsHTML;
  } catch (err) {
    if (tasting || token !== state.token) return;
    console.error('Erro ao carregar cafés para o diário:', err);
    select.innerHTML = '<option value="">Erro ao carregar lista de cafés</option>';
  }
}

let tasting = null;
const rating = document.getElementById('brew-rating');
const ratingField = document.getElementById('brew-rating-field');
window.addEventListener('coffee:logout', () => {
  tasting = null;
  state.sensoryLogs = [];
  document.getElementById('sensory-form').reset();
  document.getElementById('sensory-coffee-id').replaceChildren();
  document.getElementById('sensory-modal').style.display = 'none';
});
window.addEventListener('coffee:taste', ({ detail }) => {
  tasting = detail;
  const { row } = detail;
  const select = document.getElementById('sensory-coffee-id');
  document.getElementById('sensory-form').reset();
  ratingField.hidden = false;
  rating.options[0].textContent = row.rating ? 'Manter ' + row.rating + '/5' : 'Sem estrelas';
  select.replaceChildren(new Option(row.coffee.name, row.coffee.id, true, true));
  select.disabled = true;
  const modal = document.getElementById('sensory-modal');
  modal.classList.remove('hidden');
  modal.style.display = 'flex';
});

function openSensoryModal() {
  if (tasting) document.getElementById('sensory-form').reset();
  ratingField.hidden = true;
  const modal = document.getElementById('sensory-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  const select = document.getElementById('sensory-coffee-id');
  select.disabled = false;
  tasting = null;
  populateSensoryCoffeeDropdown();
}

document.getElementById('btn-open-sensory-modal')?.addEventListener('click', openSensoryModal);

document.getElementById('sensory-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  try {
    const coffeeIdVal = document.getElementById('sensory-coffee-id').value;
    if (!coffeeIdVal) {
      showToast('Por favor, selecione um café.', 'error');
      return;
    }

    const token = state.token;
    const linked = tasting;
    const body = {
      extraction_id: linked?.row.id ?? null,
      brew_rating: linked && rating.value ? Number(rating.value) : null,
      coffee_id: parseInt(coffeeIdVal),
      aroma_score: parseInt(document.getElementById('sensory-aroma').value) || 0,
      acidity_score: parseInt(document.getElementById('sensory-acidity').value) || 0,
      body_score: parseInt(document.getElementById('sensory-body').value) || 0,
      sweetness_score: parseInt(document.getElementById('sensory-sweetness').value) || 0,
      aftertaste_score: parseInt(document.getElementById('sensory-aftertaste').value) || 0,
      perceived_notes: document.getElementById('sensory-perceived').value,
      unperceived_notes: document.getElementById('sensory-unperceived').value,
      comments: document.getElementById('sensory-comments').value,
    };

    const result = await apiFetch('/api/sensory-logs', { method: 'POST', body });
    if (token !== state.token) return;
    if (!showMutationResult(result, 'Registro sensorial salvo com sucesso!')) {
      const modal = document.getElementById('sensory-modal');
      if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
      }
      document.getElementById('sensory-form').reset();
      return;
    }

    if (linked) {
      const score = (body.aroma_score + body.acidity_score + body.body_score +
        body.sweetness_score + body.aftertaste_score) / 5;
      const panel = document.getElementById('tasting-comparison');
      panel.hidden = false;
      panel.textContent = linked.row.coffee.name + ' · Nota: ' + score.toFixed(1) + '/10';
      if (linked.previous != null) {
        const delta = score - linked.previous;
        panel.textContent += ' · Anterior: ' + linked.previous.toFixed(1) + '/10 · Variação: ' +
          (delta > 0 ? '+' : '') + delta.toFixed(1);
      }
      panel.scrollIntoView({ block: 'center' });
      window.dispatchEvent(new Event('coffee:rated'));
    }
    // Fechamento padronizado da modal
    const modal = document.getElementById('sensory-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.style.display = 'none';
    }

    document.getElementById('sensory-form').reset();
    if (typeof fetchAndRenderSensoryLogs === 'function') {
      fetchAndRenderSensoryLogs();
    }
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');
      return;
    }
    showToast(err.message || 'Erro ao salvar registro', 'error');
  }
}));

async function fetchAndRenderSensoryExplorer() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'explorer') return;

  try {
    const token = state.token;
    const data = await apiFetch('/api/sensory-explorer/profile');
    if (token !== state.token) return;
    renderSensoryExplorer(data);
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');
      return;
    }
    showToast(err.message, 'error');
  }
}

function renderSensoryExplorer(data) {
  const summaryContainer = document.getElementById('explorer-summary-metrics');
  const suggestionsContainer = document.getElementById('explorer-suggestions-list');

  if (summaryContainer) {
    const count = data.total_evaluations;
    const dimensions = [
      ['Aroma', data.avg_aroma], ['Acidez', data.avg_acidity], ['Corpo', data.avg_body],
      ['Doçura', data.avg_sweetness], ['Finalização', data.avg_aftertaste],
    ];
    const notes = (data.top_notes || []).map(note => {
      const n = data.note_counts?.[note];
      return `<span>${escapeHTML(note)}${n ? ' · ' + Number(n) + '×' : ''}</span>`;
    }).join('');
    summaryContainer.innerHTML = count ? `
      <b>${Number(count)} ${count === 1 ? 'degustação' : 'degustações'} · médias de 1 a 10</b>
      ${dimensions.map(([label, value]) => `
        <div class="taste-meter"><span>${label}</span>
          <progress aria-label="${label}" max="10" value="${Number(value)}"></progress>
          <strong>${Number(value).toLocaleString('pt-BR')}</strong>
        </div>`).join('')}
      ${notes ? `<b>Notas percebidas</b><div class="taste-notes">${notes}</div>` : ''}
      <small>As médias descrevem a percepção. As estrelas dos preparos indicam do que você gostou.</small>
    ` : 'Registre sua primeira degustação para ver as médias e notas mais frequentes.';
  }

  if (suggestionsContainer && data.suggestions) {
    suggestionsContainer.innerHTML = data.suggestions.map((s) => `<li>${escapeHTML(s)}</li>`).join('');
  }
}

window.addEventListener('coffee:logout', () => {
  for (const id of ['explorer-summary-metrics', 'explorer-suggestions-list', 'sensory-logs-list']) {
    document.getElementById(id)?.replaceChildren();
  }
});

window.explorerActions = {
  showFlavorDetail: (title, desc) => {
    const box = document.getElementById('flavor-detail-box');
    document.getElementById('flavor-detail-title').innerText = title;
    document.getElementById('flavor-detail-desc').innerText = desc;
    if (box) box.style.display = 'block';
  },
};

export { fetchAndRenderSensoryLogs, fetchAndRenderSensoryExplorer };
