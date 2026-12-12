const html = document.documentElement;

const authScreen = document.getElementById('auth-screen');

const appScreen = document.getElementById('app');

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerText = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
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

function emptyStateHTML({ icon = '&#9749;', title, copy, href, action, label }) {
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

export {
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
