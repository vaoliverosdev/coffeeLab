import { parseStep } from './brew-steps.js';
import { state } from '../shared/state.js';
import { apiFetch } from '../shared/api.js';
import { escapeHTML as esc, showToast, isQueuedResponse } from '../shared/ui.js';
import { getOfflineQueue } from '../offline/queue.js';

const el = id => document.getElementById(id);
const image = '<img src="/static/icons/moka-iced.webp" alt="Moka com café gelado" width="86" height="86">';
const stamp = value => new Date(value).toLocaleString('pt-BR', {
  day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'
});
const clock = seconds => [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
  .map(n => String(n).padStart(2,'0')).join(':');
const localTime = () => new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);

export function coldSettings(recipe) {
  const lines = Array.isArray(recipe.steps) ? recipe.steps : [];
  const read = prefix => lines.find(line=>line.startsWith(prefix))?.slice(prefix.length);
  const seconds = lines.reduce((sum,line)=>sum+(parseStep(line).seconds || 0),0);
  return {
    style:read('Estilo: ') || 'Pronto para beber',
    filtration:read('Filtro: ') || 'Papel',
    dilution:parseFloat(read('Diluição: ')) || 0,
    minutes:Math.min(2880,Math.max(15,Math.round(seconds/900)*15 || 720)),
  };
}

export function coldPlan(recipe) {
  const settings = coldSettings(recipe);
  return `<div class="ice-banner">${image}<div><b>${esc(settings.style)}</b>
    <small>${settings.minutes/60} h · Filtro de ${esc(settings.filtration.toLowerCase())}</small></div></div>
    <label>Início da infusão<input required type="datetime-local" id="ice-start" value="${localTime()}"></label>
    <label>Tempo na geladeira (h)<input required type="number" min="0.25" max="48" step="0.25" id="ice-duration" value="${settings.minutes/60}"></label>
    <strong id="ice-end"></strong>
    <label class="ice-notify"><input type="checkbox" id="ice-notify"> Lembrar de filtrar</label>
    <small>Ative o push nas notificações para receber com o app fechado. O café sai do estoque ao iniciar.</small>`;
}

export function updateEnd() {
  const start = Date.parse(el('ice-start').value);
  el('ice-end').textContent = Number.isFinite(start)
    ? 'Filtrar em ' + stamp(start + Number(el('ice-duration').value)*3600000) : '';
}

export async function beginCold(recipe, coffee, dose, water, form) {
  if (!navigator.onLine) throw Error('Conecte-se para confirmar o saldo antes de iniciar.');
  const data = { ...coldSettings(recipe), coffee_id:coffee.coffee_id, recipe_id:recipe.id, dose, water,
    minutes: Math.round(Number(el('ice-duration').value)*60),
    started_at:new Date(el('ice-start').value).toISOString(), notify:el('ice-notify').checked };
  form.dataset.operation ||= crypto.randomUUID();
  const batch = await apiFetch('/api/cold',{method:'POST',body:{...data,operation_id:form.dataset.operation}});
  if (form !== el('brew-plan')) return;
  form.closest('dialog').close();
  showToast('Infusão iniciada. Filtre em ' + stamp(batch.due));
  window.dispatchEvent(new Event('coffee:consumed'));
  location.hash = '#/dashboard';
  await loadCold();
}

const panel = el('cold-active');
const dialog = document.createElement('dialog');
dialog.id = 'cold-dialog';
dialog.setAttribute('aria-labelledby','cold-title');
document.body.append(dialog);
let batches = [];
let sequence = 0;
let interval;
function tick() {
  for (const batch of batches) {
    const node = el('ice-'+batch.key);
    if (!node) continue;
    const due = Date.parse(batch.due);
    const remaining = Math.max(0,Math.ceil((due-Date.now())/1000));
    node.querySelector('output').textContent = remaining ? clock(remaining) : 'Hora de filtrar!';
    node.querySelector('progress').value = 1 - Math.max(0,due-Date.now())/(due-Date.parse(batch.started));
  }
}

function render() {
  clearInterval(interval);
  panel.hidden = !batches.length;
  panel.innerHTML = batches.map(batch=>{
    const {coffee, request, recipe} = batch.plan;
    const queued = getOfflineQueue().some(row=>row.endpoint === '/api/cold/'+batch.key+'/finish');
    return `<article class="ice-card" id="ice-${esc(batch.key)}">
      <div class="ice-banner"><div><small>COLD BREW · ${esc(recipe.name)}</small>
      <h3>${esc(coffee)}</h3><output></output></div>${image}</div>
      <progress max="1" aria-label="Progresso da infusão"></progress>
      <p>${request.dose} g de café · ${request.water} g de água</p>
      <p>Início ${stamp(batch.started)} · Filtrar ${stamp(batch.due)}</p>
      ${queued ? '<p>Filtragem pendente · confira a sincronização.</p>' :
        '<button class="btn btn-primary" data-finish="'+esc(batch.key)+'">Ver preparo e filtrar</button>'}
    </article>`;
  }).join('');
  tick();
  if (batches.length && !document.hidden) interval = setInterval(tick,1000);
}

