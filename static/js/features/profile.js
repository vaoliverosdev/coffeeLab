import { state } from '../shared/state.js';
import { displayPhoto } from '../shared/photos.js';

const welcomeTitle = document.getElementById('welcome-title');

const userAvatarMini = document.getElementById('user-avatar-mini');

const profileAvatarBig = document.getElementById('profile-avatar-big');

const profileNameDisplay = document.getElementById('profile-name-display');

const profileEmailDisplay = document.getElementById('profile-email-display');

export function greet(user = state.user) {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', {
    timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'
  }).format(new Date()));
  const hello = hour < 5 || hour >= 18 ? 'Boa noite' : hour < 12 ? 'Bom dia' : 'Boa tarde';
  const name = user?.name?.trim().split(/\s+/)[0];
  if (welcomeTitle) welcomeTitle.textContent = hello+', '+(name && !name.includes('@') ? name : 'Barista')+'!';
}

function updateUserDOM(user = state.user) {
  const avatarImgs = [
    document.getElementById('user-avatar-mini'),
    document.getElementById('profile-avatar-big'),
  ].filter(Boolean);
  if (avatarImgs.length === 0) return;

  greet(user);
  if (profileNameDisplay && user?.name) {
    profileNameDisplay.innerText = user.name;
  }
  if (profileEmailDisplay && user?.email) {
    profileEmailDisplay.innerText = user.email;
  }
  const googleStatus = document.getElementById('profile-google-status');
  const googleDisconnectBtn = document.getElementById('google-disconnect-btn');
  const googleConnectButton = document.getElementById('google-connect-button');
  if (googleStatus) {
    googleStatus.innerText = user?.google_connected
      ? user?.password_login_enabled === false
        ? 'Conta conectada ao Google. Defina uma senha para também entrar com e-mail.'
        : 'Conta conectada ao Google. Você pode entrar com Google ou e-mail e senha.'
      : 'Conta ainda não conectada ao Google.';
  }
  if (googleDisconnectBtn) {
    googleDisconnectBtn.classList.toggle('hidden', !user?.google_connected);
  }
  if (googleConnectButton) {
    googleConnectButton.classList.toggle(
      'hidden',
      Boolean(user?.google_connected) || !state.googleClientId,
    );
  }
  const profileNameInput = document.getElementById('profile-name');
  const profileBioInput = document.getElementById('profile-bio');
  if (profileNameInput && user?.name) {
    profileNameInput.value = user.name;
  }
  if (profileBioInput && user?.bio !== undefined && user?.bio !== null) {
    profileBioInput.value = user.bio;
  }
  const currentPasswordInput = document.getElementById('profile-current-password');
  const currentPasswordLabel = document.querySelector('label[for="profile-current-password"]');
  if (currentPasswordInput) {
    const needsCurrentPassword = user?.password_login_enabled !== false;
    currentPasswordInput.required = needsCurrentPassword;
    currentPasswordInput.placeholder = needsCurrentPassword
      ? ''
      : 'Não necessária para definir a primeira senha';
  }
  if (currentPasswordLabel) {
    currentPasswordLabel.innerText =
      user?.password_login_enabled === false ? 'Senha atual (não necessária)' : 'Senha atual';
  }

  // SVG genérico embutido em base64 que funciona 100% offline
  const defaultAvatar =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2'/%3E%3Ccircle cx='12' cy='7' r='4'/%3E%3C/svg%3E";

  avatarImgs.forEach((avatarImg) => {
    if (user?.avatar_url && avatarImg.dataset.source === user.avatar_url) return;
    avatarImg.dataset.source = user?.avatar_url || '';
    avatarImg.src = defaultAvatar;
    displayPhoto(avatarImg, user?.avatar_url, () => {
      delete avatarImg.dataset.source;
      avatarImg.onerror = null;
      avatarImg.src = defaultAvatar;
    });
  });
}

export { updateUserDOM };
