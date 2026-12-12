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

  syncMobileLayoutClass();

  function closeAppSidebarOnMobile() {
    if (!appShell || !isMobileLayout()) return;
    appShell.classList.remove('mobile-sidebar-open');
    appMenuToggle?.setAttribute('aria-expanded', 'false');
  }

  appMenuToggle?.addEventListener('click', () => {
    if (!appShell) return;

    if (isMobileLayout()) {
      const isOpen = appShell.classList.toggle('mobile-sidebar-open');
      appShell.classList.remove('app-sidebar-hidden');
      appMenuToggle.setAttribute('aria-expanded', String(isOpen));
      return;
    }

    const isHidden = appShell.classList.toggle('app-sidebar-hidden');
    appShell.classList.remove('mobile-sidebar-open');
    appMenuToggle.setAttribute('aria-expanded', String(!isHidden));
  });

  window.addEventListener('hashchange', handleAuthLinksFromUrl);

  window.addEventListener('resize', () => {
    if (!appShell) return;
    syncMobileLayoutClass();
    if (!isMobileLayout()) {
      appShell.classList.remove('mobile-sidebar-open');
      appMenuToggle?.setAttribute(
        'aria-expanded',
        String(!appShell.classList.contains('app-sidebar-hidden')),
      );
    } else {
      appShell.classList.remove('app-sidebar-hidden');
      appMenuToggle?.setAttribute(
        'aria-expanded',
        String(appShell.classList.contains('mobile-sidebar-open')),
      );
    }
  });

  document.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      closeAppSidebarOnMobile();
    });
  });
  route();
});
