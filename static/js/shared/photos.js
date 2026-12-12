import { state } from './state.js';

const imageRequests = new Map();

const photos = new Map();
const maxBytes = 8 * 1024 * 1024;
let bytes = 0;
export function clearPhotos() {
  photos.clear();
  imageRequests.clear();
  bytes = 0;
}

function remember(url, blob, token) {
  if (photos.has(url) || blob.size > maxBytes) return;
  while (bytes + blob.size > maxBytes || photos.size >= 24) {
    const key = photos.keys().next().value;
    bytes -= photos.get(key).blob.size;
    photos.delete(key);
  }
  photos.set(url, { token, blob });
  bytes += blob.size;
}

const activePhotos = new WeakMap();

async function displayPhoto(img, url, fallback) {
  const token = state.token;
  const version = {};
  activePhotos.set(img, version);
  const current = () => img.isConnected && token === state.token && activePhotos.get(img) === version;
  if (!url) return fallback();
  img.onerror = () => {
    if (current()) fallback();
  };
  if (!/^\/api\/images\/[a-f0-9]{32}$/.test(url)) {
    img.src = url;
    return;
  }
  try {
    const pending = imageRequests.get(url);
    let request = pending?.token === token ? pending.request : null;
    const cached = photos.get(url);
    if (cached && cached.token === token) request = Promise.resolve(cached.blob);
    if (!request) {
      request = fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        redirect: 'error',
      })
        .then((response) => {
          if (!response.ok) throw new Error('Imagem indisponível');
          return response.blob();
        })
        .finally(() => {
          if (imageRequests.get(url)?.request === request) imageRequests.delete(url);
        });
      imageRequests.set(url, { token, request });
    }
    const blob = await request;
    if (!current()) return;
    remember(url, blob, token);
    const src = URL.createObjectURL(blob);
    img.src = src;
    try {
      await img.decode();
    } finally {
      URL.revokeObjectURL(src);
    }
  } catch {
    if (current()) fallback();
  }
}

const photoObserver = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      photoObserver.unobserve(target);
      displayPhoto(target, target.dataset.photo, () => {
        const icon = document.createElement('span');
        icon.className = 'placeholder-icon';
        icon.innerHTML = '<svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg>';
        target.replaceWith(icon);
      });
    }
  },
  { rootMargin: '200px' },
);

function checkPhoto(file) {
  if (!navigator.onLine) throw new Error('Conecte-se à internet para enviar a foto.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Escolha uma foto de até 5 MB.');
  if (file.type && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Escolha uma foto JPG, PNG ou WebP.');
  }
}

export { displayPhoto, photoObserver, checkPhoto };
