import { state } from '../shared/state.js';

const OFFLINE_DB_NAME = 'coffee_lab_offline';

const OFFLINE_DB_VERSION = 1;

const OFFLINE_STORE = 'api_cache';

let offlineDBPromise = null;

function getTokenPayload() {
  const token = state.token || localStorage.getItem('coffee_lab_token');
  if (!token || !token.includes('.')) return null;

  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch (error) {
    console.warn('[Offline] Nao foi possivel ler o payload do token:', error);
    return null;
  }
}

function getCurrentUserCacheKey() {
  const tokenPayload = getTokenPayload();
  const userKey = state.user?.id || state.user?.email || tokenPayload?.sub || 'anonymous';

  return String(userKey).toLowerCase();
}

function getOfflineCacheKey(endpoint) {
  return `${getCurrentUserCacheKey()}::${endpoint}`;
}

function shouldSkipOfflineQueue(endpoint, method, body) {
  const normalizedEndpoint = String(endpoint || '');

  if (method === 'GET') return true;
  if (normalizedEndpoint.startsWith('/api/cold') && method !== 'PUT') return true;
  if (normalizedEndpoint.startsWith('/api/community/')) return true;
  if (normalizedEndpoint.startsWith('/api/studio/')) return true;
  if (normalizedEndpoint.startsWith('/api/history/')) return true;
  if (normalizedEndpoint.startsWith('/api/ai/')) return true;
  if (normalizedEndpoint.startsWith('/api/auth/') && normalizedEndpoint !== '/api/auth/me') return true;
  if (body instanceof FormData) return true;

  return false;
}

async function getStockBaseUpdatedAt(endpoint) {
  const match = String(endpoint || '').match(/^\/api\/stock\/(\d+)/);
  if (!match) return null;

  const cachedStock = await getOfflineCache('/api/stock');
  if (!Array.isArray(cachedStock)) return null;

  const stockItem = cachedStock.find((item) => String(item.id) === match[1]);
  return stockItem?.updated_at || null;
}

function openOfflineDB() {
  if (offlineDBPromise) {
    return offlineDBPromise;
  }

  offlineDBPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);

    request.onerror = () => {
      console.error('[Offline] Erro ao abrir IndexedDB:', request.error);

      reject(request.error);
    };

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE, {
          keyPath: 'key',
        });
      }
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => {
        db.close();
      };

      resolve(db);
    };
  });

  return offlineDBPromise;
}

async function saveOfflineCache(endpoint, data) {
  const owner = getCurrentUserCacheKey();
  if (!state.token || owner === 'anonymous' || localStorage.getItem('coffee_lab_token') !== state.token) return;
  try {
    const cacheKey = getOfflineCacheKey(endpoint);
    const db = await openOfflineDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORE, 'readwrite');

      const store = transaction.objectStore(OFFLINE_STORE);


      store.put({
        key: cacheKey,
        endpoint,
        owner,
        data,
        updatedAt: new Date().toISOString(),
      });

      transaction.oncomplete = () => {
        console.log('[Offline] Cache salvo:', cacheKey);

        resolve();
      };

      transaction.onerror = () => {
        console.error('[Offline] Erro ao salvar cache:', transaction.error);

        reject(transaction.error);
      };
    });
  } catch (error) {
    console.error('[Offline] Falha ao salvar dados:', error);
  }
}

async function getOfflineCache(endpoint, withDate = false) {
  const owner = getCurrentUserCacheKey();
  if (!state.token || owner === 'anonymous' || localStorage.getItem('coffee_lab_token') !== state.token) return null;
  try {
    const cacheKey = getOfflineCacheKey(endpoint);
    const db = await openOfflineDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORE, 'readonly');

      const store = transaction.objectStore(OFFLINE_STORE);

      const request = store.get(cacheKey);

      request.onsuccess = () => {
        const result = request.result;

        if (!result || result.owner !== owner || owner !== getCurrentUserCacheKey() || !state.token || localStorage.getItem('coffee_lab_token') !== state.token) {
          resolve(null);
          return;
        }

        console.log('[Offline] Cache encontrado:', cacheKey);

        resolve(withDate ? {data:result.data, updatedAt:result.updatedAt} : result.data);
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  } catch (error) {
    console.error('[Offline] Falha ao ler cache:', error);

    return null;
  }
}

export {
  getCurrentUserCacheKey,
  shouldSkipOfflineQueue,
  getStockBaseUpdatedAt,
  saveOfflineCache,
  getOfflineCache,
};


export async function removeAccountCache(owner) {
  const db = await openOfflineDB();
  return new Promise((resolve,reject) => {
    const tx = db.transaction(OFFLINE_STORE,'readwrite');
    const request = tx.objectStore(OFFLINE_STORE).openCursor();
    request.onsuccess = () => {
      const row = request.result;
      if (!row) return;
      if (row.value.owner === owner) row.delete();
      row.continue();
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
