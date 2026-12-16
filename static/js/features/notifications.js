import { brewDay } from '../shared/ui.js';
import { state } from '../shared/state.js';
import { showToast, escapeHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

const NOTIFICATION_SETTINGS_KEY = 'coffee_lab_notification_settings';

const NOTIFICATION_DISMISSED_KEY = 'coffee_lab_notifications_dismissed';

const NOTIFICATION_SENT_KEY = 'coffee_lab_notifications_sent';

let refreshId = 0;
let latestNotifications = [];
const scoped = (key) => key + ':' + (state.user?.id || state.user?.email || 'guest');
const byId = (id) => document.getElementById(id);
const social = (item) => ['like', 'comment', 'follow'].includes(item.type);
let filter = 0;
let activeSubscription = null;
const pushUrl = '/api/community/push';
const pushButton = byId('push-switch');
function saveDevice(sub, enabled = true) {
  const settings = getNotificationSettings();
  return apiFetch(pushUrl, {
    method: 'PUT',
    cache: 'no-store',
    keepalive: true,
    body: {
      endpoint: sub.endpoint,
      enabled,
      followers: settings.follow,
      interactions: settings.interaction,
    },
  });
}
async function checkPush() {
  const token = state.token;
  if (!token) return;
  pushButton.disabled = true;
  pushButton.textContent = 'Push indisponível neste navegador';
  if (!('PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (token !== state.token) return;
    if (sub) {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
      const key = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
      const config = await apiFetch(pushUrl, { cache: 'no-store' });
      if (token !== state.token) return;
      activeSubscription = config.devices.includes(key) ? sub : null;
    } else activeSubscription = null;
    pushButton.textContent = activeSubscription
      ? 'Desativar push do Coffee Lab'
      : 'Ativar push do Coffee Lab';
    pushButton.disabled = false;
  } catch {
    pushButton.textContent = 'Não foi possível verificar o push';
  }
}
pushButton.onclick = async () => {
  const token = state.token;
  pushButton.disabled = true;
  try {
    if (activeSubscription) {
      await saveDevice(activeSubscription, false);
      await activeSubscription.unsubscribe();
      activeSubscription = null;
    } else {
      if ((await Notification.requestPermission()) !== 'granted')
        throw Error('Permita notificações no navegador.');
      const reg = await navigator.serviceWorker.ready;
      const config = await apiFetch(pushUrl, { cache: 'no-store' });
      if (token !== state.token) return;
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const key = atob(config.key.replace(/-/g, '+').replace(/_/g, '/'));
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(key, (c) => c.charCodeAt(0)),
      });
      if (token !== state.token) {
        await sub.unsubscribe();
        return;
      }
      try {
        await saveDevice(sub);
      } catch (e) {
        await sub.unsubscribe();
        throw e;
      }
      activeSubscription = sub;
    }
  } catch (e) {
    showToast(e.message || 'Push indisponível', 'error');
  } finally {
    checkPush();
  }
};
window.addEventListener('coffee:signing-out', () => {
  if (activeSubscription) {
    saveDevice(activeSubscription, false).catch(() => {});
    activeSubscription.unsubscribe().catch(() => {});
    activeSubscription = null;
  }
});
function startInbox() {
  updateNotificationSettingsUI();
  checkPush();
  refreshNotifications();
}
window.addEventListener('coffee:signed-in', startInbox);
function center(items, read) {
  const list = byId('inbox-list');
  const selected = items.filter((item) =>
    filter === 1 ? !read.has(item.id) : filter === 2 ? social(item) : true,
  );
  list.innerHTML =
    selected
      .map(
        (item) =>
          `<a class="${read.has(item.id) ? '' : 'unread'}" href="${escapeHTML(item.action_url || '#/dashboard')}" data-notification-id="${escapeHTML(item.id)}"><small>${read.has(item.id) ? 'Lida' : 'Nova'}</small><strong>${escapeHTML(item.title)}</strong><p>${escapeHTML(item.message)}</p></a>`,
      )
      .join('') || '<p>Nenhum aviso nesta seleção.</p>';
}
byId('inbox-tabs').onclick = (e) => {
  if (e.target.tagName !== 'BUTTON') return;
  filter = [...e.currentTarget.children].indexOf(e.target);
  [...e.currentTarget.children].forEach((b, i) => b.setAttribute('aria-pressed', String(filter === i)));
  renderNotifications();
};
byId('read-all').onclick = () => byId('notifications-mark-read').click();
byId('open-inbox').onclick = () => byId('notifications-panel').classList.add('hidden');
byId('inbox-list').onclick = (e) => {
  const item = e.target.closest('[data-notification-id]');
  if (!item) return;
  saveStoredIdList(NOTIFICATION_DISMISSED_KEY, [
    ...getStoredIdList(NOTIFICATION_DISMISSED_KEY),
    item.dataset.notificationId,
  ]);
  renderNotifications();
};

