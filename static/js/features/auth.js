import { withSubmission } from '../shared/ui.js';
import { state, setUser, setToken } from '../shared/state.js';
import { showToast, isQueuedResponse } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';
import { saveSession, logout, checkAuthUI, getHashParams } from './session.js';
import { checkPhoto } from '../shared/photos.js';
import { updateUserDOM } from './profile.js';
import { route } from '../router.js';

import { removeWithGoogle } from './privacy.js';

let googleButtonsRendered = false;

function isStrongPassword(password, email = '') {
  const emailUser = String(email || '')
    .split('@')[0]
    .toLowerCase();
  return (
    [...password].length >= 8 &&
    new TextEncoder().encode(password).length <= 72 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    !['12345', '123456', '12345678', '123456789', 'password', 'senha123', 'abcde', 'abcdef'].includes(
      password.toLowerCase(),
    ) &&
    (!emailUser || !password.toLowerCase().includes(emailUser))
  );
}

function updatePasswordHint(inputId, hintId, emailId) {
  const input = document.getElementById(inputId);
  const hint = document.getElementById(hintId);
  const email = document.getElementById(emailId)?.value || '';
  if (!input || !hint) return true;
  const valid = isStrongPassword(input.value, email);
  hint.classList.toggle('valid', valid);
  hint.classList.toggle('invalid', Boolean(input.value) && !valid);
  hint.textContent =
    new TextEncoder().encode(input.value).length > 72
      ? 'Limite de 72 bytes. Acentos e emojis podem ocupar mais de um byte.'
      : valid
        ? 'Senha forte.'
        : 'Use 8+ caracteres, maiúscula, minúscula e número.';
  return valid;
}

function showAuthForm(target) {
  const forms = {
    login: document.getElementById('login-form'),
    register: document.getElementById('register-form'),
    recover: document.getElementById('recover-form'),
    resend: document.getElementById('resend-verification-form'),
    reset: document.getElementById('reset-password-form'),
  };
  Object.entries(forms).forEach(([name, form]) => {
    form?.classList.toggle('hidden', name !== target);
  });
  const subtitle = document.getElementById('auth-subtitle');
  if (subtitle) {
    subtitle.innerText = {
      login: 'Entre na sua conta para acessar seus cafés e receitas',
      register: 'Crie sua conta para começar seu laboratório de cafés',
      recover: 'Informe seu e-mail para receber instruções de recuperação',
      resend: 'Receba um novo link para confirmar seu e-mail',
      reset: 'Crie uma nova senha segura para sua conta',
    }[target];
  }
}

async function handleAuthLinksFromUrl() {
  const hash = window.location.hash || '';
  const token = getHashParams().get('token');
  if (hash.startsWith('#/reset-password') && token) {
    checkAuthUI();
    document.getElementById('reset-token').value = token;
    showAuthForm('reset');
    return;
  }
  if (hash.startsWith('#/verify-email') && token) {
    try {
      const result = await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        body: { token },
      });
      showToast(result.detail || 'E-mail verificado!');
      history.replaceState(null, '', window.location.pathname);
      showAuthForm('login');
    } catch (err) {
      showToast(err.message, 'error');
      showAuthForm('resend');
    }
  }
}

