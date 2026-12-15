import { state, setSession, setUser } from '../shared/state.js';
import { coffeeGrid } from './coffees.js';
import { apiFetch } from '../shared/api.js';
import { photoObserver, clearPhotos } from '../shared/photos.js';
import { updateUserDOM } from './profile.js';
import { route } from '../router.js';
import { updateConnectionStatus } from '../offline/queue.js';
import { resetChat } from './barista.js';

function saveSession(token, user) {
  if (state.token !== token) clearPhotos();
  setSession(token, user);

  if (typeof updateUserDOM === 'function') {
    updateUserDOM();
  }
  checkAuthUI();
  window.dispatchEvent(new Event('coffee:signed-in'));
  if (typeof route === 'function') {
    route();
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === 'coffee_lab_token' && state.token !== localStorage.getItem(event.key)) {
    window.location.reload();
  }
});

function logout() {
  window.dispatchEvent(new Event('coffee:signing-out'));
  setSession(null, null);
  resetChat();
  clearPhotos();
  window.dispatchEvent(new Event('coffee:logout'));
  for (const id of ['recipe-grid','stock-table-body','beverages-list','sensory-logs-list','stock-history-list']) {
    document.getElementById(id)?.replaceChildren();
  }
  document.getElementById('stock-outlook').hidden = true;
  document.getElementById('btn-filter-recipe-fav')?.classList.remove('active');
  document.getElementById('btn-filter-recipe-fav')?.setAttribute('aria-pressed','false');
  const comparison = document.getElementById('tasting-comparison');
  comparison.hidden = true;
  comparison.textContent = '';
  document.getElementById('extractions-timeline')?.replaceChildren();
  for (const id of ['fav-coffee', 'main-metric', 'main-note', 'low-stock', 'recipes-count', 'next-copy', 'next-title', 'onboarding-steps']) {
    document.getElementById('dashboard-' + id)?.replaceChildren();
  }
  photoObserver.disconnect();
  coffeeGrid?.replaceChildren();
  updateUserDOM(null);

  document.getElementById('profile-password-form')?.reset();
  document.getElementById('login-form')?.reset();


  location.hash = '#/dashboard';
  checkAuthUI();
}

async function checkAuthUI() {
  updateConnectionStatus();
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app');

  if (!state.token || (location.hash.startsWith('#/reset-password?') && getHashParams().get('token'))) {
    appScreen?.classList.add('hidden');
    authScreen?.classList.remove('hidden');
    return;
  }

  authScreen?.classList.add('hidden');
  appScreen?.classList.remove('hidden');

  /* Atualiza a interface com dados em cache, se existirem */
  if (state.user && typeof updateUserDOM === 'function') {
    updateUserDOM();
  }

  /* Comportamento Offline */
  if (!navigator.onLine) {
    console.log('[Auth] Offline. Usando sessão local.');
    return;
  }

  /* Comportamento Online: validar sessão atualizada */
  try {
    const checkedToken = state.token;
    const profile = await apiFetch('/api/auth/me');
    if (checkedToken !== state.token) return;
    setUser(profile);

    if (typeof updateUserDOM === 'function') {
      updateUserDOM();
    }
  } catch (error) {
    // Agora só fazemos logout se a culpa for EXATAMENTE do token
    if (error.message === 'Sessão expirada.') {
      console.warn('[Auth] Sessão expirada.');
    } else {
      console.warn('[Auth] Servidor inacessível no momento, mantendo sessão local ativa.');
    }
  }
}

window.addEventListener('coffee:session-expired', logout);

function getHashParams() {
  const hash = window.location.hash || '';
  const [, queryString = ''] = hash.split('?');
  return new URLSearchParams(queryString);
}

export { saveSession, logout, checkAuthUI, getHashParams };