window.addEventListener('coffee:moderated', () => refreshNotifications());
window.addEventListener('coffee:consumed', () => refreshNotifications({ notify: true }));
window.addEventListener('coffee:logout', () => {
  refreshId++;
  latestNotifications = [];
  byId('inbox-tabs').firstElementChild.click();
  byId('inbox-prefs').open = false;
  byId('notifications-panel').classList.add('hidden');
  byId('notifications-toggle').setAttribute('aria-expanded', 'false');
});

function getNotificationSettings() {
  const defaults = {
    coffeeTimeEnabled: true,
    coffeeTime: '09:00',
    follow: true,
    interaction: true,
    challenge: true,
    stockEnabled: true,
    achievementsEnabled: true,
    recipesEnabled: true,
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(scoped(NOTIFICATION_SETTINGS_KEY)) || '{}') };
  } catch {
    return defaults;
  }
}

function saveNotificationSettings(settings) {
  localStorage.setItem(scoped(NOTIFICATION_SETTINGS_KEY), JSON.stringify(settings));
}

function getStoredIdList(key) {
  try {
    return JSON.parse(localStorage.getItem(scoped(key)) || '[]');
  } catch {
    return [];
  }
}

function saveStoredIdList(key, values) {
  localStorage.setItem(scoped(key), JSON.stringify([...new Set(values)].slice(-250)));
}

function isNotificationAllowedBySettings(item, settings) {
  if (item.type === 'follow') return settings.follow;
  if (social(item)) return settings.interaction;
  if (item.type === 'challenge') return settings.challenge;
  if (item.type === 'coffee_time') return settings.coffeeTimeEnabled;
  if (['stock_low', 'stock_critical', 'stock_forecast'].includes(item.type)) return settings.stockEnabled;
  if (item.type === 'achievement') return settings.achievementsEnabled;
  if (item.type === 'new_recipe') return settings.recipesEnabled;
  return true;
}

function buildCoffeeTimeNotification(settings) {
  if (!settings.coffeeTimeEnabled) return null;
  const now = new Date();
  const todayKey = brewDay(now);
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (currentTime !== settings.coffeeTime) return null;
  return {
    id: `coffee-time-${todayKey}-${settings.coffeeTime}`,
    type: 'coffee_time',
    title: 'Hora do café',
    message: 'Seu ritual diário está chamando. Escolha uma receita e prepare com calma.',
    severity: 'info',
    created_at: now.toISOString(),
    action_url: '#/recipes',
  };
}

function updateNotificationSettingsUI() {
  const settings = getNotificationSettings();
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  const permissionLabel = document.getElementById('notification-permission-label');
  const enableBtn = document.getElementById('enable-notifications-btn');
  const coffeeTimeEnabled = document.getElementById('notify-coffee-time-enabled');
  const coffeeTime = document.getElementById('notify-coffee-time');
  const stockEnabled = document.getElementById('notify-stock-enabled');
  const achievementsEnabled = document.getElementById('notify-achievements-enabled');
  const recipesEnabled = document.getElementById('notify-recipes-enabled');

  for (const key of ['follow', 'interaction', 'challenge']) byId('notify-' + key).checked = settings[key];
  if (permissionLabel) {
    permissionLabel.innerText =
      permission === 'granted'
        ? 'Notificações do navegador ativas'
        : permission === 'denied'
          ? 'Permissão bloqueada no navegador'
          : 'Clique para ativar alertas do navegador';
  }
  if (enableBtn) {
    enableBtn.innerText = permission === 'granted' ? 'Notificações ativas' : 'Ativar notificações';
    enableBtn.disabled = permission === 'granted' || permission === 'unsupported';
  }
  if (coffeeTimeEnabled) coffeeTimeEnabled.checked = settings.coffeeTimeEnabled;
  if (coffeeTime) coffeeTime.value = settings.coffeeTime;
  if (stockEnabled) stockEnabled.checked = settings.stockEnabled;
  if (achievementsEnabled) achievementsEnabled.checked = settings.achievementsEnabled;
  if (recipesEnabled) recipesEnabled.checked = settings.recipesEnabled;
}