async function initGoogleLogin() {
  const loginArea = document.getElementById('google-login-area');
  const loginButton = document.getElementById('google-login-button');
  const statusNote = document.getElementById('google-login-status');
  const registerArea = document.getElementById('google-register-area');
  const registerButton = document.getElementById('google-register-button');
  const connectButton = document.getElementById('google-connect-button');
  if ((!loginArea || !loginButton) && (!registerArea || !registerButton) && !connectButton) return;

  try {
    const config = await apiFetch('/api/auth/config');
    state.googleClientId = config.google_client_id || null;
    if (!state.googleClientId) {
      if (statusNote) {
        statusNote.textContent =
          config.google_status_message || 'Login com Google indisponivel neste ambiente.';
        statusNote.classList.remove('hidden');
      }
      updateUserDOM();
      return;
    }

    const render = () => {
      if (!window.google?.accounts?.id) {
        setTimeout(render, 250);
        return;
      }
      if (googleButtonsRendered) return;
      googleButtonsRendered = true;

      window.google.accounts.id.initialize({
        client_id: state.googleClientId,
        callback: async (response) => {
          try {
            if (state.token && location.hash === '#/profile' && document.getElementById('erase-panel')?.open &&
                state.user?.password_login_enabled === false) {
              await removeWithGoogle(response.credential);
              return;
            }
            if (state.token && location.hash === '#/profile') {
              const user = await apiFetch('/api/auth/me/google', {
                method: 'POST',
                body: { credential: response.credential },
              });
              setUser(user);
              updateUserDOM();
              showToast('Conta Google conectada!');
              return;
            }

            const result = await apiFetch('/api/auth/google', {
              method: 'POST',
              body: { credential: response.credential },
            });
            saveSession(result.access_token, result.user);
            showToast('Login com Google realizado!');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      });

      const googleButtonOptions = {
        theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
      };
      const eraseButton = document.getElementById('erase-google');
      if (eraseButton) window.google.accounts.id.renderButton(eraseButton, {...googleButtonOptions, width:220});
      if (loginButton) {
        window.google.accounts.id.renderButton(loginButton, googleButtonOptions);
        loginArea?.classList.remove('hidden');
      }
      if (registerButton) {
        window.google.accounts.id.renderButton(registerButton, {
          ...googleButtonOptions,
          text: 'signup_with',
        });
        registerArea?.classList.remove('hidden');
      }
      if (connectButton) {
        window.google.accounts.id.renderButton(connectButton, {
          ...googleButtonOptions,
          text: 'continue_with',
        });
      }
      if (statusNote) statusNote.classList.add('hidden');
      updateUserDOM();
    };

    render();
  } catch (err) {
    console.warn('Login com Google indisponível:', err);
  }
}

document.getElementById('go-to-register')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('register');
});

document.getElementById('go-to-login')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('login');
});

document.getElementById('back-to-login')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('login');
});

document.getElementById('verify-back-to-login')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('login');
});

document.getElementById('reset-back-to-login')?.addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('reset-password-form').reset();
  history.replaceState(null, '', window.location.pathname);
  if (state.token) {
    checkAuthUI();
    route();
    return;
  }
  showAuthForm('login');
});

document.getElementById('go-to-recover')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('recover');
});

document.getElementById('go-to-resend-verification')?.addEventListener('click', (e) => {
  e.preventDefault();
  showAuthForm('resend');
});

document
  .getElementById('reg-password')
  ?.addEventListener('input', () => updatePasswordHint('reg-password', 'reg-password-hint', 'reg-email'));

document
  .getElementById('reg-email')
  ?.addEventListener('input', () => updatePasswordHint('reg-password', 'reg-password-hint', 'reg-email'));

document
  .getElementById('reset-password')
  ?.addEventListener('input', () => updatePasswordHint('reset-password', 'reset-password-hint'));

document
  .getElementById('profile-new-password')
  ?.addEventListener('input', () => updatePasswordHint('profile-new-password', 'profile-password-hint'));

