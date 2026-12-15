import { showToast } from './ui.js';

// A single listener also handles cards inserted after pagination or filtering.
export function bindActions(root, attribute, handlers) {
  root.addEventListener('click', async event => {
    const button = event.target.closest('button[' + attribute + ']');
    if (!button || !root.contains(button) || button.disabled) return;
    const name = button.getAttribute(attribute);
    const id = Number(button.dataset.itemId);
    if (!Object.hasOwn(handlers, name) || !Number.isSafeInteger(id) || id < 1) return;
    button.disabled = true;
    try { await handlers[name](id, button); }
    catch (error) { showToast(error.message || 'Não foi possível concluir a ação.', 'error'); }
    finally { button.disabled = false; }
  });
}
