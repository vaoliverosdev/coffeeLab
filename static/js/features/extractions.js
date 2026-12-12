import { state } from '../shared/state.js';
import { showToast, escapeHTML, safeId, emptyStateHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

const pageSize = 20;
let sequence = 0;

async function fetchAndRenderExtractions(offset = 0) {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'extractions') return;
  const ticket = ++sequence;
  const token = state.token;
  const previous = document.getElementById('more-extractions');
  if (previous) previous.disabled = true;
  try {
    const page = await apiFetch('/api/extractions?limit=21&offset=' + offset);
    if (token !== state.token || ticket !== sequence) return;
    const rows = page.slice(0, pageSize);
    const combined = offset ? [...state.extractions, ...rows] : rows;
    state.extractions = [...new Map(combined.map(row => [row.id, row])).values()];
    renderExtractionsTimeline();
    if (page.length > pageSize) {
      const more = document.createElement('button');
      more.id = 'more-extractions';
      more.className = 'btn btn-secondary';
      more.textContent = 'Ver mais preparos';
      more.onclick = () => fetchAndRenderExtractions(offset + pageSize);
      document.getElementById('extractions-timeline').append(more);
    }
  } catch (err) {
    if (ticket !== sequence || token !== state.token) return;
    if (previous) previous.disabled = false;
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}

function renderExtractionsTimeline() {
  const container = document.getElementById('extractions-timeline');
  if (!container) return;
  if (!state.extractions || !Array.isArray(state.extractions) || state.extractions.length === 0) {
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
        ? new Date(ext.extraction_date).toLocaleDateString('pt-BR', {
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
    solid var(--border);">${escapeHTML(mins)}:${escapeHTML(secs)}</span>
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
                <div class="coffee-card-actions" style="margin-top:8px;">
                    ${ext.recipe && ext.coffee ? '<button type="button" class="btn btn-primary" data-repeat="' + id + '">Repetir preparo</button>' : ''}
                    ${ext.coffee ? '<button type="button" class="btn btn-secondary" data-taste="' + id + '">Avaliar</button>' : ''}
                    <button class="btn btn-sm btn-share" onclick="window.shareCoffeeLabItem('extraction', ${id})">Compartilhar PNG</button>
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
    window.recipeActions.repeatExtraction(id, preview);
  } catch (err) {
    if (token === state.token) showToast(err.message === 'OFFLINE_NO_CACHE'
      ? 'Conecte-se para consultar a dose e o saldo deste preparo.' : err.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Repetir preparo';
  }
});
