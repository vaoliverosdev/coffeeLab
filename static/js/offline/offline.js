import { showToast } from '../shared/ui.js';
import { refreshNotifications } from '../features/notifications.js';
import { apiFetch } from '../shared/api.js';
import { route } from '../router.js';
import { updateConnectionStatus, getOfflineQueue, activeAccount, session, mutate, exclusive } from './queue.js';

const el = id => document.getElementById(id);
const dialog = el('sync-center');
let busy = false;
let timer;
let controller;
const stamp = value => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const endpointOf = row => row.endpoint || row.url;
const isAdjustment = row => row.method === 'PUT' && /^\/api\/stock\/\d+$/.test(endpointOf(row)) &&
  row.body?.current_quantity != null;

function retry(row, response) {
  const attempts = (row.attempts || 0) + 1;
  const header = response?.headers?.get('Retry-After');
  const wait = header && (Number(header) * 1000 || Date.parse(header) - Date.now());
  const delay = Math.max(wait || 0, Math.min(300000, 5000 * 2 ** (attempts - 1)));
  return { attempts, nextAt: Date.now() + delay, status: response?.status || 0 };
}

async function send(row, owner) {
  let endpoint = endpointOf(row);
  if (!/^\/api\/[a-z0-9_/-]+(?:\?.*)?$/i.test(endpoint) || endpoint.includes('//')) {
    return { failedPermanently: true, status: 400 };
  }
  const body = !Array.isArray(row.body) && row.body && typeof row.body === 'object' ? { ...row.body } : row.body;
  const refill = /^\/api\/stock\/\d+\/refill\?/.test(endpoint);
  if (refill && !new URLSearchParams(endpoint.split('?')[1]).has('operation_id')) {
    endpoint += '&operation_id=' + encodeURIComponent(row.id);
  }
  if (isAdjustment(row)) {
    body.expected_updated_at ||= row.baseUpdatedAt;
    if (!body.expected_updated_at) return { failedPermanently: true, stockConflict: true };
  }
  const safe = row.method !== 'POST' || refill || (endpoint === '/api/extractions' && body?.operation_id);
  controller = new AbortController();
  const timeout = setTimeout(() => controller?.abort(), 25000);
  try {
    const response = await fetch(endpoint, {
      method: row.method, redirect: 'error', signal: controller.signal,
      headers: { Authorization: 'Bearer ' + owner.token, 'Content-Type': 'application/json' },
      body: body == null ? undefined : JSON.stringify(body),
    });
    if (response.ok) return null;
    const status = response.status;
    if (status === 401) return { status };
    if (status === 429 || (safe && (status === 408 || status >= 500))) return retry(row, response);
    return { status, failedPermanently: true, stockConflict: isAdjustment(row) && status === 409,
      uncertain: !safe && (status === 408 || status >= 500) };
  } catch {
    return safe ? retry(row) : { uncertain: true, failedPermanently: true };
  } finally {
    clearTimeout(timeout);
    controller = null;
  }
}

function refresh() {
  clearTimeout(timer);
  updateConnectionStatus();
  if (!activeAccount()) {
    dialog.close();
    el('sync-items').replaceChildren();
    el('sync-summary').textContent = '';
    return;
  }
  const rows = getOfflineQueue();
  if (dialog.open) render(rows);
  if (busy || !navigator.onLine) return;
  const pending = rows.filter(row => !row.failedPermanently);
  if (pending.length) {
    const next = Math.min(...pending.map(row => row.nextAt || 0));
    timer = setTimeout(() => run(), Math.max(1000, Math.min(2147483647, next - Date.now())));
  }
}

async function run(id, change) {
  if (!activeAccount() || busy) return;
  const owner = session();
  busy = true;
  try {
    refresh();
    const acquired = await exclusive(owner, async valid => {
      if (change) {
        const changed = await mutate(owner, rows => {
          const index = rows.findIndex(row => row.id === id);
          return index >= 0 && change(rows, index);
        });
        if (!changed || !navigator.onLine || !getOfflineQueue().some(row => row.id === id)) return true;
      }
      const queue = getOfflineQueue().filter(row => !id || row.id === id);
      let count = 0;
      for (const row of queue) {
        if (!valid() || !navigator.onLine) break;
        if (row.failedPermanently || (!id && row.nextAt > Date.now())) continue;
        const result = await send(row, owner);
        if (!valid()) break;
        if (result?.status === 401) {
          window.dispatchEvent(new Event('coffee:session-expired'));
          break;
        }
        await mutate(owner, rows => {
          const i = rows.findIndex(item => item.id === row.id);
          if (i < 0 || !valid()) return false;
          if (result) Object.assign(rows[i], result);
          else rows.splice(i, 1);
          return true;
        });
        if (!result && valid()) {
          count++;
          localStorage.setItem(owner.key + ':last', new Date().toISOString());
        }
      }
      if (valid() && count) {
        showToast(count + (count === 1 ? ' operação sincronizada.' : ' operações sincronizadas.'), 'success');
        if (!dialog.open) route();
      }
      return true;
    });
    if (!acquired && id && owner.valid()) showToast('Outra aba está sincronizando. Aguarde.', 'info');
  } catch (error) {
    if (owner.valid()) showToast('Sincronização interrompida. ' + error.message, 'error');
  } finally {
    busy = false;
    refresh();
  }
}

