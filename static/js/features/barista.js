import './moka.js';
import { mokaGuide } from './onboarding.js';
import { state } from '../shared/state.js';
import { showToast, retryHint } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

let currentAiSessionId = null;

const chatMessagesContainer = document.getElementById('ai-chat-messages');

const chatForm = document.getElementById('ai-chat-form');

const chatInput = document.getElementById('ai-chat-input');

let tastingDraft = false;
function welcome() {
  const pose = document.querySelector('.moka-welcome .moka');
  const title = document.querySelector('.moka-welcome strong');
  const hint = document.querySelector('.moka-welcome span:last-child');
  pose.className = 'moka ' + (aiSending ? 'moka-think' : tastingDraft ? 'moka-v60' : 'moka-wave');
  title.textContent = aiSending
    ? 'Só um instante…'
    : tastingDraft
      ? 'Um ajuste por vez'
      : 'Bora preparar um café?';
  hint.textContent = aiSending
    ? 'Tô pensando na sua pergunta.'
    : tastingDraft
      ? 'Vamos usar o que você percebeu na xícara.'
      : 'Quer começar uma receita ou ajustar a última?';
}
function sizeInput() {
  if (!chatInput.value && tastingDraft) {
    tastingDraft = false;
    aiFeedback.textContent = '';
    welcome();
  }
  if (!chatInput.clientWidth) return;
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(148, Math.max(46, chatInput.scrollHeight + 2)) + 'px';
}
chatInput.addEventListener('input', sizeInput);
chatInput.addEventListener('keydown', (event) => {
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.isComposing &&
    !matchMedia('(pointer: coarse)').matches
  ) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});
window.addEventListener('coffee:moka-draft', ({ detail }) => {
  if (aiSending) return showToast('Aguarde a resposta da Moka antes de abrir outra conversa.', 'info');
  if (chatInput.value.trim() && !confirm('Substituir o rascunho atual pela pergunta da degustação?'))
    return;
  currentAiSessionId = null;
  chatMessagesContainer.replaceChildren();
  aiChatWrapper.classList.remove('ai-sidebar-open');
  useProfile.checked = false; routine.checked = false;
  tastingDraft = true;
  welcome();
  chatInput.value = detail.slice(0, chatInput.maxLength);
  aiFeedback.textContent = 'Confira o resumo da degustação antes de enviar.';
  location.hash = '#/ai';
  requestAnimationFrame(() => {
    sizeInput();
    chatInput.scrollTop = 0;
  });
});

const routine = document.getElementById('ai-routine');
const useProfile = document.getElementById('ai-use-profile');
document.getElementById('ask-profile').addEventListener('click', () => {
  if (aiSending || chatInput.value.trim()) return;
  chatInput.value = 'Qual receita combina com meu perfil?';
  currentAiSessionId = null;
  chatMessagesContainer.replaceChildren();
  useProfile.checked = true;
});

window.addEventListener('hashchange', () => {
  if (location.hash !== '#/ai') {
    useProfile.checked = false;
    routine.checked = false;
  }
  else requestAnimationFrame(sizeInput);
});

const sessionsListContainer = document.getElementById('ai-sessions-list');

const newChatBtn = document.getElementById('ai-new-chat-btn');

const toggleSidebarBtn = document.getElementById('ai-toggle-sidebar');

const aiSidebar = document.getElementById('ai-sidebar');

const aiChatWrapper = document.querySelector('.ai-chat-wrapper');

const isAiMobileLayout = () =>
  document.documentElement.classList.contains('coffee-lab-mobile') ||
  window.matchMedia('(max-width: 820px)').matches ||
  window.matchMedia('(pointer: coarse)').matches;

if (toggleSidebarBtn && aiSidebar) {
  toggleSidebarBtn.addEventListener('click', () => {
    if (isAiMobileLayout()) {
      aiSidebar.style.display = '';
      aiChatWrapper?.classList.toggle('ai-sidebar-open');
      return;
    }
    aiSidebar.style.display = aiSidebar.style.display === 'none' ? 'flex' : 'none';
  });
}

if (newChatBtn) {
  newChatBtn.addEventListener('click', () => {
    if (aiSending) return;
    aiFeedback.textContent = '';
    currentAiSessionId = null;
    if (chatMessagesContainer) chatMessagesContainer.innerHTML = '';
    if (chatInput) chatInput.value = '';
    useProfile.checked = false; routine.checked = false;
    sizeInput();
    aiChatWrapper.classList.remove('ai-sidebar-open');
    loadAiSessions(false); // 'false' impede que o chat antigo seja aberto automaticamente
  });
}

