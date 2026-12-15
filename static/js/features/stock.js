import { bindActions } from '../shared/actions.js';
import { brewInstant, brewZone } from '../shared/ui.js';
import { refreshNotifications } from './notifications.js';
import { withSubmission } from '../shared/ui.js';
import { state } from '../shared/state.js';
import { showToast, escapeHTML, safeNumber, safeId, isQueuedResponse } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

const stockTableBody = document.getElementById('stock-table-body');

async function fetchAndRenderStock() {
  if (!state.token || location.hash !== '#/stock') return;
  try {
    const token = state.token;
    const items = await apiFetch('/api/stock');
    if (token !== state.token) return;
    state.stockItems = items;
    renderStockTable();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}

const outlook = document.getElementById('stock-outlook');
window.addEventListener('coffee:logout', () => {
  for (const id of ['stock-history-modal', 'stock-refill-modal', 'stock-adjust-modal']) {
    document.getElementById(id)?.classList.add('hidden');
  }
  document.getElementById('stock-history-list')?.replaceChildren();
  outlook?.replaceChildren();
  if (outlook) outlook.hidden = true;
  stockTableBody?.replaceChildren();
});
const grams = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const days = n => n === 1 ? '1 dia' : `${Number(n)} dias`;

function prediction(item) {
  const f = item.forecast;
  if (item.current_quantity <= 0) return 'Sem estoque';
  if (!f) return 'Sincronize para ver a previsão';
  if (f.daily_g == null) return `${Number(f.active_days)}/3 dias com preparo`;
  return `${grams.format(f.daily_g)} g/dia · dura cerca de ${days(f.days_left)}`;
}

function renderOutlook(items) {
  if (!outlook) return;
  outlook.hidden = !items.length;
  const ready = items.filter(i => i.forecast?.next_week_g != null);
  const total = ready.reduce((sum, i) => sum + i.forecast.next_week_g, 0);
  const urgent = items.filter(i => i.min_quantity > 0 &&
    (i.current_quantity <= i.min_quantity || i.forecast?.restock_soon))
    .sort((a, b) => (a.forecast?.days_to_minimum ?? 0) - (b.forecast?.days_to_minimum ?? 0));
  const date = items[0]?.forecast?.as_of;
  outlook.innerHTML = `
    <small>Consumo previsto · próximos 7 dias</small>
    <h2>${ready.length ? '≈ ' + grams.format(total) + ' g' : 'Ainda sem estimativa'}</h2>
    <small>${ready.length} de ${items.length} ${items.length === 1 ? 'café' : 'cafés'} na previsão${date ? ' · ' + escapeHTML(date.split('-').reverse().join('/')) : ''}</small>
    ${urgent.map(i => `<div class="restock-row">
      <div><b>${escapeHTML(i.coffee?.name || 'Café')}</b><br>
        ${i.current_quantity <= i.min_quantity ? 'No mínimo ou abaixo' : 'Mínimo em ≈ ' + days(i.forecast.days_to_minimum)}
      </div>
      <button class="btn btn-secondary" data-stock="openRefill" data-item-id="${safeId(i.id)}">+ Compra</button>
    </div>`).join('')}
    <details><summary>Como calculamos?</summary>
      Cada café precisa de preparos em 3 dias diferentes nos últimos 30 dias.
      A média inclui dias sem uso desde o primeiro preparo, até 30 dias.
      Compras e ajustes não contam como consumo. Avisamos quando faltam até 7 dias
      para atingir o mínimo definido em Ajustar.
    </details>`;
}

function renderStockTable() {
  renderOutlook(state.stockItems);
  if (!stockTableBody) return;
  if (state.stockItems.length === 0) {
    stockTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;
    color:var(--text-secondary);">O estoque começa com o primeiro café. <a class="btn btn-secondary" href="#/coffees">Abrir cafés</a></td></tr>`;
    return;
  }
  stockTableBody.innerHTML = state.stockItems
    .map((item) => {
      const id = safeId(item.id);
      const currentQty = safeNumber(item.current_quantity, 0);
      const minQty = safeNumber(item.min_quantity, 0);
      const isLowStock = item.current_quantity <= item.min_quantity;
      const quantityBadge = isLowStock
        ? `<span class="badge badge-danger">${escapeHTML(currentQty)}g (Baixo)</span>`
        : `<span class="badge badge-success">${escapeHTML(currentQty)}g</span>`;
      const statusBadge = item.is_opened
        ? `<span class="badge badge-warning">Aberto</span>`
        : `<span class="badge badge-success">Lacrado</span>`;

      return `
                <tr>
                <td data-label="Grão"><b>${escapeHTML(item.coffee?.name || 'Café sem nome')}</b></td>
                <td data-label="Torrefação">${escapeHTML(item.coffee?.roastery || 'N/A')}</td>
                <td data-label="Status">${statusBadge}</td>
                <td data-label="Quantidade"><div>${quantityBadge}<small class="stock-duration">${prediction(item)}</small></div></td>
                <td data-label="Limite">${escapeHTML(minQty)}g</td>
                <td data-label="Ações" class="stock-actions-cell">
                    <button class="btn btn-sm btn-secondary"
    data-stock="openRefill" data-item-id="${id}">+ Compra</button>
                    ${
                      !item.is_opened
                        ? `<button class="btn btn-sm btn-secondary"
    style="color:var(--action); border-color:var(--action);"
    data-stock="openPackage" data-item-id="${id}">Abrir</button>`
                        : ''
                    }
                    <button class="btn btn-sm btn-secondary"
    data-stock="openAdjust" data-item-id="${id}">Ajustar</button>
                    <button class="btn btn-sm btn-secondary"
    data-stock="viewHistory" data-item-id="${id}">Histórico</button>
                </td>
                </tr>
            `;
    })
    .join('');
}

const stockActions = {
  openRefill: (id) => {
    const refill = document.getElementById('stock-refill-form');
    refill.reset();
    refill.dataset.operation = crypto.randomUUID();
    document.getElementById('refill-stock-id').value = id;
    document.getElementById('stock-refill-modal').classList.remove('hidden');
  },
  openAdjust: (id) => {
    const item = state.stockItems.find((row) => String(row.id) === String(id));
    document.getElementById('stock-adjust-form').dataset.version = item?.updated_at || '';
    document.getElementById('adjust-stock-id').value = id;
    document.getElementById('adjust-qty-input').value = item.current_quantity;
    document.getElementById('adjust-min-input').value = item.min_quantity;
    document.getElementById('stock-adjust-modal').classList.remove('hidden');
  },
  openPackage: async (id) => {
    if (!confirm('Confirmar abertura do pacote?')) return;
    try {
      const result = await apiFetch(`/api/stock/${id}`, { method: 'PUT', body: { is_opened: true } });
      if (!isQueuedResponse(result)) showToast('Pacote aberto para consumo.');
      fetchAndRenderStock();
    } catch (err) {
      showToast(err.message, 'error');
    }
  },
  viewHistory: async (id) => {
    try {
      const history = await apiFetch(`/api/stock/${id}/movements`);
      const listContainer = document.getElementById('stock-history-list');
      if (!listContainer) return;

      if (history.length === 0) {
        listContainer.innerHTML =
          '<li style="color:var(--text-secondary); text-align:center; padding: 10px;">Nenhuma movimentação registrada.</li>';
      } else {
        listContainer.innerHTML = history
          .map((h) => {
            let qtyClass =
              h.quantity_changed > 0
                ? 'qty-positive'
                : h.quantity_changed < 0
                  ? 'qty-negative'
                  : 'qty-neutral';
            let prefix = h.quantity_changed > 0 ? '+' : '';
            const qty = safeNumber(h.quantity_changed, 0);
            return `
                    <li class="history-log-item">
                        <div class="history-log-meta">
                        <b>${escapeHTML(String(h.action_type || 'movimento').toUpperCase())}</b>
                        <span>${escapeHTML(h.notes || '')}</span>
                        ${h.before_g != null && h.after_g != null ? '<small>Saldo: ' +
                          Number(h.before_g).toLocaleString('pt-BR') + ' g → ' +
                          Number(h.after_g).toLocaleString('pt-BR') + ' g · ' +
                          (h.opened ? 'Aberto' : 'Lacrado') + '</small>' : ''}
                        <span class="history-log-date">${brewInstant(h.created_at).toLocaleString(
                          'pt-BR', { timeZone: brewZone },
                        )}</span>
                        </div>
                        <div class="qty-change-tag ${qtyClass}">${prefix}${escapeHTML(qty)}g</div>
                    </li>
                    `;
          })
          .join('');
      }
      document.getElementById('stock-history-modal').classList.remove('hidden');
    } catch (err) {
      showToast(err.message, 'error');
    }
  },
};

document.getElementById('stock-refill-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const id = document.getElementById('refill-stock-id').value;
  const qty = document.getElementById('refill-qty-input').value;
  const notes = document.getElementById('refill-notes-input').value;
  const operation = document.getElementById('stock-refill-form').dataset.operation;
  try {
    const result = await apiFetch(
      `/api/stock/${id}/refill?operation_id=${operation}&quantity_added=${qty}&notes=${encodeURIComponent(notes)}`,
      { method: 'POST' },
    );
    if (!isQueuedResponse(result)) showToast('Estoque reabastecido!');
    document.getElementById('stock-refill-modal').classList.add('hidden');
    fetchAndRenderStock();
    if (!isQueuedResponse(result)) refreshNotifications();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}));

