import { state } from '../shared/state.js';
import { apiFetch } from '../shared/api.js';
import { logout } from './session.js';
import { removeAccountCache, getCurrentUserCacheKey } from '../offline/cache.js';

const byId = id => document.getElementById(id);
const panel = byId('devices-panel');
const list = byId('devices-list');
const erase = byId('erase-panel');
const form = byId('erase-form');
const status = text => { byId('privacy-status').textContent = text; };
const explain = error => status(navigator.onLine ? error.message : 'Conecte-se à internet para continuar.');
const date = iso => new Date(iso+'Z').toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});

async function devices() {
  list.replaceChildren();
  if (!panel.open || !state.token) return;
  status('Consultando sessões…');
  try {
    const rows = await apiFetch('/api/auth/sessions',{cache:'no-store'});
    status('');
    list.replaceChildren();
    for (const row of rows) {
      const article = document.createElement('article');
      const name = document.createElement('strong');
      name.textContent = row.label + (row.current ? ' · Esta sessão' : '');
      const detail = document.createElement('small');
      detail.textContent = 'Entrada em '+date(row.created)+' · Expira em '+date(row.expires);
      article.append(name, detail);
      if (!row.current) {
        const button = document.createElement('button');
        button.className = 'btn btn-secondary';
        button.textContent = 'Encerrar sessão';
        button.onclick = async () => {
          if (!confirm('Encerrar o acesso de '+row.label+'?')) return;
          button.disabled = true;
          try {
            await apiFetch('/api/auth/sessions/'+row.id,{method:'DELETE'});
            article.remove();
            status('Sessão encerrada.');
          } catch (error) { explain(error); button.disabled = false; }
        };
        article.append(button);
      }
      list.append(article);
    }
  } catch (error) { explain(error); }
}
panel.addEventListener('toggle',devices);
byId('export-data').onclick = async event => {
  const token = state.token;
  const button = event.currentTarget;
  button.disabled = true;
  status('Preparando seu arquivo…');
  try {
    const response = await fetch('/api/auth/export',{cache:'no-store',headers:{Authorization:'Bearer '+token}});
    if (response.status === 401 && token === state.token) logout();
    if (!response.ok) throw Error((await response.json()).detail);
    const blob = await response.blob();
    if (!token || token !== state.token) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'coffee-lab-'+new Date().toISOString().slice(0,10)+'.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    status('Arquivo preparado. Confira os downloads do navegador.');
  } catch (error) { explain(error); }
  finally { button.disabled = false; }
};

erase.addEventListener('toggle', () => {
  form.reset();
  const google = state.user?.password_login_enabled === false;
  byId('erase-with-password').hidden = google;
  byId('erase-with-google').hidden = !google;
  byId('erase-password').required = !google;
});

let busy = false;
async function removeAccount(proof) {
  if (!state.token || busy || !erase.open || !form.reportValidity()) return;
  if (!confirm('Excluir para sempre a conta de '+state.user.email+'? Não é possível desfazer.')) return;
  const owner = getCurrentUserCacheKey();
  const token = state.token;
  busy = true;
  status('Excluindo a conta…');
  try {
    await apiFetch('/api/auth/account',{method:'DELETE',body:{confirm:byId('erase-text').value,...proof}});
    const queue = 'coffee_lab_offline_queue:'+owner;
    for (const key of [queue,queue+':last',queue+':lease','coffee_lab_brew_'+owner,
        ...['notification_settings','notifications_sent','notifications_dismissed'].map(k=>'coffee_lab_'+k+':'+owner)]) {
      localStorage.removeItem(key);
    }
    if (token === state.token) logout();
    try { await removeAccountCache(owner); }
    catch { alert('Conta excluída. Limpe os dados deste site para apagar o cache local.'); }
    location.reload();
  } catch (error) { explain(error); }
  finally { busy=false; byId('erase-password').value=''; }
}
form.onsubmit = event => {
  event.preventDefault();
  if (state.user?.password_login_enabled !== false) removeAccount({password:byId('erase-password').value});
};
export const removeWithGoogle = credential => removeAccount({credential});

function reset() {
  panel.open = erase.open = byId('export-panel').open = false;
  list.replaceChildren();
  form.reset();
  status('');
}
window.addEventListener('coffee:logout',reset);
window.addEventListener('hashchange',reset);