window.sendAiPrompt = function (promptText) {
  if (!chatInput || aiSending) return;
  chatInput.value = promptText;
  if (chatForm) {
    chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }
};

document.getElementById('ai-starters').addEventListener('click', (event) => {
  const choice = event.target.closest('button');
  if (!choice || aiSending || chatInput.value.trim()) return;
  chatInput.value = choice.textContent;
  if (choice.textContent.includes('meu perfil')) useProfile.checked = true;
  sizeInput();
  chatInput.focus();
});

const aiFeedback = document.getElementById('ai-feedback');

let aiSending = false;

let usageRequest = 0;

async function refreshAiUsage() {
  const ticket = ++usageRequest;
  const summary = document.getElementById('ai-usage-summary');
  const detail = document.getElementById('ai-usage-detail');
  const token = state.token;
  if (!token) return;
  try {
    const response = await fetch('/api/ai/usage', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error();
    const info = await response.json();
    if (token !== state.token || ticket !== usageRequest) return;
    const reset = new Date(info.resets_at).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const credits = Number(info.credits).toLocaleString('pt-BR', { maximumFractionDigits: 12 });
    summary.textContent = `Hoje · ${info.used}/${info.daily_limit} consultas · ${info.remaining} restantes`;
    detail.textContent = [
      `Renovação às ${reset} (hora local). Até ${info.minute_limit} por minuto.`,
      `Tokens informados: ${info.tokens}. Créditos registrados: ${credits}.`,
      info.credit_limit ? `Limite diário: ${info.credit_limit} créditos.` : '',
      info.unknown_cost ? `Custo parcial. Consultas sem valor informado: ${info.unknown_cost}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  } catch {
    if (ticket !== usageRequest || token !== state.token) return;
    summary.textContent = 'Consumo indisponível no momento';
    detail.textContent = '';
  }
}

// Keep the composer in place while the mobile keyboard is visible.
const sendButton = chatForm.querySelector('button[type=submit]');
sendButton.addEventListener('pointerdown', event => {
  if (document.activeElement === chatInput && event.button === 0) event.preventDefault();
});
sendButton.addEventListener('click', event => {
  event.preventDefault();
  chatForm.requestSubmit(sendButton);
});

chatForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text || aiSending) return;
  if (!navigator.onLine) {
    aiFeedback.textContent = 'Sem conexão. Sua pergunta está no campo de envio.';
    return;
  }
  const token = state.token;
  const session = currentAiSessionId;
  const button = chatForm.querySelector('button[type=submit]');
  const consent = {use_profile:useProfile.checked, use_routine:routine.checked};
  if (consent.use_routine) consent.routine = mokaGuide();
  useProfile.checked = routine.checked = false;
  useProfile.disabled = routine.disabled = true;
  aiSending = button.disabled = chatInput.readOnly = true;
  const thinking = document.createElement('span');
  thinking.className = 'moka moka-think';
  thinking.setAttribute('aria-hidden', 'true');
  welcome();
  if (chatMessagesContainer.childElementCount)
    aiFeedback.replaceChildren(thinking, 'Tô pensando na sua pergunta…');
  else aiFeedback.textContent = '';
  try {
    const response = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ session_id: session, message: text, ...consent }),
    });
    if (state.token !== token) return;
    if (response.status === 401) {
      window.dispatchEvent(new Event('coffee:session-expired'));
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.response) {
      const message =
        typeof data.detail === 'string' ? data.detail : 'Barista indisponível. Tente mais tarde.';
      throw new Error(message + retryHint(response));
    }
    if (currentAiSessionId === session && token === state.token) {
      currentAiSessionId = data.session_id;
      useProfile.checked = false; routine.checked = false;
      appendChatMessage('user', text);
      appendChatMessage('assistant', data.response);
      chatInput.value = '';
      sizeInput();
    }
    if (token === state.token) await loadAiSessions(false);
    aiFeedback.textContent = '';
  } catch (err) {
    if (state.token === token)
      aiFeedback.textContent =
        err instanceof TypeError
          ? 'Conexão interrompida. Confira o histórico antes de reenviar.'
          : err.message;
  } finally {
    useProfile.disabled = routine.disabled = false;
    aiSending = button.disabled = chatInput.readOnly = false;
    welcome();
    if (token === state.token) refreshAiUsage();
  }
});

function appendChatMessage(role, text) {
  if (!chatMessagesContainer) return;
  const msgDiv = document.createElement('div');
  msgDiv.className = role === 'user' ? 'moka-message from-me' : 'moka-message from-moka';
  if (role !== 'user') {
    const face = document.createElement('span');
    face.className = 'moka moka-face';
    face.setAttribute('aria-hidden', 'true');
    msgDiv.append(face);
  }
  const bubble = document.createElement('p');
  bubble.textContent = text;
  msgDiv.append(bubble);
  chatMessagesContainer.appendChild(msgDiv);
  chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
}

async function loadAiSessions(autoSelect = false) {
  if (!sessionsListContainer) return;

  try {
    const token = state.token;
    const sessions = await apiFetch('/api/ai/sessions');
    if (state.token !== token) return;
    sessionsListContainer.innerHTML = '';

    if (sessions.length === 0) return;

    sessions.forEach((session) => {
      const item = document.createElement('div');
      item.dataset.session = session.id;
      const isActive = session.id === currentAiSessionId;
      const isDarkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
      const activeBackground = isDarkTheme ? '#27272a' : 'transparent';
      const activeColor = isDarkTheme ? '#ffffff' : 'var(--text)';
      const inactiveColor = 'var(--text-secondary)';
      const activeBorder = isDarkTheme ? '#3f3f46' : '#18181b';

      item.style.cssText = `
            display: flex; justify-content: space-between; align-items: center; position: relative;
            padding: 8px 12px; border-radius: 6px; cursor: pointer; font-size: 13px;
            color: ${isActive ? activeColor : inactiveColor};
            background: ${isActive ? activeBackground : 'transparent'};
            border: 1px solid ${isActive ? activeBorder : 'transparent'};
        `;

      const titleSpan = document.createElement('span');
      titleSpan.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1;';
      titleSpan.innerText = session.title;
      titleSpan.title = session.title;
      titleSpan.addEventListener('click', (e) => {
        e.stopPropagation();
        selectAiSession(session.id);
      });

      const optionsBtn = document.createElement('button');
      optionsBtn.innerText = '...';
      optionsBtn.style.cssText =
        'display: none; background: transparent; border: none; color: var(--text-secondary); cursor: pointer; font-size: 16px; padding: 0 4px; font-weight: bold; margin-left: 8px; flex-shrink: 0;';

      const menuDiv = document.createElement('div');
      menuDiv.style.cssText = `
            display: none; position: absolute; right: 8px; top: 32px; background: var(--surface-raised);
            border: 1px solid var(--border); border-radius: 6px; padding: 4px; z-index: 50;
            box-shadow: 0 4px 12px rgba(0,0,0,0.5); flex-direction: column; min-width: 120px;
        `;

      const renameBtn = document.createElement('button');
      renameBtn.innerText = 'Renomear';
      renameBtn.style.cssText =
        'background: transparent; border: none; color: var(--text); text-align: left; padding: 8px; cursor: pointer; font-size: 12px; width: 100%; border-radius: 4px;';
      renameBtn.onmouseover = () => (renameBtn.style.background = 'var(--surface)');
      renameBtn.onmouseout = () => (renameBtn.style.background = 'transparent');
      renameBtn.onclick = (e) => {
        e.stopPropagation();
        menuDiv.style.display = 'none';
        renameAiSession(session.id, session.title);
      };

      const deleteBtn = document.createElement('button');
      deleteBtn.innerText = 'Excluir';
      deleteBtn.style.cssText =
        'background: transparent; border: none; color: #ef4444; text-align: left; padding: 8px; cursor: pointer; font-size: 12px; width: 100%; border-radius: 4px;';
      deleteBtn.onmouseover = () => (deleteBtn.style.background = 'var(--surface)');
      deleteBtn.onmouseout = () => (deleteBtn.style.background = 'transparent');
      deleteBtn.onclick = (e) => {
        e.stopPropagation();
        menuDiv.style.display = 'none';
        deleteAiSession(session.id);
      };

      menuDiv.appendChild(renameBtn);
      menuDiv.appendChild(deleteBtn);

      item.addEventListener('mouseenter', () => {
        if (!isActive) item.style.background = '#18181b';
        optionsBtn.style.display = 'inline-block';
      });

      item.addEventListener('mouseleave', () => {
        if (!isActive) item.style.background = 'transparent';
        if (menuDiv.style.display !== 'flex') {
          optionsBtn.style.display = 'none';
        }
      });

      optionsBtn.onclick = (e) => {
        e.stopPropagation();
        const isVisible = menuDiv.style.display === 'flex';

        document.querySelectorAll('#ai-sessions-list > div').forEach((div) => {
          const otherMenu = div.querySelector('div');
          if (otherMenu && otherMenu !== menuDiv) otherMenu.style.display = 'none';
        });

        if (isVisible) {
          menuDiv.style.display = 'none';
          optionsBtn.style.display = 'none';
        } else {
          menuDiv.style.display = 'flex';
          optionsBtn.style.display = 'inline-block';
        }
      };

      item.appendChild(titleSpan);
      item.appendChild(optionsBtn);
      item.appendChild(menuDiv);
      sessionsListContainer.appendChild(item);
    });

    if (autoSelect && !chatInput.value.trim() && !currentAiSessionId && sessions.length > 0) {
      selectAiSession(sessions[0].id);
    }
  } catch (err) {
    console.error('Erro ao carregar sessões de IA:', err);
  }
}

async function selectAiSession(sessionId) {
  if (aiSending) return;
  aiFeedback.textContent = '';
  const token = state.token;
  if (currentAiSessionId !== sessionId && chatInput.value.trim()) {
    if (!confirm('Descartar o rascunho e abrir esta conversa?')) return;
    chatInput.value = '';
    useProfile.checked = false; routine.checked = false;
    sizeInput();
  }
  currentAiSessionId = sessionId;
  for (const row of sessionsListContainer.querySelectorAll('[data-session]')) {
    const selected = Number(row.dataset.session) === sessionId;
    row.style.background = selected ? 'var(--surface-raised)' : 'transparent';
    row.style.color = selected ? 'var(--text)' : 'var(--text-secondary)';
    row.style.borderColor = selected ? 'var(--action)' : 'transparent';
  }
  if (chatMessagesContainer) chatMessagesContainer.innerHTML = '';
  if (isAiMobileLayout()) aiChatWrapper?.classList.remove('ai-sidebar-open');

  try {
    const messages = await apiFetch(`/api/ai/sessions/${sessionId}/messages`);
    if (token !== state.token || currentAiSessionId !== sessionId) return;
    messages.forEach((msg) => {
      appendChatMessage(msg.role, msg.content);
    });
  } catch (err) {
    if (token !== state.token || currentAiSessionId !== sessionId) return;
    console.error('Erro ao carregar mensagens da sessão:', err);
    appendChatMessage('assistant', 'Barista IA indisponível offline.');
  }
}

async function renameAiSession(sessionId, currentTitle) {
  if (!navigator.onLine) {
    if (typeof showToast === 'function') showToast('Barista IA indisponível offline.', 'error');
    else alert('Barista IA indisponível offline.');
    return;
  }

  const newTitle = prompt('Digite o novo nome para este chat:', currentTitle);
  if (!newTitle || newTitle === currentTitle) return;

  try {
    const token = state.token || localStorage.getItem('coffee_lab_token');
    const response = await fetch(`/api/ai/sessions/${sessionId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: newTitle }),
    });
    if (!response.ok) throw new Error('Erro ao renomear conversa.');
    await loadAiSessions(true);
  } catch (err) {
    alert(err.message);
  }
}