function renderNotifications() {
  const settings = getNotificationSettings();
  const dismissed = new Set(getStoredIdList(NOTIFICATION_DISMISSED_KEY));
  center(
    latestNotifications.filter((item) => isNotificationAllowedBySettings(item, settings)),
    dismissed,
  );
  const visible = latestNotifications
    .filter((item) => isNotificationAllowedBySettings(item, settings))
    .filter((item) => !dismissed.has(item.id));
  const badge = document.getElementById('notification-badge');
  const list = document.getElementById('notifications-list');

  if (badge) {
    badge.innerText = String(Math.min(visible.length, 99));
    badge.classList.toggle('hidden', visible.length === 0);
  }
  if (!list) return;
  if (visible.length === 0) {
    list.innerHTML = '<div class="notification-empty">Nenhuma notificação por enquanto.</div>';
    return;
  }
  list.innerHTML = visible
    .map(
      (item) => `
                <a class="notification-item ${escapeHTML(item.severity || 'info')}" href="${escapeHTML(item.action_url || '#/dashboard')}" data-notification-id="${escapeHTML(item.id)}">
                    <strong>${escapeHTML(item.title)}</strong>
                    <p>${escapeHTML(item.message)}</p>
                </a>
            `,
    )
    .join('');
}

async function showNativeNotification(item) {
  const token = state.token;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const sent = getStoredIdList(NOTIFICATION_SENT_KEY);
  if (sent.includes(item.id)) return;

  const options = {
    body: item.message,
    icon: '/static/icons/coffee-bean-192.png',
    badge: '/static/icons/coffee-bean-192.png',
    data: { action_url: item.action_url || '#/dashboard' },
  };
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      if (token !== state.token) return;
      await registration.showNotification(item.title, options);
    } else {
      new Notification(item.title, options);
    }
    sent.push(item.id);
    saveStoredIdList(NOTIFICATION_SENT_KEY, sent);
  } catch (error) {
    console.warn('[Notifications] Falha ao exibir notificação nativa:', error);
  }
}

async function refreshNotifications({ notify = false } = {}) {
  if (!state.token) return;
  const settings = getNotificationSettings();
  const items = [];
  const requestId = ++refreshId;
  const token = state.token;

  try {
    const remoteItems = await apiFetch('/api/notifications', { cache: 'no-store' });
    if (Array.isArray(remoteItems)) items.push(...remoteItems);
  } catch (error) {
    console.warn('[Notifications] Não foi possível carregar alertas remotos:', error.message);
  }

  if (token !== state.token || requestId !== refreshId) return;
  const coffeeTimeItem = buildCoffeeTimeNotification(settings);
  if (coffeeTimeItem) items.unshift(coffeeTimeItem);

  latestNotifications = items;
  renderNotifications();

  if (notify) {
    const dismissed = new Set(getStoredIdList(NOTIFICATION_DISMISSED_KEY));
    for (const item of items) {
      if (token !== state.token) return;
      if (item.type === 'moderation' || item.type === 'cold' || social(item)) continue;
      if (!dismissed.has(item.id) && isNotificationAllowedBySettings(item, settings)) {
        await showNativeNotification(item);
      }
    }
  }
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    showToast('Este navegador não oferece suporte a notificações.', 'error');
    return;
  }
  const permission = await Notification.requestPermission();
  updateNotificationSettingsUI();
  showToast(
    permission === 'granted' ? 'Notificações ativadas.' : 'Permissão de notificações não concedida.',
    permission === 'granted' ? 'success' : 'error',
  );
  if (permission === 'granted') refreshNotifications({ notify: true });
}

