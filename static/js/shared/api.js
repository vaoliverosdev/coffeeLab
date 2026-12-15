import { state } from './state.js';
import { showToast, formatApiDetail, retryHint } from './ui.js';
import {
  shouldSkipOfflineQueue,
  getStockBaseUpdatedAt,
  saveOfflineCache,
  getOfflineCache,
} from '../offline/cache.js';
import { addToOfflineQueue } from '../offline/queue.js';

async function apiFetch(endpoint, options = {}) {
  options.headers = options.headers || {};

  // Busca no state OU no localStorage correto.
  const token = state.token || localStorage.getItem('coffee_lab_token');

  const checkSession = () => {
    if (token !== (state.token || localStorage.getItem('coffee_lab_token'))) {
      throw new Error('A conta mudou. Abra a tela novamente.');
    }
  };

  if (token) {
    options.headers.Authorization = `Bearer ${token}`;
  }

  const method = (options.method || 'GET').toUpperCase();

  if (['/api/auth/login','/api/auth/google','/api/auth/me/password'].includes(endpoint)) {
    options.headers['X-Coffee-Session'] = 'browser';
  }
  const isGet = method === 'GET';
  const startedOnline = navigator.onLine;

  /*
   * Serialização automática de objetos.
   */
  if (!(options.body instanceof FormData) && typeof options.body === 'object' && options.body !== null) {
    options.headers['Content-Type'] = 'application/json';

    options.body = JSON.stringify(options.body);
  }

  /*
   * ======================================
   * GET OFFLINE
   * ======================================
   *
   * Antes de tentar a rede, verificamos
   * se já sabemos que estamos offline.
   */
  if (isGet && !navigator.onLine) {
    const cachedData = options.cache === 'no-store' ? null : await getOfflineCache(endpoint);

    if (cachedData !== null && cachedData !== undefined) {
      console.log('[Offline] Usando cache:', endpoint);

      checkSession();
      return cachedData;
    }

    console.warn('[Offline] Nenhum cache disponível:', endpoint);

    throw new Error('OFFLINE_NO_CACHE');
  }

  try {
    // Keep cache and queue keys stable across versions, even for pre-upgrade drafts.
    const url = isGet && /^\/api\/(dashboard|stock|extractions)(?:[/?]|$)/.test(endpoint)
      ? endpoint.replace('/api/', '/api/v1/') : endpoint;
    const response = await fetch(url, options);
    checkSession();

    /*
     * A única situação que invalida
     * a sessão é um 401 real.
     */
    if (response.status === 401 && token && endpoint !== '/api/auth/login') {
      // A late response from an old session must not clear a renewed login.
      if (state.token === token && localStorage.getItem('coffee_lab_token') === token)
        window.dispatchEvent(new Event('coffee:session-expired'));

      throw new Error('Sessão expirada.');
    }

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));

      throw new Error(
        (response.status === 429
          ? formatApiDetail(errData.detail) + retryHint(response)
          : formatApiDetail(errData.detail)) || 'Erro na requisição.',
      );
    }

    /*
     * 204 não possui corpo.
     */
    if (response.status === 204) {
      return null;
    }

    const data = await response.json();
    checkSession();

    /*
     * ==================================
     * SALVAR GETS NO CACHE
     * ==================================
     */
    if (isGet && options.cache !== 'no-store') {
      await saveOfflineCache(endpoint, data);
      checkSession();
    }

    return data;
  } catch (error) {
    checkSession();
    /*
     * Erro de sessão:
     * nunca tratar como offline.
     */
    if (error.message === 'Sessão expirada.') {
      throw error;
    }

    /*
     * Detectar falha de rede.
     */
    const isNetworkError =
      error.name === 'TypeError' || error.message.includes('Failed to fetch') || !navigator.onLine;

    if (isNetworkError) {
      /*
       * ==================================
       * ESCRITAS OFFLINE
       * ==================================
       */
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        if (shouldSkipOfflineQueue(endpoint, method, options.body)) {
          throw new Error(
            endpoint.startsWith('/api/ai/')
              ? 'Barista IA indisponivel offline.'
              : 'Esta acao precisa de conexao com a internet.',
          );
        }

        let body = options.body;

        if (typeof body === 'string') {
          try {
            body = JSON.parse(body);
          } catch {
            // Mantém string
          }
        }

        const baseUpdatedAt = await getStockBaseUpdatedAt(endpoint);
        checkSession();
        const queuedAction = await addToOfflineQueue({
          endpoint,
          method,
          body,
          baseUpdatedAt,
          uncertain: startedOnline && method === 'POST' && !(endpoint === '/api/extractions' && body?.operation_id) && !/^\/api\/stock\/\d+\/refill\?/.test(endpoint),
        });

        checkSession();
        showToast(
          queuedAction.uncertain ? 'Envio sem confirmação. Revise em Sincronização antes de reenviar.' :
          endpoint === '/api/extractions'
            ? 'Preparo salvo neste aparelho. Sincronização pendente.'
            : 'Sem conexão. A ação foi salva e será sincronizada depois.',
        );

        return {
          offlineQueued: true,
          queueId: queuedAction?.id || null,
        };
      }

      /*
       * ==================================
       * GET OFFLINE
       * ==================================
       */
      if (isGet) {
        const cachedData = options.cache === 'no-store' ? null : await getOfflineCache(endpoint);

        if (cachedData !== null && cachedData !== undefined) {
          console.log('[Offline] Usando cache após falha de rede:', endpoint);

          checkSession();
          return cachedData;
        }

        throw new Error('OFFLINE_NO_CACHE');
      }
    }

    throw error;
  }
}

export { apiFetch };