async function deleteAiSession(sessionId) {
  if (!navigator.onLine) {
    if (typeof showToast === 'function') showToast('Barista IA indisponível offline.', 'error');
    else alert('Barista IA indisponível offline.');
    return;
  }

  if (!confirm('Tem certeza que deseja excluir esta conversa?')) return;

  try {
    const token = state.token || localStorage.getItem('coffee_lab_token');
    const response = await fetch(`/api/ai/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Erro ao excluir conversa.');
    if (currentAiSessionId === sessionId) {
      currentAiSessionId = null;
      if (chatMessagesContainer) chatMessagesContainer.innerHTML = '';
    }
    await loadAiSessions(true);
  } catch (err) {
    alert(err.message);
  }
}

function resetChat() {
  currentAiSessionId = null;
  chatMessagesContainer?.replaceChildren();
  chatInput.style.height = '';
  tastingDraft = false;
  welcome();
  sessionsListContainer?.replaceChildren();
  if (chatInput) chatInput.value = '';
  useProfile.checked = false; routine.checked = false;
  if (aiFeedback) aiFeedback.textContent = '';
  document.getElementById('ai-usage-summary').textContent = 'Consumo de hoje';
  document.getElementById('ai-usage-detail').textContent = '';
}

export { refreshAiUsage, loadAiSessions, resetChat };
