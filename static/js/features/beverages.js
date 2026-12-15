import { bindActions } from '../shared/actions.js';
import { withSubmission } from '../shared/ui.js';
import { state } from '../shared/state.js';
import {
  showToast,
  escapeHTML,
  safeId,
  emptyStateHTML,
  showMutationResult,
  openModal,
  closeModal,
} from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

async function fetchAndRenderBeverages() {
  if (!state.token) return;
  try {
    const beverages = await apiFetch('/api/beverages');
    const list = document.getElementById('beverages-list');
    if (!list) return;

    if (!beverages || beverages.length === 0) {
      list.innerHTML = emptyStateHTML({
        title: 'Crie sua primeira bebida',
        copy: 'Anote as proporções de café, leite e gelo para repetir sua combinação favorita.',
        action: 'btn-open-beverage-modal',
        label: 'Criar bebida',
      });
      return;
    }

    list.innerHTML = beverages
      .map((b) => {
        const id = safeId(b.id);
        return `
            <div class="card" style="border-top: 4px solid ${b.is_cold ? '#3b82f6' : '#ef4444'};">
                <div style="display: flex; justify-content: space-between; align-items: start;">
                    <h3 style="margin-bottom: 4px;">${b.is_cold ? '<svg class="inline-icon" aria-hidden="true"><use href="#lab-beverages"></use></svg>' : '<svg class="inline-icon" aria-hidden="true"><use href="#lab-recipes"></use></svg>'} ${escapeHTML(b.name)}</h3>
                    <div style="display:flex; gap: 6px;">
                        <button data-story="beverage" data-item-id="${id}" class="btn btn-sm btn-share" style="width:auto;">Compartilhar</button>
                        <button data-beverage="editBeverage" data-item-id="${id}" class="btn btn-sm btn-secondary" style="width:auto;">Editar</button>
                        <button data-beverage="deleteBeverage" data-item-id="${id}" style="background: none; border: none; cursor: pointer; color: #ef4444; font-weight: bold;">x</button>
                    </div>
                </div>
                <p style="font-size: 13px; color: var(--text-secondary); margin-bottom: 12px;">${escapeHTML(b.ingredients || 'Sem ingredientes listados')}</p>
                <div style="display: flex; gap: 16px; font-size: 13px; font-weight: 500; margin-bottom: 12px;">
                    <span>Shots: ${escapeHTML(b.espresso_shots)}</span>
                    <span>Vol: ${b.total_volume_ml ? escapeHTML(b.total_volume_ml) + 'ml' : '--'}</span>
                </div>
                ${b.description ? `<p style="font-size: 14px; padding-top: 12px; border-top: 1px solid var(--border);">${escapeHTML(b.description)}</p>` : ''}
            </div>
        `;
      })
      .join('');
  } catch (err) {
    showToast(err.message || 'Erro ao carregar bebidas', 'error');
  }
}

document.getElementById('btn-open-beverage-modal')?.addEventListener('click', () => {
  const modal = document.getElementById('modal-beverage');
  document.getElementById('bev-id').value = '';
  document.getElementById('beverage-form')?.reset();
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex'; // Garante visibilidade em qualquer padrão CSS
  }
});

const formBeverage = document.getElementById('beverage-form');

if (formBeverage) {
  formBeverage.addEventListener('submit', withSubmission(async (e) => {
    e.preventDefault();
    const id = document.getElementById('bev-id').value;
    const payload = {
      name: document.getElementById('bev-name').value,
      ingredients: document.getElementById('bev-ingredients').value,
      is_cold: document.getElementById('bev-iscold').checked,
      espresso_shots: parseInt(document.getElementById('bev-shots').value) || 0,
      total_volume_ml: document.getElementById('bev-volume').value
        ? parseInt(document.getElementById('bev-volume').value)
        : null,
      description: document.getElementById('bev-desc').value,
    };
    try {
      const result = await apiFetch(id ? `/api/beverages/${id}` : '/api/beverages', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      if (!showMutationResult(result, id ? 'Bebida atualizada!' : 'Bebida adicionada ao menu!')) {
        closeModal(document.getElementById('modal-beverage'));
        return;
      }
      formBeverage.reset();
      document.getElementById('bev-id').value = '';
      fetchAndRenderBeverages();

      // Fechamento padronizado da modal
      const modal = document.getElementById('modal-beverage');
      if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
      }
    } catch (err) {
      showToast(err.message || 'Erro ao salvar bebida', 'error');
    }
  }));
}

const deleteBeverage = async (id) => {
  if (!confirm('Tem certeza que deseja excluir esta bebida?')) return;
  try {
    const result = await apiFetch(`/api/beverages/${id}`, { method: 'DELETE' });
    if (!showMutationResult(result, 'Bebida excluida!')) return;
    fetchAndRenderBeverages();
  } catch (err) {
    showToast(err.message || 'Erro ao excluir bebida', 'error');
  }
};

const editBeverage = async (id) => {
  try {
    const beverages = await apiFetch('/api/beverages');
    const beverage = Array.isArray(beverages) ? beverages.find((b) => b.id === id) : null;
    if (!beverage) {
      showToast('Bebida não encontrada.', 'error');
      return;
    }

    document.getElementById('bev-id').value = beverage.id;
    document.getElementById('bev-name').value = beverage.name || '';
    document.getElementById('bev-ingredients').value = beverage.ingredients || '';
    document.getElementById('bev-iscold').checked = Boolean(beverage.is_cold);
    document.getElementById('bev-shots').value = beverage.espresso_shots ?? 1;
    document.getElementById('bev-volume').value = beverage.total_volume_ml ?? '';
    document.getElementById('bev-desc').value = beverage.description || '';
    openModal(document.getElementById('modal-beverage'));
  } catch (err) {
    showToast(err.message || 'Erro ao abrir bebida', 'error');
  }
};

export { fetchAndRenderBeverages };

bindActions(document.getElementById('beverages-list'), 'data-beverage', {deleteBeverage, editBeverage});
