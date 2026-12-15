import { state } from '../shared/state.js';
import { getCurrentUserCacheKey } from './cache.js';

function updateConnectionStatus() {
  const queue = activeAccount() ? getOfflineQueue() : [];
  const conflict = queue.some((action) => action.stockConflict);
  const failed = queue.filter((action) => action.failedPermanently).length;
  const pending = queue.length - failed;
  const messages = [];
  if (!navigator.onLine) messages.push('Sem conexão.');
  if (conflict) messages.push('O saldo mudou. Revise o ajuste.');
  if (failed && !conflict) messages.push(`Falhas de sincronização: ${failed}.`);
  if (pending) messages.push(`Pendentes: ${pending}.`);
  document.getElementById('offline-indicator-text').textContent = messages.join(' ');
  document.getElementById('review-adjustment')?.classList.toggle('hidden', !queue.length);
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

    } else {
      localStorage.setItem(getOfflineQueueKey(), JSON.stringify(queue));
    }

    updateConnectionStatus();
    window.dispatchEvent(new Event('coffee:queue'));
  } catch (error) {
    console.error('[Offline] Erro ao salvar fila:', error);
    throw new Error('Não foi possível salvar a fila neste aparelho. Verifique o espaço disponível.');
  }
}

function activeAccount() {
  return !!state.token && state.token === localStorage.getItem('coffee_lab_token') &&
    getCurrentUserCacheKey() !== 'anonymous';
}

// On older browsers, serialize short read/modify/write sections using an
// exclusive IndexedDB transaction. Never hold the transaction across fetch.
function atomic(key, task) {
  if (navigator.locks) return navigator.locks.request(key + ':write', task);
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('coffee_lab_queue_mutex', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('gate');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('gate', 'readwrite');
      tx.onabort = () => reject(tx.error);
      tx.objectStore('gate').get(key).onsuccess = () => {
        try { resolve(task()); } catch (err) { reject(err); }
      };
      db.close();
    };
  });
}

function session() {
  const key = getOfflineQueueKey();
  const token = state.token;
  return { key, token, valid: () => activeAccount() && token === state.token && key === getOfflineQueueKey() };
}

function mutate(owner, change) {
  return atomic(owner.key, () => {
    if (!owner.valid()) throw new Error('A conta mudou. Abra a tela novamente.');
    const raw = localStorage.getItem(owner.key);
    const rows = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(rows)) throw new Error('Fila inválida. Dados preservados.');
    const result = change(rows);
    if (result) saveOfflineQueue(rows);
    return result;
  });
}

async function addToOfflineQueue(action) {
  return mutate(session(), rows => {
    const { endpoint, method, body = null, baseUpdatedAt = null } = action;
    const entry = { id: crypto.randomUUID(), createdAt: new Date().toISOString(),
      endpoint, method, body, baseUpdatedAt, uncertain: !!action.uncertain, failedPermanently: !!action.uncertain };
    rows.push(entry);
    return entry;
  });
}

async function exclusive(owner, task) {
  if (navigator.locks) {
    return navigator.locks.request(owner.key + ':sync', { ifAvailable: true },
      lock => lock && owner.valid() ? task(owner.valid) : false);
  }
  const name = owner.key + ':lease';
  const id = crypto.randomUUID();
  const read = () => JSON.parse(localStorage.getItem(name) || '{}');
  const renew = () => atomic(owner.key, () => {
    const lease = read();
    if (!owner.valid() || (lease.id !== id && lease.until > Date.now())) return false;
    localStorage.setItem(name, JSON.stringify({ id, until: Date.now() + 60000 }));
    return true;
  });
  if (!await renew()) return false;
  const timer = setInterval(() => renew().catch(() => {}), 15000);
  try {
    return await task(() => owner.valid() && read().id === id && read().until > Date.now());
  } finally {
    clearInterval(timer);
    await atomic(owner.key, () => {
      if (read().id === id) localStorage.removeItem(name);
    });
  }
}

export { updateConnectionStatus, getOfflineQueueKey, getOfflineQueue, saveOfflineQueue,
  addToOfflineQueue, activeAccount, session, mutate, exclusive };
