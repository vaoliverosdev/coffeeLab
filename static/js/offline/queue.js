import { getCurrentUserCacheKey } from './cache.js';

function updateConnectionStatus() {
  const queue = getOfflineQueue();
  const conflict = queue.some((action) => action.stockConflict);
  const failed = queue.filter((action) => action.failedPermanently).length;
  const pending = queue.length - failed;
  const messages = [];
  if (!navigator.onLine) messages.push('Sem conexão.');
  if (conflict) messages.push('O saldo mudou. Revise o ajuste.');
  if (failed && !conflict) messages.push(`Falhas de sincronização: ${failed}.`);
  if (pending) messages.push(`Pendentes: ${pending}.`);
  document.getElementById('offline-indicator-text').textContent = messages.join(' ');
  document.getElementById('review-adjustment')?.classList.toggle('hidden', !conflict);
  document.getElementById('offline-indicator').classList.toggle('hidden', !messages.length);
}

const OFFLINE_QUEUE_KEY = 'coffee_lab_offline_queue';

function getOfflineQueueKey() {
  return `${OFFLINE_QUEUE_KEY}:${getCurrentUserCacheKey()}`;
}

function getOfflineQueue() {
  try {
    const queue = JSON.parse(localStorage.getItem(getOfflineQueueKey()) || '[]');

    return Array.isArray(queue) ? queue : [];
  } catch (error) {
    console.error('[Offline] Erro ao ler fila:', error);

    return [];
  }
}

function saveOfflineQueue(queue) {
  try {
    if (!queue || queue.length === 0) {
      localStorage.removeItem(getOfflineQueueKey());
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(getOfflineQueueKey(), JSON.stringify(queue));
    }

    updateConnectionStatus();
  } catch (error) {
    console.error('[Offline] Erro ao salvar fila:', error);
    throw new Error('Não foi possível salvar a fila neste aparelho. Verifique o espaço disponível.');
  }
}

async function addToOfflineQueue(action) {
  try {
    const queue = getOfflineQueue();

    const newAction = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      endpoint: action.endpoint,
      method: action.method,
      body: action.body ?? null,
      baseUpdatedAt: action.baseUpdatedAt || null,
      failedPermanently: false,
      lastError: null,
    };

    queue.push(newAction);

    saveOfflineQueue(queue);

    console.log('[Offline] Ação adicionada:', newAction);

    return newAction;
  } catch (error) {
    console.error('[Offline] Erro ao adicionar ação:', error);

    throw error;
  }
}

export { updateConnectionStatus, getOfflineQueueKey, getOfflineQueue, saveOfflineQueue, addToOfflineQueue };