document.getElementById('login-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  try {
    const r = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: {
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value,
      },
    });
    saveSession(r.access_token, r.user);
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('register-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;

  if (!name || !email || !updatePasswordHint('reg-password', 'reg-password-hint', 'reg-email')) {
    showToast('Preencha nome, e-mail e uma senha forte.', 'error');
    return;
  }

  try {
    const result = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
    showToast(result.detail || 'Conta criada. Verifique seu e-mail.');
    if (result.dev_verification_url) {
      window.location.href = result.dev_verification_url;
      return;
    }
    showAuthForm('login');
    document.getElementById('login-email').value = email;
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('recover-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const email = document.getElementById('rec-email').value.trim();
  if (!email) {
    showToast('Informe o e-mail cadastrado.', 'error');
    return;
  }

  try {
    const result = await apiFetch('/api/auth/recover', {
      method: 'POST',
      body: { email },
    });
    showToast(result.detail || 'Se o e-mail existir, as instruções serão enviadas.');
    if (result.dev_reset_url) {
      document.getElementById('reset-token').value =
        new URL(result.dev_reset_url).hash.split('token=')[1] || '';
      showAuthForm('reset');
      return;
    }
    showAuthForm('login');
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('resend-verification-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const email = document.getElementById('verify-email').value.trim();
  if (!email) {
    showToast('Informe o e-mail da conta.', 'error');
    return;
  }
  try {
    const result = await apiFetch('/api/auth/resend-verification', {
      method: 'POST',
      body: { email },
    });
    showToast(result.detail || 'Se houver pendência, enviaremos um novo link.');
    if (result.dev_verification_url) {
      window.location.href = result.dev_verification_url;
      return;
    }
    showAuthForm('login');
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('reset-password-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const token = document.getElementById('reset-token').value;
  const password = document.getElementById('reset-password').value;
  const confirm = document.getElementById('reset-password-confirm').value;
  if (!token) {
    showToast('Link de recuperação inválido.', 'error');
    return;
  }
  if (!updatePasswordHint('reset-password', 'reset-password-hint')) {
    showToast('Escolha uma senha mais segura.', 'error');
    return;
  }
  if (password !== confirm) {
    showToast('As senhas não conferem.', 'error');
    return;
  }
  try {
    const result = await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    });
    if (state.token) logout();
    e.target.reset();
    showToast(result.detail || 'Senha atualizada.');
    history.replaceState(null, '', window.location.pathname);
    showAuthForm('login');
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('profile-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  try {
    const result = await apiFetch('/api/auth/me', {
      method: 'PUT',
      body: {
        name: document.getElementById('profile-name').value.trim(),
        bio: document.getElementById('profile-bio').value,
      },
    });
    if (isQueuedResponse(result)) {
      showToast('Perfil salvo offline. Será sincronizado quando a conexão voltar.', 'info');
      return;
    }
    setUser(result);
    updateUserDOM();
    showToast('Perfil atualizado!');
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('profile-password-form')?.addEventListener('submit', withSubmission(async (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById('profile-current-password').value;
  const newPassword = document.getElementById('profile-new-password').value;
  const confirmPassword = document.getElementById('profile-confirm-password').value;

  if (!navigator.onLine) {
    showToast('Alteração de senha precisa de conexão com a internet.', 'error');
    return;
  }
  if (!updatePasswordHint('profile-new-password', 'profile-password-hint')) {
    showToast('Escolha uma nova senha mais segura.', 'error');
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast('As senhas não conferem.', 'error');
    return;
  }

  try {
    const originalToken = state.token;
    const result = await apiFetch('/api/auth/me/password', {
      method: 'PUT',
      body: {
        current_password: currentPassword || null,
        new_password: newPassword,
      },
    });
    if (state.token !== originalToken) return;
    setToken(result.access_token);
    document.getElementById('profile-password-form').reset();
    updatePasswordHint('profile-new-password', 'profile-password-hint');
    setUser(await apiFetch('/api/auth/me'));
    updateUserDOM();
    showToast(result.detail || 'Senha alterada com sucesso.');
  } catch (err) {
    showToast(err.message, 'error');
  }
}));

document.getElementById('logout-all')?.addEventListener('click', async (event) => {
  if (!navigator.onLine) return showToast('Conecte-se para encerrar as sessões.', 'error');
  if (
    !confirm(
      'Sair de todos os dispositivos, inclusive deste? As ações offline ficarão neste aparelho até você entrar novamente.',
    )
  )
    return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const session = state.token;
    const result = await apiFetch('/api/auth/logout-all', { method: 'POST' });
    if (state.token !== session) return;
    logout();
    showAuthForm('login');
    showToast(result.detail);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('google-disconnect-btn')?.addEventListener('click', async () => {
  if (!navigator.onLine) {
    showToast('Desconectar Google precisa de conexão com a internet.', 'error');
    return;
  }
  try {
    const user = await apiFetch('/api/auth/me/google', { method: 'DELETE' });
    setUser(user);
    updateUserDOM();
    showToast('Conta Google desconectada.');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('avatar-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const body = new FormData();
  body.append('file', file);

  try {
    checkPhoto(file);
    const session = state.token;
    showToast('Enviando foto…', 'info');
    const result = await apiFetch('/api/auth/me/avatar', {
      method: 'POST',
      body,
    });
    if (state.token !== session) return;
    setUser({ ...state.user, avatar_url: result.avatar_url });
    updateUserDOM();
    showToast('Foto de perfil atualizada!');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    e.target.value = '';
  }
});

document.getElementById('logout-btn')?.addEventListener('click', async (event) => {
  event.preventDefault();
  const token = state.token;
  try {
    await apiFetch('/api/auth/sign-out',{method:'POST',signal:AbortSignal.timeout(4500)});
  } catch {
    if (state.token === token) showToast('Saída local. Encerre esta sessão em outro dispositivo quando puder.', 'error');
  }
  if (state.token === token) logout();
});

export { handleAuthLinksFromUrl, initGoogleLogin };
