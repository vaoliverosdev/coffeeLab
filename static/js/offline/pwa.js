import { showToast } from '../shared/ui.js';

let deferredInstallPrompt = null;

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('Service Worker não é suportado neste navegador.');

    return;
  }

  window.addEventListener('load', async () => {
    try {
      let controlled = Boolean(navigator.serviceWorker.controller);
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
      });

      console.log('Service Worker registrado:', registration.scope);

      registration.addEventListener('updatefound', () => {
        const nextWorker = registration.installing;
        if (!nextWorker) return;

        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            nextWorker.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // First install claims this page while the user may already be typing.
        if (!controlled) {
          controlled = true;
          return;
        }
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    } catch (error) {
      console.error('Erro ao registrar Service Worker:', error);
    }
  });
}

registerServiceWorker();

function setupPWAInstall() {
  const installButton = document.getElementById('install-pwa-btn');

  if (!installButton) {
    return;
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  if (isStandalone) {
    installButton.classList.add('hidden');
    return;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();

    deferredInstallPrompt = event;

    installButton.classList.remove('hidden');
  });

  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) {
      return;
    }

    deferredInstallPrompt.prompt();

    const result = await deferredInstallPrompt.userChoice;

    console.log('Resultado da instalação PWA:', result.outcome);

    deferredInstallPrompt = null;

    installButton.classList.add('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;

    installButton.classList.add('hidden');

    if (typeof showToast === 'function') {
      showToast('Coffee Lab instalado com sucesso!');
    }
  });
}

setupPWAInstall();
