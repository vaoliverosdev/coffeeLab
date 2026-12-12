import { initShareStoryEditor } from './features/share.js';
import { initNotificationSystem } from './features/notifications.js';
import { checkAuthUI } from './features/session.js';
import { handleAuthLinksFromUrl, initGoogleLogin } from './features/auth.js';
import { route } from './router.js';
import './features/theme.js';
import './features/guided.js';
import './offline/offline.js';
import './offline/pwa.js';

window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#/reset-password?')) handleAuthLinksFromUrl();
  else route();
});

document.addEventListener('DOMContentLoaded', () => {
  checkAuthUI();
  handleAuthLinksFromUrl();
  initGoogleLogin();
  initNotificationSystem();
  initShareStoryEditor();
  const appShell = document.getElementById('app');
  const appMenuToggle = document.getElementById('app-menu-toggle');
  const detectsMobileLayout = () =>
    window.matchMedia('(max-width: 1024px)').matches ||
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.innerWidth || 9999, window.screen?.width || 9999) <= 820;

  const isMobileLayout = () =>
    document.documentElement.classList.contains('coffee-lab-mobile') || detectsMobileLayout();

  function syncMobileLayoutClass() {
    document.documentElement.classList.toggle('coffee-lab-mobile', detectsMobileLayout());
  }

  const sidebar = document.getElementById('app-sidebar');
  const close = document.getElementById('menu-close');
  const shade = document.getElementById('menu-shade');
  function syncMenu() {
    syncMobileLayoutClass();
    const mobile = isMobileLayout();
    appShell.classList.remove(mobile ? 'app-sidebar-hidden' : 'mobile-sidebar-open');
    const open = mobile && appShell.classList.contains('mobile-sidebar-open');
    sidebar.inert = mobile ? !open : appShell.classList.contains('app-sidebar-hidden');
    appMenuToggle.setAttribute('aria-expanded', String(!sidebar.inert));
    document.querySelector('#main').inert = open;
    document.querySelector('.quick-nav').inert = open;
    document.querySelector('.topbar').inert = open;
  }

  function dismiss() {
    if (!appShell.classList.contains('mobile-sidebar-open')) return;
    appShell.classList.remove('mobile-sidebar-open');
    syncMenu();
    appMenuToggle.focus();
  }

  syncMenu();
  close.addEventListener('click', dismiss);
  shade.addEventListener('click', dismiss);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') dismiss();
  });
  appMenuToggle.addEventListener('click', () => {
    appShell.classList.toggle(isMobileLayout() ? 'mobile-sidebar-open' : 'app-sidebar-hidden');
    syncMenu();
    if (isMobileLayout()) close.focus();
  });
  window.addEventListener('hashchange', handleAuthLinksFromUrl);
  window.addEventListener('hashchange', dismiss);
  window.addEventListener('resize', syncMenu);
  sidebar.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', dismiss));
  route();
});