document.getElementById('stock-adjust-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const id = document.getElementById('adjust-stock-id').value;
  const qty = document.getElementById('adjust-qty-input').value;
  const min = document.getElementById('adjust-min-input').value;
  try {
    const version = e.currentTarget.dataset.version;
    if (!version) throw new Error('Atualize o estoque antes de ajustar o saldo.');
    const result = await apiFetch(`/api/stock/${id}`, {
      method: 'PUT',
      body: {
        expected_updated_at: version,
        current_quantity: parseFloat(qty),
        min_quantity: parseFloat(min),
      },
    });
    if (!isQueuedResponse(result)) showToast('Níveis atualizados!');
    document.getElementById('stock-adjust-modal').classList.add('hidden');
    fetchAndRenderStock();
    if (!isQueuedResponse(result)) refreshNotifications();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}));

document
  .getElementById('modal-refill-close')
  ?.addEventListener('click', () => document.getElementById('stock-refill-modal').classList.add('hidden'));

document
  .getElementById('modal-adjust-close')
  ?.addEventListener('click', () => document.getElementById('stock-adjust-modal').classList.add('hidden'));

document
  .getElementById('modal-history-close')
  ?.addEventListener('click', () => document.getElementById('stock-history-modal').classList.add('hidden'));

export { fetchAndRenderStock };

bindActions(document.getElementById('view-stock'), 'data-stock', stockActions);