function describe(row) {
  const endpoint = endpointOf(row);
  const data = row.body || {};
  const [, , resource, number] = endpoint.split('?')[0].split('/');
  const name = { cold: 'Filtragem Cold Brew', stock: 'Estoque', extractions: 'Preparo', recipes: 'Receita', coffees: 'Café',
    auth: 'Perfil', sensory: 'Degustação', drinks: 'Bebida' }[resource] || 'Registro';
  const verb = { POST: 'Adicionar', PUT: 'Alterar', PATCH: 'Alterar', DELETE: 'Excluir' }[row.method];
  const grams = new URLSearchParams(endpoint.split('?')[1]).get('quantity_added');
  const dose = data.brew_dose || data.repeat_dose;
  return [verb, name, Number(number) ? '#' + number : '', data.name || data.recipe_at_start?.name,
    data.coffee_id && 'Café #' + data.coffee_id, dose && dose + ' g', grams && '+' + grams + ' g',
    isAdjustment(row) && 'Saldo proposto ' + data.current_quantity + ' g'].filter(Boolean).join(' · ');
}

async function review(row, owner) {
  try {
    const items = await apiFetch('/api/stock', { cache: 'no-store' });
    if (!owner.valid() || !dialog.open) return;
    const item = items.find(s => '/api/stock/' + s.id === endpointOf(row));
    if (!item?.updated_at) return showToast('Estoque indisponível. Confira o cadastro.', 'error');
    const minimum = row.body.min_quantity == null ? '' : ' e mínimo de ' + row.body.min_quantity + ' g';
    const question = item.coffee.name + ' · ' + item.current_quantity + ' g no servidor.\n' +
      'Substituir por ' + row.body.current_quantity + ' g' + minimum + '?';
    if (!confirm(question)) return;
    await run(row.id, (rows, i) => {
      if (!rows[i].stockConflict || JSON.stringify(rows[i]) !== JSON.stringify(row)) return false;
      rows[i].body.expected_updated_at = item.updated_at;
      Object.assign(rows[i], { failedPermanently: false, stockConflict: false, nextAt: 0 });
      return true;
    });
  } catch (error) {
    if (owner.valid()) showToast(error.message, 'error');
  }
}

function render(rows) {
  const owner = session();
  const last = localStorage.getItem(owner.key + ':last');
  el('sync-summary').textContent = (navigator.onLine ? 'Online' : 'Sem conexão') +
    ' · Último envio confirmado neste aparelho: ' + (last ? stamp(last) : 'nenhum') +
    (rows.length ? ' · Na fila: ' + rows.length : ' · Nenhuma pendência.');
  const list = el('sync-items');
  list.replaceChildren();
  for (const row of rows) {
    const card = document.createElement('article');
    list.append(card);
    function add(tag, text) {
      const node = document.createElement(tag);
      node.textContent = text;
      card.append(node);
      return node;
    }
    function button(label, handler, online = true) {
      const node = add('button', label);
      node.className = 'btn btn-secondary';
      node.disabled = busy || (online && !navigator.onLine);
      node.onclick = () => { if (owner.valid()) handler(); };
    }
    add('strong', describe(row));
    add('small', stamp(row.createdAt));
    add('p', row.stockConflict ? 'Saldo alterado. Compare antes de aplicar.' :
      row.uncertain ? 'Envio sem confirmação. Verifique se já foi salvo antes de reenviar.' :
      row.status === 409 ? 'Conflito. Confira o saldo ou o registro original.' :
      row.failedPermanently ? 'Revise o registro antes de tentar novamente.' :
      row.nextAt ? 'Tentativa ' + row.attempts + ' · Novo envio a partir de ' + stamp(row.nextAt) :
      busy ? 'Sincronizando…' : 'Aguardando envio');
    if (row.stockConflict) button('Comparar saldo', () => review(row, owner));
    else button('Tentar agora', () => {
      if (row.uncertain && !confirm('O reenvio pode duplicar este registro. Já conferiu e deseja reenviar?')) return;
      run(row.id, (rows, i) => {
        if (JSON.stringify(rows[i]) !== JSON.stringify(row)) return false;
        Object.assign(rows[i], { failedPermanently: false, uncertain: false, nextAt: 0 });
        return true;
      });
    });
    button(row.stockConflict ? 'Manter servidor' : 'Descartar', () => {
      if (confirm('Remover somente esta ação da fila? O servidor não será alterado.'))
        run(row.id, (rows, i) => JSON.stringify(rows[i]) === JSON.stringify(row) && rows.splice(i, 1));
    }, false);
  }
}

for (const id of ['review-adjustment', 'open-sync']) el(id).onclick = event => {
  event.preventDefault();
  if (!activeAccount()) return;
  dialog.showModal();
  refresh();
};
dialog.onclose = () => { if (activeAccount()) route(); };
window.addEventListener('coffee:queue', refresh);
window.addEventListener('coffee:signed-in', refresh);
window.addEventListener('coffee:logout', () => { controller?.abort(); refresh(); });
window.addEventListener('storage', event => {
  if (!event.key || event.key.startsWith('coffee_lab_offline_queue:') || event.key === 'coffee_lab_token') refresh();
});
window.addEventListener('focus', refresh);
window.addEventListener('offline', refresh);
window.addEventListener('online', async () => {
  refresh();
  await run();
  if (activeAccount()) { if (!dialog.open) route(); refreshNotifications({ notify: true }); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('DOMContentLoaded', refresh);
