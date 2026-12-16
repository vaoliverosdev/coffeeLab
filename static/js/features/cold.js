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
    <label>Avisos da Moka<select id="ice-notify">
      <option value="-1">Desativados</option><option value="0">Só na filtragem</option>
      <option value="1">A cada hora</option><option value="2">A cada 2 horas</option>
      <option value="4">A cada 4 horas</option></select></label>
    <div id="ice-quiet-options" hidden><label class="ice-notify"><input type="checkbox" id="ice-quiet" checked> Silenciar andamento das 22h às 7h</label>
    <small>O aviso de filtragem continua ativo nesse período.</small></div>
    <small>Ative o push nas notificações para receber com o app fechado. O café sai do estoque ao iniciar.</small>`;
}

document.addEventListener('change', event=>{
  if (event.target.id === 'ice-notify') el('ice-quiet-options').hidden = +event.target.value <= 0;
});

export function updateEnd() {
  const start = Date.parse(el('ice-start').value);
  el('ice-end').textContent = Number.isFinite(start)
    ? 'Filtrar em ' + stamp(start + Number(el('ice-duration').value)*3600000) : '';
}

export async function beginCold(recipe, coffee, dose, water, form) {
  if (!navigator.onLine) throw Error('Conecte-se para confirmar o saldo antes de iniciar.');
  const data = { ...coldSettings(recipe), coffee_id:coffee.coffee_id, recipe_id:recipe.id, dose, water,
    minutes: Math.round(Number(el('ice-duration').value)*60),
    started_at:new Date(el('ice-start').value).toISOString(), notify:+el('ice-notify').value >= 0,
    interval_hours:Math.max(0,+el('ice-notify').value),
    quiet:+el('ice-notify').value > 0 && el('ice-quiet').checked,
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' };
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
const prep = el('cold-prep');
function mascot(phase) {
  const mouth = ['M31 50q6 6 12 0','M32 50q5 -3 10 0','M29 49q8 15 16 0Z'][phase];
  return `<svg class="ice-moka" viewBox="0 0 108 96" aria-hidden="true">
    <path stroke="#68341e" stroke-width="9" stroke-linecap="round" d="M32 75v10h-5M53 75v10h5M72 63l13 -7M19 56L7 ${phase===2?31:66}"/>
    <ellipse cx="46" cy="45" rx="31" ry="40" transform="rotate(32 46 45)" fill="#612b1b"/>
    <path d="M60 6C84 37 21 50 31 83C7 50 74 34 60 6" fill="#ffb454"/>
    <path d="M15 31h44" stroke="#ffc575" stroke-width="4"/>
    <path d="M16 31h19q-1 23 -19 7ZM39 31h19q-1 23 -19 7Z" fill="#091d2a" stroke="#ffc575" stroke-width="2"/>
    <path d="${mouth}" stroke="#fff4db" stroke-width="3" fill="${phase===2?'#fff4db':'none'}" stroke-linecap="round"/>
    <path d="M91 49l6 -22h7M79 44h22l-4 27H83Z" stroke="#c8ffff" fill="#ab572c" stroke-width="3"/>
    <path d="M84 49h6v6h-6ZM92 53h5v5h-5Z" fill="#ffefd6"/>
    <text x="77" y="22" font-size="18" fill="#ffd099">${['✦','…','✧!'][phase]}</text></svg>`;
}
const dialog = document.createElement('dialog');
dialog.id = 'cold-dialog';
dialog.setAttribute('aria-labelledby','cold-title');
document.body.append(dialog);
let batches = [];
let sequence = 0;
let interval;
function tick() {
  for (const batch of batches) {
    const due = Date.parse(batch.due), now = Date.now();
    const remaining = Math.max(0, Math.ceil((due-now)/1000));
    const progress = Math.max(0, Math.min(1, 1-(due-now)/(due-Date.parse(batch.started))));
    const phase = progress===1 ? 2 : progress>=0.5 ? 1 : 0;
    for (const node of document.querySelectorAll('[data-ice-key="'+CSS.escape(batch.key)+'"]')) {
      node.querySelector('output').textContent = remaining ? clock(remaining) : 'Hora de filtrar!';
      node.querySelector('progress').value = progress;
      node.querySelector('.ice-percent').textContent = Math.floor(progress*100)+'%';
      if (node.dataset.phase !== String(phase)) {
        node.dataset.phase = phase;
        node.querySelector('.ice-face').innerHTML = mascot(phase);
        node.querySelector('.ice-caption').textContent = ['Restantes · em infusão','Restantes · segunda metade','Tempo de infusão concluído'][phase];
      }
    }
  }
}

function render() {
  clearInterval(interval);
  const detailKey=dialog.querySelector('.ice-detail')?.dataset.iceKey;
  if (dialog.open && detailKey && (!batches.some(b=>b.key===detailKey) ||
      getOfflineQueue().some(row=>row.endpoint==='/api/cold/'+detailKey+'/finish'))) dialog.close();
  document.querySelector('.quick-nav [data-view="recipes"]')?.classList.toggle('ice-dot',!!batches.length);
  panel.hidden = prep.hidden = !batches.length;
  panel.innerHTML = batches.map(batch=>{
    const {coffee, request, recipe} = batch.plan;
    const queued = getOfflineQueue().some(row=>row.endpoint === '/api/cold/'+batch.key+'/finish');
    return `<article class="ice-card" data-ice-key="${esc(batch.key)}">
      <div class="ice-banner"><div><small>COLD BREW · ${esc(recipe.name)}</small>
      <h3>${esc(coffee)}</h3><output aria-live="off"></output><small class="ice-caption"></small></div><span class="ice-face"></span></div>
      <div class="ice-meter"><progress max="1" aria-label="Progresso da infusão"></progress><b class="ice-percent"></b></div>
      <p>${request.dose} g de café · ${request.water} g de água</p>
      <p>Início ${stamp(batch.started)} · Filtrar ${stamp(batch.due)}</p>
      ${queued ? '<p>Filtragem pendente · confira a sincronização.</p>' :
        '<button class="btn btn-primary" data-detail="'+esc(batch.key)+'">Ver preparo</button><button class="btn btn-secondary" data-finish="'+esc(batch.key)+'">Iniciar filtragem</button>'}
    </article>`;
  }).join('');
  prep.innerHTML = panel.innerHTML;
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
    if (navigator.onLine && navigator.serviceWorker) {
      const dates = rows.filter(b=>b.plan.request.notify).flatMap(b=>
        [...(b.plan.updates || []), b.due].map(t=>({
          time:Date.parse(t), started:Date.parse(b.started), due:Date.parse(b.due)
        })));
      navigator.serviceWorker.ready.then(reg=>{
        if (sequence===id && state.token===token) reg.active?.postMessage({type:'cold-times',dates});
      });
    }
  } catch {
    if (id === sequence && navigator.onLine) showToast('Não foi possível atualizar as infusões.', 'error');
  }
}

panel.onclick = prep.onclick = dialog.onclick = event=>{
  const detail = event.target.closest('[data-detail]');
  if (detail) {
    const item = batches.find(row=>row.key===detail.dataset.detail);
    if (!item) return;
    const r = item.plan.request;
    dialog.replaceChildren(detail.closest('article').cloneNode(true));
    const card = dialog.firstElementChild;
    card.classList.add('ice-detail');
    card.removeAttribute('data-phase');
    card.querySelector('h3').id='cold-title';
    card.querySelector('[data-detail]').remove();
    card.querySelector('[data-finish]').insertAdjacentHTML('beforebegin',
      `<p>${esc(r.style)} · Filtro de ${esc(r.filtration)} · ${r.minutes/60} h</p>
       <p>${esc(item.plan.recipe.grind_size || 'Moagem livre')} · Diluição ${r.dilution} ml</p>
       <p>Avisos: ${!r.notify?'desativados':r.interval_hours?'a cada '+r.interval_hours+' h e ao filtrar':'só na filtragem'}${r.quiet?' · pausa 22h–7h':''}</p>`);
    card.insertAdjacentHTML('beforeend','<button class="btn btn-primary" id="ice-close">Voltar</button>');
    el('ice-close').onclick=()=>dialog.close();
    tick();
    dialog.showModal();
    return;
  }
  const key = event.target.closest('[data-finish]')?.dataset.finish;
  const batch = batches.find(row=>row.key===key);
  if (!batch) return;
  const {request:r,coffee,recipe} = batch.plan;
  if (dialog.open) dialog.close();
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
  else if (batches.length || ['#/dashboard','#/recipes'].includes(location.hash)) { render(); loadCold(); }
});
window.addEventListener('coffee:queue',()=>{ if (batches.length) render(); });