function initNotificationSystem() {
  updateNotificationSettingsUI();
  const panel = document.getElementById('notifications-panel');
  const toggle = document.getElementById('notifications-toggle');
  const markRead = document.getElementById('notifications-mark-read');
  const enableBtn = document.getElementById('enable-notifications-btn');

  function fitPanel() {
    if (!panel || panel.classList.contains('hidden')) return;
    panel.style.right = '0px';
    const box = panel.getBoundingClientRect();
    const gutter = 12;
    const left = Math.max(gutter, Math.min(box.left, document.documentElement.clientWidth - box.width - gutter));
    panel.style.right = (box.left - left) + 'px';
    panel.style.maxHeight = Math.max(0, Math.min(500, window.innerHeight - box.top - gutter)) + 'px';
  }
  window.addEventListener('resize', fitPanel);
  function dismissPanel(){
    panel?.classList.add('hidden');
    toggle?.setAttribute('aria-expanded','false');
  }
  window.addEventListener('hashchange',dismissPanel);
  window.addEventListener('coffee:logout',dismissPanel);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && !event.defaultPrevented && panel && !panel.classList.contains('hidden')){
      event.preventDefault();
      dismissPanel();
      toggle?.focus();
    }
  });
  document.addEventListener('focusin',event=>{
    if(!event.target.closest('.notification-wrapper')) dismissPanel();
  });
  toggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    panel?.classList.toggle('hidden');
    fitPanel();
    toggle.setAttribute('aria-expanded', String(!panel?.classList.contains('hidden')));
    refreshNotifications();
  });
  document.addEventListener('click', (event) => {
    if (!panel || panel.classList.contains('hidden')) return;
    if (!event.target.closest('.notification-wrapper')) {
      panel.classList.add('hidden');
      toggle?.setAttribute('aria-expanded', 'false');
    }
  });
  document.getElementById('notifications-list')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-notification-id]');
    if (!item) return;
    const dismissed = getStoredIdList(NOTIFICATION_DISMISSED_KEY);
    dismissed.push(item.dataset.notificationId);
    saveStoredIdList(NOTIFICATION_DISMISSED_KEY, dismissed);
    panel?.classList.add('hidden');
    toggle?.setAttribute('aria-expanded', 'false');
    renderNotifications();
  });
  markRead?.addEventListener('click', () => {
    const dismissed = getStoredIdList(NOTIFICATION_DISMISSED_KEY);
    latestNotifications.forEach((item) => dismissed.push(item.id));
    saveStoredIdList(NOTIFICATION_DISMISSED_KEY, dismissed);
    renderNotifications();
  });
  enableBtn?.addEventListener('click', requestNotificationPermission);

  const bindSetting = (id, key) => {
    const el = document.getElementById(id);
    el?.addEventListener('change', () => {
      const settings = getNotificationSettings();
      settings[key] = el.type === 'checkbox' ? el.checked : el.value;
      saveNotificationSettings(settings);
      if (activeSubscription && ['follow', 'interaction'].includes(key))
        saveDevice(activeSubscription).catch(() =>
          showToast('Não foi possível atualizar o push.', 'error'),
        );
      updateNotificationSettingsUI();
      refreshNotifications();
    });
  };
  bindSetting('notify-coffee-time-enabled', 'coffeeTimeEnabled');
  bindSetting('notify-coffee-time', 'coffeeTime');
  for (const key of ['follow', 'interaction', 'challenge']) bindSetting('notify-' + key, key);
  checkPush();
  bindSetting('notify-stock-enabled', 'stockEnabled');
  bindSetting('notify-achievements-enabled', 'achievementsEnabled');
  bindSetting('notify-recipes-enabled', 'recipesEnabled');

  refreshNotifications({ notify: true });
  setInterval(() => refreshNotifications({ notify: true }), 60000);
}

export { refreshNotifications, initNotificationSystem };
