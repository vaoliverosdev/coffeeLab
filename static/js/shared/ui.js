const html = document.documentElement;

const authScreen = document.getElementById('auth-screen');

const appScreen = document.getElementById('app');

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.innerText = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, type === 'error' ? 7000 : 3500);
}

function formatApiDetail(detail) {
  const cleanMessage = (value) =>
    String(value || '')
      .replace(/^Value error,\s*/i, '')
      .trim();
  if (Array.isArray(detail)) {
    return detail.map((item) => cleanMessage(item?.msg || item?.message || String(item))).join(' ');
  }
  if (detail && typeof detail === 'object') {
    return cleanMessage(detail.msg || detail.message || JSON.stringify(detail));
  }
  return cleanMessage(detail);
}

function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeNumber(value, fallback = '-') {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function safeId(value) {
  return Number.parseInt(value, 10) || 0;
}

function emptyStateHTML({ icon = '<svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg>', title, copy, href, action, label }) {
  return `
                <div class="card empty-state-card">
                    <span class="empty-state-icon" aria-hidden="true">${icon}</span>
                    <div>
                        <h3>${escapeHTML(title)}</h3>
                        <p>${escapeHTML(copy)}</p>
                    </div>
                    ${action ? `<button class="btn btn-secondary btn-auto" type="button" data-empty-action="${escapeHTML(action)}">${escapeHTML(label || 'Começar')}</button>` : ''}
                    ${!action && href ? `<a class="btn btn-secondary btn-auto" href="${escapeHTML(href)}">${escapeHTML(label || 'Começar')}</a>` : ''}
                </div>
            `;
}

document.addEventListener('click', (event) => {
  const actionButton = event.target.closest('[data-empty-action]');
  if (!actionButton) return;
  event.preventDefault();
  const trigger = document.getElementById(actionButton.dataset.emptyAction);
  if (trigger) trigger.click();
});

function isQueuedResponse(result) {
  return Boolean(result && result.offlineQueued);
}

function showMutationResult(result, successMessage) {
  if (isQueuedResponse(result)) {
    showToast('Ação salva offline. Ela será sincronizada quando a conexão voltar.', 'info');
    return false;
  }

  showToast(successMessage);
  return true;
}

function openModal(modal) {
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.style.display = 'flex';
}

function closeModal(modal) {
  if (!modal) return;
  modal.classList.add('hidden');
  modal.style.display = 'none';
}

function retryHint(response) {
  const seconds = Number(response.headers.get('Retry-After'));
  if (!seconds) return '';
  if (seconds < 60) return ` Tente em ${seconds} s.`;
  return ` Tente novamente em ${Math.ceil(seconds / 60)} min.`;
}

// Keep the form locked through validation, requests and offline queue writes.
function withSubmission(handler) {
  return async function (event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.getAttribute('aria-busy') === 'true') return;
    const button = event.submitter || form.querySelector('button[type="submit"]');
    const label = button?.textContent;
    const disabled = button?.disabled;
    form.setAttribute('aria-busy', 'true');
    if (button) {
      button.disabled = true;
      button.textContent = form.id === 'login-form' ? 'Entrando…' :
        form.classList.contains('auth-form') ? 'Enviando…' : 'Salvando…';
    }
    try {
      await handler(event);
    } finally {
      form.removeAttribute('aria-busy');
      if (button) {
        button.disabled = disabled;
        button.textContent = label;
      }
    }
  };
}

const dialogs = [];
document.querySelectorAll('.modal-overlay').forEach((modal) => {
  const close = modal.querySelector('.modal-close');
  if (!close) return;
  if (!close.hasAttribute('aria-label')) close.setAttribute('aria-label', 'Fechar');
  const title = modal.querySelector('h1,h2,h3,h4');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  if (title) {
    title.id ||= modal.id + '-heading';
    modal.setAttribute('aria-labelledby', title.id);
  }
  let trigger;
  new MutationObserver(() => {
    const open = !modal.classList.contains('hidden') && modal.style.display !== 'none';
    const index = dialogs.indexOf(modal);
    if (open && index === -1) {
      trigger = document.activeElement;
      dialogs.push(modal);
      if (['coffee-modal','recipe-modal'].includes(modal.id)) document.getElementById('app').inert=true;
      close.focus({ preventScroll: true });
    } else if (!open && index !== -1) {
      dialogs.splice(index, 1);
      if (['coffee-modal','recipe-modal'].includes(modal.id)) {
        document.getElementById('app').inert=dialogs.some(d=>['coffee-modal','recipe-modal','guided-mode-modal'].includes(d.id));
      }
      if (index === dialogs.length && trigger?.isConnected) trigger.focus({preventScroll:true});
      trigger=null;
    }
  }).observe(modal, { attributes: true, attributeFilter: ['class', 'style'] });
});

document.addEventListener('keydown', (event) => {
  const modal = dialogs.at(-1);
  if (!modal || event.defaultPrevented || event.target.closest?.('dialog[open]')) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    modal.querySelector('.modal-close').click();
  }
  if (event.key !== 'Tab') return;
  const items = [...modal.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
  if (!modal.contains(document.activeElement) ||
      document.activeElement === (event.shiftKey ? items[0] : items.at(-1))) {
    event.preventDefault();
    (event.shiftKey ? items.at(-1) : items[0])?.focus();
  }
});

export const brewZone = 'America/Sao_Paulo';
const dayFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: brewZone, year: 'numeric', month: '2-digit', day: '2-digit',
});

// The API stores UTC but older responses omit the offset.
export function brewInstant(value) {
  return new Date(typeof value === 'string' && /T/.test(value) && !/(Z|[+-]\d\d:?\d\d)$/i.test(value)
    ? value + 'Z' : value);
}

export function brewDay(value = Date.now()) {
  return dayFormatter.format(brewInstant(value));
}

export {
  withSubmission,
  showToast,
  formatApiDetail,
  escapeHTML,
  safeNumber,
  safeId,
  emptyStateHTML,
  isQueuedResponse,
  showMutationResult,
  openModal,
  closeModal,
  retryHint,
};