export async function loadCold() {
  if (!state.token) return;
  const id = ++sequence, token = state.token;
  try {
    const rows = await apiFetch('/api/cold');
    if (id !== sequence || token !== state.token) return;
    batches = rows;
    render();
    if (navigator.onLine) navigator.serviceWorker?.controller?.postMessage({
      type:'cold-times', dates:rows.filter(b=>b.plan.request.notify).map(b=>Date.parse(b.due))
    });
  } catch {
    if (id === sequence && navigator.onLine) showToast('Não foi possível atualizar as infusões.', 'error');
  }
}

panel.onclick = event=>{
  const key = event.target.closest('[data-finish]')?.dataset.finish;
  const batch = batches.find(row=>row.key===key);
  if (!batch) return;
  const {request:r,coffee,recipe} = batch.plan;
  const finished = new Date();
  const elapsed = Math.max(0,Math.floor((finished-Date.parse(batch.started))/1000));
  dialog.innerHTML = `<form id="ice-form"><div class="ice-banner">${image}<div>
    <h2 id="cold-title">Filtrar Cold Brew</h2><strong>${esc(coffee)}</strong></div></div>
    <p>${esc(r.style)} · Filtro de ${esc(r.filtration.toLowerCase())} · ${esc(recipe.grind_size || 'Moagem livre')}</p>
    <p>${r.water} g de água · ${r.minutes/60} h planejadas</p>
    <strong>Tempo até a filtragem · ${clock(elapsed)}</strong>
    <div class="ice-pair">
      <label>Filtrado (ml)<input id="ice-yield" type="number" required min="0.1" max="10000" step="0.1" inputmode="decimal"></label>
      <label>Diluição (ml)<input id="ice-dilute" type="number" required min="0" max="10000" step="0.1" value="${Number(r.dilution)}"></label>
    </div>
    <output id="ice-final">Informe o volume filtrado</output>
    <label>Avaliação<select id="ice-rating"><option value="">Sem nota</option>
      ${[5,4,3,2,1].map(n=>'<option value="'+n+'">'+'★'.repeat(n)+'</option>').join('')}</select></label>
    <label>Observações<textarea id="ice-notes" maxlength="1000" rows="2"></textarea></label>
    <small role="alert" id="ice-status"></small>
    <button class="btn btn-primary" type="submit">Finalizar Cold Brew</button>
    <button class="btn btn-secondary" type="button" id="ice-back">Continuar infusão</button>
    <button type="button" id="ice-discard" class="btn-danger-text">Descartar infusão</button>
  </form>`;
  const form = el('ice-form');
  form.oninput = () => {
    el('ice-final').textContent = 'Volume final · ' + (+el('ice-yield').value + +el('ice-dilute').value).toLocaleString('pt-BR')+' ml';
  };
  el('ice-back').onclick = () => dialog.close();
  const save = async discard => {
    if (form.dataset.busy) return;
    if (discard && !confirm('Descartar sem registrar o preparo? O café utilizado não volta ao estoque.')) return;
    if (!discard && finished < new Date(batch.due) && !confirm('Filtrar antes do tempo planejado?')) return;
    const body = discard ? undefined : {finished_at:finished.toISOString(), filtered:+el('ice-yield').value,
      dilution:+el('ice-dilute').value, rating:+el('ice-rating').value || null, notes:el('ice-notes').value};
    form.dataset.busy='1';
    try {
      const result = await apiFetch('/api/cold/'+key+(discard?'':'/finish'),{method:discard?'DELETE':'PUT',body});
      if (form !== el('ice-form')) return;
      dialog.close();
      if (isQueuedResponse(result)) render();
      else {
        showToast(discard?'Infusão descartada.':'Cold Brew salvo! Você pode avaliar no histórico.');
        window.dispatchEvent(new Event('coffee:brewed'));
      }
      await loadCold();
    } catch(err) { if (form === el('ice-form')) el('ice-status').textContent=err.message; }
    finally { delete form.dataset.busy; }
  };
  form.onsubmit = e=>{e.preventDefault();save(false)};
  el('ice-discard').onclick = ()=>save(true);
  dialog.showModal();
};

window.addEventListener('coffee:logout',()=>{
  sequence++;
  batches=[];
  render();
  dialog.close();
  dialog.replaceChildren();
  navigator.serviceWorker?.controller?.postMessage({type:'cold-times',dates:[]});
});
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) clearInterval(interval);
  else if (location.hash === '#/dashboard') { render(); loadCold(); }
});
window.addEventListener('coffee:queue',()=>{ if (batches.length) render(); });
