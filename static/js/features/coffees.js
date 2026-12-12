import { state } from '../shared/state.js';
import {
  showToast,
  escapeHTML,
  safeId,
  emptyStateHTML,
  showMutationResult,
  closeModal,
} from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';
import { photoObserver, checkPhoto } from '../shared/photos.js';

const coffeeModal = document.getElementById('coffee-modal');

const coffeeGrid = document.getElementById('coffee-grid');

async function fetchAndRenderCoffees() {
  if (!state.token || location.hash !== '#/coffees') return;
  try {
    let url = `/api/coffees?search=${encodeURIComponent(
      document.getElementById('coffee-search')?.value || '',
    )}&process=${document.getElementById('filter-process')?.value || ''}&roast_level=${
      document.getElementById('filter-roast')?.value || ''
    }&sort_by=${document.getElementById('sort-coffees')?.value || 'name'}`;
    if (state.filterFav) url += '&favorites_only=true';
    state.coffees = await apiFetch(url);
    renderCoffeeGrid();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
}

function renderCoffeeGrid() {
  if (!coffeeGrid) return;
  if (state.coffees.length === 0) {
    coffeeGrid.innerHTML = emptyStateHTML({
      title: 'Sua prateleira ainda esta vazia',
      copy: 'Cadastre o primeiro grao com origem, torrefacao e notas. A partir dele o Coffee Lab libera estoque, receitas e historico de sabor.',
      action: 'btn-add-coffee',
      label: 'Adicionar cafe',
    });
    return;
  }
  coffeeGrid.innerHTML = state.coffees
    .map((c) => {
      const id = safeId(c.id);
      const scaScore = Number(c.sca_score);
      const photoUrl = c.photo_url ? escapeHTML(c.photo_url) : '';
      return `
            <div class="coffee-card">
                <button class="coffee-card-fav" onclick="window.coffeeActions.toggleFav(${id},
    ${c.is_favorite})">${c.is_favorite ? '&#9733;' : '&#9734;'}</button>
                <button type="button" class="coffee-card-img-wrapper" aria-label="Alterar foto de ${escapeHTML(c.name)}"
    onclick="window.coffeeActions.triggerPhotoUpload(${id})">
                ${photoUrl ? `<img data-photo="${photoUrl}" alt="${escapeHTML(c.name)}" loading="lazy" decoding="async">` : '<span class="placeholder-icon">&#9749;</span>'}
                ${Number.isFinite(scaScore) ? `<span class="coffee-card-sca">SCA ${escapeHTML(scaScore.toFixed(1))}</span>` : ''}
                <span class="photo-action">${photoUrl ? 'Trocar foto' : 'Adicionar foto'}</span>
                </button>
                <div class="coffee-card-content">
                <h3 class="coffee-card-title">${escapeHTML(c.name)}</h3>
                <div class="coffee-card-roastery">${escapeHTML(c.roastery)}</div>
                <div class="coffee-meta-grid">
                    <div><b>Origem:</b> ${escapeHTML(c.origin)}</div>
                    <div><b>Região:</b> ${escapeHTML(c.region || 'N/A')}</div>
                    <div><b>Variedade:</b> ${escapeHTML(c.variety || 'N/A')}</div>
                    <div><b>Torra:</b> ${escapeHTML(c.roast_level || 'N/A')}</div>
                    <div><b>Processo:</b> ${escapeHTML(c.process || 'N/A')}</div>
                    <div><b>Altitude:</b> ${escapeHTML(c.altitude || 'N/A')}</div>
                </div>
                <div class="coffee-notes-tags">${escapeHTML(c.sensory_notes || 'Sem notas sensoriais cadastradas.')}</div>
                <div class="coffee-card-actions">
                    <button class="btn btn-sm btn-share"
    onclick="window.shareCoffeeLabItem('coffee', ${id})">Compartilhar</button>
                    <button class="btn btn-sm btn-secondary"
    onclick="window.coffeeActions.openEditModal(${id})">Editar</button>
                    <button class="btn-danger-text"
    onclick="window.coffeeActions.deleteCoffee(${id})">Excluir</button>
                </div>
                </div>
            </div>
            `;
    })
    .join('');
  photoObserver.disconnect();
  coffeeGrid.querySelectorAll('img[data-photo]').forEach((img) => photoObserver.observe(img));
}

window.coffeeActions = {
  toggleFav: async (id, status) => {
    try {
      const result = await apiFetch(`/api/coffees/${id}`, {
        method: 'PUT',
        body: { is_favorite: !status },
      });
      if (!showMutationResult(result, 'Alteracao salva!')) return;
      fetchAndRenderCoffees();
    } catch (e) {
      showToast(e.message, 'error');
    }
  },
  deleteCoffee: async (id) => {
    if (confirm('Deletar este café permanentemente?')) {
      try {
        const result = await apiFetch(`/api/coffees/${id}`, { method: 'DELETE' });
        if (!showMutationResult(result, 'Removido')) return;
        fetchAndRenderCoffees();
      } catch (e) {
        showToast(e.message, 'error');
      }
    }
  },
  triggerPhotoUpload: (id) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/jpeg,image/png,image/webp';
    i.onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const fd = new FormData();
      fd.append('file', f);
      try {
        checkPhoto(f);
        showToast('Enviando foto…', 'info');
        await apiFetch(`/api/coffees/${id}/photo`, { method: 'POST', body: fd });
        showToast('Foto salva!');
        fetchAndRenderCoffees();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    i.click();
  },
  openEditModal: (id) => {
    const c = state.coffees.find((item) => item.id === id);
    if (!c) return;
    document.getElementById('form-coffee-id').value = c.id;
    document.getElementById('coffee-name-input').value = c.name;
    document.getElementById('coffee-roastery-input').value = c.roastery;
    document.getElementById('coffee-origin-input').value = c.origin;
    document.getElementById('coffee-region-input').value = c.region || '';
    document.getElementById('coffee-variety-input').value = c.variety || '';
    document.getElementById('coffee-process-input').value = c.process || '';
    document.getElementById('coffee-altitude-input').value = c.altitude || '';
    document.getElementById('coffee-roast-input').value = c.roast_level || '';
    document.getElementById('coffee-roastdate-input').value = c.roast_date || '';
    document.getElementById('coffee-sensory-input').value = c.sensory_notes || '';
    document.getElementById('coffee-sca-input').value = c.sca_score || '';
    coffeeModal.classList.remove('hidden');
  },
};

document.getElementById('coffee-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('form-coffee-id').value;
  const body = {
    name: document.getElementById('coffee-name-input').value,
    roastery: document.getElementById('coffee-roastery-input').value,
    origin: document.getElementById('coffee-origin-input').value,
    region: document.getElementById('coffee-region-input').value || null,
    variety: document.getElementById('coffee-variety-input').value || null,
    process: document.getElementById('coffee-process-input').value || null,
    altitude: document.getElementById('coffee-altitude-input').value || null,
    roast_level: document.getElementById('coffee-roast-input').value || null,
    roast_date: document.getElementById('coffee-roastdate-input').value || null,
    sensory_notes: document.getElementById('coffee-sensory-input').value || null,
    sca_score: document.getElementById('coffee-sca-input').value
      ? parseFloat(document.getElementById('coffee-sca-input').value)
      : null,
  };

  try {
    if (id) {
      const result = await apiFetch(`/api/coffees/${id}`, { method: 'PUT', body });
      if (!showMutationResult(result, 'Café atualizado!')) {
        closeModal(coffeeModal);
        return;
      }
    } else {
      const result = await apiFetch('/api/coffees', { method: 'POST', body });
      if (!showMutationResult(result, 'Café adicionado!')) {
        closeModal(coffeeModal);
        return;
      }
    }
    closeModal(coffeeModal);
    fetchAndRenderCoffees();
  } catch (err) {
    if (err.message === 'OFFLINE_NO_CACHE') {
      showToast('Este conteúdo ainda não foi salvo para uso offline.', 'error');

      return;
    }

    showToast(err.message, 'error');
  }
});

document.getElementById('btn-add-coffee')?.addEventListener('click', () => {
  document.getElementById('coffee-form').reset();
  document.getElementById('form-coffee-id').value = '';
  coffeeModal.classList.remove('hidden');
});

document
  .getElementById('modal-coffee-close')
  ?.addEventListener('click', () => coffeeModal.classList.add('hidden'));

['coffee-search', 'filter-process', 'filter-roast', 'sort-coffees'].forEach((id) =>
  document.getElementById(id)?.addEventListener('input', fetchAndRenderCoffees),
);

document.getElementById('btn-filter-fav')?.addEventListener('click', function () {
  state.filterFav = !state.filterFav;
  this.classList.toggle('active', state.filterFav);
  fetchAndRenderCoffees();
});

export { coffeeGrid, fetchAndRenderCoffees };
