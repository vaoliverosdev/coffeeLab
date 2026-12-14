import { state } from '../shared/state.js';
import { showToast } from '../shared/ui.js';
import { refreshNotifications } from '../features/notifications.js';
import { apiFetch } from '../shared/api.js';
import { fetchAndRenderStock } from '../features/stock.js';
import { route } from '../router.js';
import { updateConnectionStatus, getOfflineQueueKey, getOfflineQueue, saveOfflineQueue } from './queue.js';

let isSyncingOfflineQueue = false;

document.getElementById('review-adjustment')?.addEventListener('click', async () => {
  if (!navigator.onLine || isSyncingOfflineQueue) {
    return showToast('Aguarde a conexão e o fim da sincronização.', 'info');
  }
  const key = getOfflineQueueKey();
  const action = getOfflineQueue().find((row) => row.stockConflict);
  if (!action) return;
  try {
    const items = await apiFetch('/api/stock');
    if (key !== getOfflineQueueKey() || isSyncingOfflineQueue) return;
    const item = items.find((row) => `/api/stock/${row.id}` === action.endpoint);
    const current = item ? `${item.coffee.name}: ${item.current_quantity} g` : 'Registro indisponível';
    const question = `${current}\nAjuste pendente: ${action.body.current_quantity} g.\n\nDescartar o ajuste pendente e manter o saldo do servidor? Para alterar o saldo, use Ajustar novamente.`;
    if (!confirm(question)) return;
    saveOfflineQueue(getOfflineQueue().filter((row) => row.id !== action.id));
    if (location.hash === '#/stock') fetchAndRenderStock();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

window.addEventListener('online', async () => {
  updateConnectionStatus();
  if (typeof showToast === 'function') {
    showToast('Conexão restabelecida! Sincronizando dados...', 'info');
  }

  // 1. Processa fila de requisições pendentes gravadas offline
  if (typeof processOfflineQueue === 'function') {
    await processOfflineQueue();
  }

  // 2. Re-executa o roteador para recarregar a tela atual com dados novos
  if (typeof route === 'function') {
    route();
  }
  refreshNotifications({ notify: true });
});

window.addEventListener('focus', () => {
  if (navigator.onLine && typeof processOfflineQueue === 'function') {
    processOfflineQueue();
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && navigator.onLine && typeof processOfflineQueue === 'function') {
    processOfflineQueue();
  }
});

setInterval(() => {
  if (
    navigator.onLine &&
    typeof processOfflineQueue === 'function' &&
    getOfflineQueue().some((action) => !action.failedPermanently)
  ) {
    processOfflineQueue();
  }
}, 15000);

window.addEventListener('offline', () => {
  console.log('[Connection] Conexão perdida.');

  updateConnectionStatus();

  if (typeof showToast === 'function') {
    showToast('Você está offline. Algumas ações serão sincronizadas depois.');
  }
});

async function processOfflineQueue() {
  if (isSyncingOfflineQueue || !navigator.onLine || !state.token) return;
  updateConnectionStatus();

  isSyncingOfflineQueue = true;

  try {
    const queueKey = getOfflineQueueKey();
    const queue = getOfflineQueue()
      .slice()
      .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));

    if (queue.length === 0) return;

    console.log(`[Offline] Sincronizando ${queue.length} acao(oes).`);
    const remainingActions = [];
    let syncedCount = 0;

    for (const action of queue) {
      if (queueKey !== getOfflineQueueKey()) return;
      try {
        if (action.failedPermanently) {
          remainingActions.push(action);
          continue;
        }

        let endpoint = action.endpoint || action.url;
        // Queued purchases from older clients already have a stable queue UUID.
        if (action.method === 'POST' && /^\/api\/stock\/\d+\/refill\?/.test(endpoint) &&
            !new URLSearchParams(endpoint.split('?')[1]).has('operation_id') && action.id) {
          endpoint += '&operation_id=' + encodeURIComponent(action.id);
        }
        const headers = action.headers || {};

        if (state.token && !headers.Authorization) {
          headers.Authorization = `Bearer ${state.token}`;
        }

        if (action.body !== null && action.body !== undefined && !headers['Content-Type']) {
          headers['Content-Type'] = 'application/json';
        }

        const adjustment =
          action.method === 'PUT' &&
          /^\/api\/stock\/\d+$/.test(endpoint) &&
          action.body?.current_quantity != null;
        if (adjustment) {
          const version = action.body.expected_updated_at || action.baseUpdatedAt;
          if (!version) {
            remainingActions.push({ ...action, failedPermanently: true, stockConflict: true });
            continue;
          }
          action.body.expected_updated_at = version;
        }

        const response = await fetch(endpoint, {
          method: action.method,
          headers,
          body: action.body !== null && action.body !== undefined ? JSON.stringify(action.body) : undefined,
        });

        if (response.ok) {
          console.log('[Offline] Sincronizado com sucesso:', endpoint);
          syncedCount++;
          continue;
        }

        if (adjustment && response.status === 409) {
          remainingActions.push({ ...action, failedPermanently: true, stockConflict: true });
          continue;
        }

        if (response.status === 401) {
          remainingActions.push(...queue.slice(queue.indexOf(action)));
          showToast('Entre novamente para concluir a sincronização.', 'info');
          break;
        }
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
          remainingActions.push(action);
          continue;
        }

        const errorBody = await response.text().catch(() => '');
        remainingActions.push({
          ...action,
          failedPermanently: true,
          lastError: `Erro permanente ${response.status}: ${errorBody || response.statusText}`,
        });
        showToast('Uma acao offline nao pode ser sincronizada e foi mantida na fila.', 'error');
      } catch (error) {
        console.error('[Offline] Erro de rede durante a sincronizacao:', error);
        remainingActions.push(action);
      }
    }

    if (queueKey !== getOfflineQueueKey()) return;
    const processed = new Set(queue.map((action) => action.id));
    const added = getOfflineQueue().filter((action) => !processed.has(action.id));
    saveOfflineQueue([...remainingActions, ...added]);

    if (remainingActions.length === 0 && syncedCount > 0) {
      showToast('Dados offline sincronizados com sucesso!', 'success');
    } else if (syncedCount > 0) {
      showToast(
        `${syncedCount} acao(oes) sincronizada(s). ${remainingActions.length} ainda precisam de atencao.`,
        'info',
      );
    }

    if (syncedCount > 0 && typeof route === 'function') {
      route();
    }
  } finally {
    if (typeof updateConnectionStatus === 'function') {
      updateConnectionStatus();
    }

    isSyncingOfflineQueue = false;
  }
}
