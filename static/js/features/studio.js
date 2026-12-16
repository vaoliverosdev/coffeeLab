import { beginCold, coldPlan, updateEnd } from './cold.js';
import { startExtraction } from './guided.js';
import { state } from '../shared/state.js';
import { apiFetch } from '../shared/api.js';
import { escapeHTML as esc, showToast } from '../shared/ui.js';
import { loadVendor } from '../shared/vendor.js';

const el = id => document.getElementById(id);
const panel = el('studio');
el('settings-nav').onclick = e => {
  const id = e.target.dataset.jump;
  if (id) el(id).scrollIntoView({block:'start'});
};
const dialog = el('lab-dialog');
const btn = (id, label) => `<button type="button" class="btn btn-secondary" id="${id}">${label}</button>`;
const input = (id, title, attrs) => `<label>${title}<input id="${id}" ${attrs}></label>`;
const fail = err => {
  if (dialog.open) el('lab-status').textContent = err.message;
  else showToast(err.message, 'error');
};

function popup(title, body) {
  dialog.innerHTML = `<header><h2 id="lab-title">${esc(title)}</h2>${btn('lab-close','Fechar')}</header>
    ${body}<div role="status" id="lab-status"></div>`;
  el('lab-close').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
}

window.addEventListener('coffee:logout', () => {
  dialog.close();
  dialog.replaceChildren();
  panel.replaceChildren();
});

window.addEventListener('coffee:repeat-cold', ({detail})=>plan(detail.recipe.id, detail));
export const plan = async (id, source, selectedRecipe) => {
  const previous = source?.recipe ? source : null;
  const r = previous ? {...previous.recipe,coffee_weight:previous.dose,water_weight:previous.water} :
    selectedRecipe ?? state.recipes.find(item => item.id === id);
  if (!r) return;
  const cold = r.method === 'Cold Brew';
  popup(r.name, `<p>${esc(r.method)} · ${esc(r.grind_size || 'Moagem livre')} ${r.water_temp ? '· '+r.water_temp+' °C' : ''}</p>
    <form id="brew-plan">
      <div class="bean-picker"><strong>Escolha o café</strong>
        <div id="brew-bean" role="group" aria-label="Cafés disponíveis">Buscando cafés…</div>
      </div>
      <div class="studio-row">${input('brew-grams','Café (g)',`type="number" step="0.1" min="0.1" max="1000" required value="${r.coffee_weight}"`)}
      ${input('brew-water','Água (g)',`type="number" step="0.1" min="0.1" max="10000" required value="${r.water_weight}"`)}</div>
      ${cold ? coldPlan(r) : ''}
      <output id="brew-total"></output>
      ${cold ? '' : '<small>A água acompanha a dose. Confira os volumes de cada etapa.</small>'}
      <button class="btn btn-primary" id="brew-confirm" disabled>${cold ? "Iniciar infusão" : "Confirmar e preparar"}</button>
    </form>`);
  const form = el('brew-plan');
  const select = el('brew-bean');
  const dose = el('brew-grams');
  const water = el('brew-water');
  const ratio = r.water_weight / r.coffee_weight;
  try {
    const stock = await apiFetch('/api/stock');
    if (form !== el('brew-plan') || !dialog.open) return;
    const options = stock.filter(i => i.current_quantity > 0 && i.coffee);
    let chosen = null;
    select.replaceChildren(...options.map(item => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'bean-choice';
      card.setAttribute('aria-pressed', 'false');
      card.innerHTML = '<strong>' + esc(item.coffee.name) + '</strong><small>' +
        esc(item.coffee.roastery || '') + '</small><span>' +
        item.current_quantity.toLocaleString('pt-BR') + ' g · ' + (item.is_opened ? 'Aberto' : 'Lacrado') + '</span>';
      card.onclick = () => {
        chosen = item;
        for (const option of select.children) option.setAttribute('aria-pressed', String(option === card));
        card.scrollIntoView({block:'nearest',inline:'center',behavior: 'auto'});
        update();
      };
      return card;
    }));
    if (!options.length) {
      el('lab-status').innerHTML = 'Sem grãos disponíveis. <a href="#/stock">Registrar compra</a>';
      el('lab-status').querySelector('a').onclick = () => dialog.close();
      return;
    }
    const bean = () => chosen;
    function update(event) {
      if (cold) updateEnd();
      if (event?.target === water) dose.value = (+water.value / ratio).toFixed(1);
      if (event?.target === dose) water.value = (+dose.value * ratio).toFixed(1);
      if (!chosen) {
        el('brew-total').textContent = options.length > 1 ? 'Deslize e toque no café que vai usar.' : 'Toque para selecionar o café.';
        el('brew-confirm').disabled = true;
        return;
      }
      const left = bean().current_quantity - Number(dose.value);
      el('brew-total').textContent = `${chosen.coffee.name} · 1:${ratio.toFixed(1).replace('.',',')} · ${left < 0 ? 'Estoque insuficiente' : 'Restarão ' + left.toFixed(1).replace('.',',') + ' g'}`;
      el('brew-confirm').disabled = left < 0 || !form.checkValidity();
    }
    form.oninput = update;
    form.onchange = e => {
      if (e.target === water && +dose.value) water.value = (+dose.value * ratio).toFixed(1);
      update();
    };
    update();
    if (previous) select.children[options.findIndex(i=>i.coffee_id===previous.coffee_id)]?.click();
    form.onsubmit = async event => {
      event.preventDefault();
      if (!chosen || el('brew-confirm').disabled) return;
      if (cold) {
        if (form.dataset.busy) return;
        form.dataset.busy='1';
        el('brew-confirm').disabled=true;
        try { await beginCold(r,bean(),+dose.value,+water.value,form); }
        catch(err) { if (form === el('brew-plan')) { fail(err); update(); } }
        finally { delete form.dataset.busy; }
        return;
      }
      dialog.close();
      startExtraction(id, {
        coffee_id: bean().coffee_id, selectedName: bean().coffee.name,
        coffee_weight: +dose.value, water_weight: +water.value,
      },selectedRecipe);
    };
  } catch (err) { fail(err); }
};

function shareLink(url) {
  el('lab-link').value = url;
  el('lab-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); el('lab-copy').textContent = 'Copiado'; }
    catch { el('lab-link').select(); }
  };
  const qr = el('lab-qr');
  loadVendor('qrcode.js').then(() => {
    const code = window.qrcode(0, 'M');
    code.addData(url);
    code.make();
    qr.innerHTML = code.createImgTag(5, 20, 'QR Code');
  }).catch(fail);
}

const linkBox = `<input aria-label="Link" readonly id="lab-link">${btn('lab-copy','Copiar link')}<div id="lab-qr"></div>`;
el('recipe-grid').addEventListener('click', async e => {
  const id = e.target.closest('[data-link-recipe]')?.dataset.linkRecipe;
  if (!id) return;
  const endpoint = '/api/studio/links/' + id;
  popup('Compartilhar receita', `<p>Qualquer pessoa com o link poderá copiar nome, descrição, medidas e etapas. Alterações futuras não mudam essa cópia.</p>
    ${btn('lab-create','Gerar ou ver link')} ${btn('lab-revoke','Revogar link')}<div id="lab-result"></div>`);
  const box = el('lab-result');
  el('lab-create').onclick = async () => {
    try {
      const {code} = await apiFetch(endpoint,{method:'POST'});
      if (box !== el('lab-result')) return;
      box.innerHTML = linkBox;
      shareLink(location.origin + '/?recipe=' + code);
    } catch (err) { fail(err); }
  };
  el('lab-revoke').onclick = async () => {
    try {
      await apiFetch(endpoint,{method:'DELETE'});
      dialog.close();
      showToast('Link revogado.');
    } catch (err) { fail(err); }
  };
});

async function visit() {
  const params = new URLSearchParams(location.search);
  const handle = params.get('barista');
  const code = params.get('recipe') || (state.token && sessionStorage.getItem('lab-import'));
  if (!handle && !code) return;
  if (handle && !/^[a-z0-9_]{3,24}$/.test(handle)) return;
  if (!handle && !/^[A-Za-z0-9_-]{32}$/.test(code)) return;
  history.replaceState(null,'',location.pathname + location.hash);
  sessionStorage.removeItem('lab-import');
  try {
    const url = handle ? 'public/'+encodeURIComponent(handle) : 'copy/'+encodeURIComponent(code);
    const viewer = state.token;
    const headers = handle && viewer ? {Authorization:'Bearer '+viewer} : {};
    const res = await fetch('/api/studio/'+url,{cache:'no-store',headers});
    if (!res.ok) throw new Error('Link indisponível ou revogado.');
    const data = await res.json();
    if (handle && state.token !== viewer) return;
    if (handle) {
      popup('@'+data.handle, `${cover(data)}<p>${esc(data.bio)}</p><b>${esc(data.methods)}</b>`);
      return;
    }
    popup(data.name, `<p>${esc(data.method)} · ${data.coffee_weight} g / ${data.water_weight} g</p>
      <p>${esc(data.description || '')}</p><ol>${(data.steps || []).map(s => `<li>${esc(s)}</li>`).join('')}</ol>
      ${btn('lab-import',state.token ? 'Importar receita' : 'Entrar para importar')}`);
    el('lab-import').onclick = async e => {
      if (!state.token) {
        sessionStorage.setItem('lab-import',code);
        dialog.close();
        return;
      }
      const button = e.currentTarget;
      button.disabled = true;
      try {
        const result = await apiFetch('/api/recipes',{method:'POST',body:data});
        dialog.close();
        showToast(result.offlineQueued ? 'Importação pendente.' : 'Receita importada!');
        location.hash = '#/recipes';
      } catch (err) { button.disabled = false; fail(err); }
    };
  } catch (err) { popup('Coffee Lab',esc(err.message)); }
}

window.addEventListener('coffee:signed-in', () => {
  if (sessionStorage.getItem('lab-import')) visit();
});
visit();

const cover = p => p.cover ? `<img class="lab-cover" alt="Capa" src="data:image/webp;base64,${p.cover}">` : '';
const metric = (n,label) => `<div><strong>${n}</strong><small>${label}</small></div>`;
const challenge = (label,value,goal) => `<div>${label} · ${Math.min(goal,value)}/${goal}
  <progress aria-label="${label}" max="${goal}" value="${value}"></progress></div>`;

async function refresh() {
  if (!state.token || location.hash !== '#/profile') return;
  try {
    const d = await apiFetch('/api/studio/me');
    const p = d.profile;
    panel.innerHTML = `${cover(p)}
      <div class="lab-level"><small>${p.handle ? '@'+esc(p.handle) : 'MINHA JORNADA'} · ${p.visible ? 'Público' : 'Privado'}</small>
        <h2>${d.level} · ${d.xp} XP</h2>
        ${d.next_xp ? `<progress aria-label="Experiência" max="${d.next_xp}" value="${d.xp}"></progress><small>Faltam ${d.next_xp-d.xp} XP para subir de nível</small>` : ''}
        <div class="lab-stats">${metric(d.count,'Preparos')}${metric(d.tastes,'Provas')}${metric(d.streak,'Dias seguidos')}</div>
      </div>
      <div class="studio-row">${btn('lab-avatar','Criar avatar')} ${p.visible ? btn('lab-public','Meu link') : ''}</div>
      <details ${p.handle ? '' : 'open'}><summary>Perfil de barista</summary>
        <form id="barista-info">
          ${input('lab-handle','Usuário · 3 a 24 letras minúsculas, números ou _',`required pattern="[a-z0-9_]{3,24}" maxlength="24" value="${esc(p.handle||'')}"`)}
          <label>Biografia<textarea id="lab-bio" maxlength="240">${esc(p.bio||'')}</textarea></label>
          ${input('lab-methods','Métodos favoritos',`maxlength="120" placeholder="V60, prensa francesa…" value="${esc(p.methods||'')}"`)}
          ${input('lab-cover','Foto de capa','type="file" accept="image/jpeg,image/png,image/webp"')}
          ${p.cover ? '<label><input type="checkbox" id="lab-remove"> Remover capa</label>' : ''}
          <label><input id="lab-visible" type="checkbox" ${p.visible?'checked':''}> Perfil público</label>
          <small>Ao ativar, qualquer pessoa com o link verá seu usuário, capa, bio e métodos. Seus cafés e estatísticas continuam privados. Suas publicações e comentários reaparecem na comunidade ao reativar o perfil público.</small>
          <button class="btn btn-primary">Salvar perfil de barista</button>
        </form>
      </details>
      <details open><summary>Conquistas e desafios</summary>
        <div class="lab-badges">${[[d.count,'Primeira xícara'],[d.count>=10,'10 preparos'],[d.tastes,'Degustador'],[d.tastes>=10,'10 degustações'],[d.count>=100,'100 preparos']].map(([ok,t])=>`<span class="${ok?'earned':''}">${ok?'★ ':'☆ '}${t}</span>`).join('')}</div>
        ${challenge('Semana · dias de preparo',d.week.days,3)}
        ${challenge('Mês · degustações',d.month.tastes,5)}
        <small>+10 XP por preparo e +5 por degustação. Datas em UTC. A semana começa na segunda.</small>
        <p>Meus cafés favoritos · ${esc(d.favorites.join(' · ') || 'Marque uma estrela em Cafés')}</p>
      </details>
      <details open><summary>Relatórios da Moka</summary>
        <div class="studio-row">${btn('report-week','Semana')}${btn('report-month','Mês')}${btn('report-year','Ano')}</div>
      </details>
      <details open><summary>Minha retrospectiva</summary>
        <div class="studio-row">${btn('lab-month','Este mês')}${btn('lab-year','Este ano')}</div>
      </details>`;
    el('lab-avatar').onclick = avatar;
    if (p.visible) el('lab-public').onclick = () => {
      popup('Meu perfil público',linkBox);
      shareLink(location.origin+'/?barista='+p.handle);
    };
    for (const k of ['week','month','year']) {
      el('report-'+k).onclick = () => openReport(k);
      if(k!=='week') el('lab-'+k).onclick = () => openReport(k,true,d);
    }
    el('barista-info').onsubmit = async e => {
      e.preventDefault();
      const button = e.submitter;
      const token = state.token;
      button.disabled = true;
      try {
        const file = el('lab-cover').files[0];
        const body = {handle:el('lab-handle').value, bio:el('lab-bio').value, methods:el('lab-methods').value,
          visible:el('lab-visible').checked, cover:el('lab-remove')?.checked ? '' : null};
        if (file) {
          const img = await createImageBitmap(file);
          const canvas = document.createElement('canvas');
          const scale = Math.min(1,1100/Math.max(img.width,img.height));
          canvas.width = img.width*scale;
          canvas.height = img.height*scale;
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
          img.close();
          body.cover = canvas.toDataURL('image/jpeg',.8).split(',')[1];
        }
        if (token !== state.token) return;
        await apiFetch('/api/studio/me',{method:'PUT',body});
        window.dispatchEvent(new Event('coffee:moderated'));
        showToast('Perfil de barista atualizado!');
        refresh();
      } catch (err) { fail(err); }
      finally { button.disabled = false; }
    };
  } catch (err) { panel.textContent = 'Perfil de barista indisponível. Confira a conexão.'; }
}
window.addEventListener('coffee:studio', refresh);

const palettes = [['#231311','#ac4024','#ffd38b'],['#061e27','#00746b','#bbffbe'],['#170e39','#694cb5','#ffcaed'],['#230d25','#ad2251','#ffdeca']];
function artwork(title, portrait, paint) {
  popup(title, `<canvas id="lab-art"></canvas><label>Paleta<select id="lab-palette"><option>Caramelo</option><option>Floresta</option><option>Lavanda</option><option>Pitaya</option></select></label>
    ${portrait?'':'<label>Símbolo<select id="lab-mark"><option>Grão</option><option>Xícara</option><option>Iniciais</option></select></label>'}
    ${btn('lab-use',portrait?'Baixar Story PNG':'Usar como foto')}`);
  const c = el('lab-art');
  c.width = portrait ? 1080 : 512;
  c.height = portrait ? 1920 : 512;
  const ctx = c.getContext('2d');
  function render() {
    const [a,b,z] = palettes[el('lab-palette').selectedIndex];
    const gradient = ctx.createLinearGradient(0,0,c.width,c.height);
    gradient.addColorStop(0,a);
    gradient.addColorStop(.7,b);
    gradient.addColorStop(1,a);
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle = z;
    ctx.textAlign = 'center';
    paint(ctx,z,a);
  }
  el('lab-palette').onchange = render;
  if (!portrait) el('lab-mark').onchange = render;
  render();
  return c;
}

function avatar() {
  const c = artwork('Criar avatar', false, (ctx,z,a) => {
    const mark = el('lab-mark').selectedIndex;
    if (mark === 2) {
      ctx.font = 'bold 184px sans-serif';
      const initials = (state.user?.name || 'Coffee Lab').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('');
      ctx.fillText(initials.toUpperCase(),256,323,375);
    } else if (mark === 1) {
      ctx.lineWidth = 22;
      ctx.strokeStyle = z;
      ctx.beginPath(); ctx.arc(343,245,55,0,Math.PI*2); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(115,192,235,166,[6,6,75,75]); ctx.fill();
      ctx.fillRect(105,375,288,14);
      for (const x of [184,235,286]) {
        ctx.beginPath(); ctx.moveTo(x,160); ctx.bezierCurveTo(x+33,126,x-30,125,x,88); ctx.stroke();
      }
    } else {
      ctx.beginPath(); ctx.ellipse(256,256,111,166,.63,0,Math.PI*2); ctx.fill();
      ctx.lineWidth=24; ctx.strokeStyle=a;
      ctx.beginPath(); ctx.moveTo(137,396); ctx.bezierCurveTo(145,220,370,305,372,111); ctx.stroke();
    }
  });
  el('lab-use').onclick = () => {
    const token = state.token;
    c.toBlob(blob => {
      if (!blob || token !== state.token) return;
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob],'avatar.png',{type:'image/png'}));
      const file = el('avatar-input');
      file.files = transfer.files;
      dialog.close();
      file.dispatchEvent(new Event('change'));
    });
  };
}

function recap(d,k) {
  const c = artwork('Retrospectiva',true,(ctx,z,ink) => {
    const m = d[k];
    el('lab-art').setAttribute('aria-label', (k==='year'?'Este ano':k==='week'?'Esta semana':'Este mês')+
      ' · '+m.brews+' preparos · '+m.days+' dias ativos · '+m.tastes+' degustações');
    const period = k === 'year' ? d.today.slice(0,4) : k==='week' ?
      'Semana de '+shortDay(m.start) : d.today.slice(5,7)+' / '+d.today.slice(0,4);
    function line(text,y,size,color=z) {
      ctx.fillStyle=color;
      ctx.font=`bold ${size}px sans-serif`;
      ctx.fillText(text,540,y,940);
    }
    line('Coffee Lab   /   '+period,256,48);
    line(k === 'year' ? 'Meu ano em café' : k==='week'?'Semana em café':'Meu mês em café',405,101,'#fff9ed');
    ctx.save();
    ctx.translate(540,850);
    for(let i=0;i<18;i++) {
      ctx.rotate(.125);
      ctx.strokeStyle = i%3 ? z : '#fff9ed';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(0,0,630-i*14,194+i*7,0,0,Math.PI*2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(540,850,292,0,Math.PI*2);
    ctx.fill();
    ctx.font='900 224px system-ui';
    ctx.fillStyle=z;
    ctx.fillText(String(m.brews),540,893,477);
    line(m.brews === 1 ? 'PREPARO' : 'PREPAROS',990,42,'#fff9ed');
    for(const [i,value,caption] of [
      [0,m.days,m.days === 1 ? 'DIA ATIVO' : 'DIAS ATIVOS'],
      [1,m.tastes,m.tastes === 1 ? 'DEGUSTAÇÃO' : 'DEGUSTAÇÕES']
    ]) {
      ctx.fillStyle=i ? z : '#fff9ed';
      ctx.fillRect(80+i*470,1330,450,205);
      ctx.fillStyle=ink;
      ctx.font='900 97px system-ui';
      ctx.fillText(value,305+i*470,1440,398);
      ctx.font='bold 31px system-ui';
      ctx.fillText(caption,305+i*470,1500,396);
    }
    line('+'+(10*m.brews+5*m.tastes)+' XP NO PERÍODO',1650,48);
    if(m.rated) {
      line(fmt(m.score)+' / 5  ·  '+m.rated+' com nota',1760,46,'#fff9ed');
      const top=m.methods[0];
      if(top) line(top.name+'  ·  '+fmt(top.score)+' / 5 ('+top.n+')',1830,40);
    }
  });
  el('lab-use').onclick = () => {
    const a = document.createElement('a');
    a.download='Coffee-Lab-'+k+'.png';
    a.href=c.toDataURL();
    a.click();
  };
}

const shortDay = day => day.split('-').reverse().join('/');
const fmt = n => n==null?'sem nota':n.toLocaleString('pt-BR',{maximumFractionDigits:2});
const evidence = n => n<3?'inicial':n<8?'moderada':'maior';
function ranking(label,rows) {
  if(!rows.length) return '';
  return '<h3>'+label+'</h3><ol>'+rows.map(r=>'<li>'+esc(r.name)+' · '+fmt(r.score)+
    '/5 · '+r.n+' com nota</li>').join('')+'</ol>';
}
function experiment(m) {
  const top=m.methods[0], base=m.best[0];
  if(!base) return 'Prepare o mesmo café duas vezes e dê uma nota a cada xícara para criar uma referência.';
  const lead=top?'Melhor média por método · '+top.name+' ('+fmt(top.score)+'/5). Confiança '+evidence(top.n)+
    ' pela quantidade de avaliações. ':'';
  return lead+'Preparo #'+base.id+(base.rating>=4?
    ' · Repita sem mudar a receita e veja se a nota se mantém.':
    ' · O que incomodou na xícara? Abra o diagnóstico para escolher um ajuste e compare as notas.');
}
async function openReport(k,story=false,fallback=null) {
  popup('Moka · Relatório','<p id="report-loading" role="status">Lendo seus preparos…</p>');
  const marker=el('report-loading'), token=state.token;
  const active=()=>dialog.open && marker.isConnected && token===state.token;
  let m;
  try { m=await apiFetch('/api/studio/reports/'+k,{cache:'no-store'}); }
  catch {
    if(!active()) return;
    if(story && fallback) {
      recap(fallback,k);
      el('lab-status').textContent='Resumo do perfil sem notas. Não foi possível atualizar o relatório.';
      return;
    }
    marker.textContent='Não consegui consultar o relatório. Feche e tente novamente.';
    return;
  }
  if(!active()) return;
  const share=()=>recap({today:m.end,[k]:m},k);
  if(story) return share();
  const trend=m.previous!=null && m.score!=null ?
    ' · '+(m.score>m.previous?'+':'')+fmt(m.score-m.previous)+' em relação ao intervalo anterior de mesma duração ('+
      fmt(m.previous)+'/5 em '+m.previous_n+' avaliações).' : ' · Sem notas suficientes para comparar os dois intervalos.';
  const dims=['Aroma','Acidez','Corpo','Doçura','Finalização'];
  popup('Moka · '+({week:'Semana',month:'Mês',year:'Ano'})[k],
    '<section id="moka-report"><p>'+shortDay(m.start)+' a '+shortDay(m.end)+'</p><h3>'+m.brews+
    ' preparos · '+m.tastes+' degustações</h3><p>'+ (m.rated?fmt(m.score)+'/5 em '+m.rated+' avaliações':'Sem preparos avaliados')+
    trend+'</p><article><h3>Teste da semana</h3><p>'+esc(experiment(m))+'</p></article>'+
    (m.best.length?'<h3>Melhores preparos</h3>'+m.best.map(r=>'<p>#'+r.id+' · '+esc(r.coffee || 'Café')+
      ' · '+esc(r.method || shortDay(r.day))+' · '+r.rating+'/5</p>'+btn('report-test-'+r.id,'Diagnosticar #'+r.id)).join(''):'')+
    '<h3>Evolução sensorial</h3>'+(m.series.length?
    '<p>Intensidade média de 1 a 10 nos períodos com degustações. Uma intensidade maior não indica preferência.</p>'+
    '<label>Atributo<select id="report-dim">'+dims.map(v=>'<option>'+v+'</option>').join('')+'</select></label>'+
    '<div id="report-bars" aria-live="polite"></div>':'<p>Registre uma degustação no diário para acompanhar as intensidades.</p>')+
    ranking('Métodos',m.methods)+ranking('Origens',m.origins)+ranking('Processos',m.processes)+
    '<small>Até cinco por categoria. Origem e processo usam o cadastro atual. A confiança indica volume de avaliações (1–2, 3–7 ou 8+), sem garantia estatística.</small>'+
    btn('report-share','Criar retrospectiva em PNG')+'</section>');
  el('report-share').onclick=share;
  for(const {id} of m.best) el('report-test-'+id).onclick=()=>{
    if(token!==state.token) return;
    dialog.close();
    window.dispatchEvent(new CustomEvent('coffee:diagnose',{detail:{id}}));
  };
  if(!m.series.length) return;
  const select=el('report-dim');
  select.onchange=()=>{
    el('report-bars').innerHTML=m.series.map(b=>{
      const score=b.scores[select.selectedIndex];
      const label=k==='year'?shortDay(b.day).slice(3):shortDay(b.day).slice(0,5);
      return '<div>'+label+' ('+b.n+')<meter aria-label="'+label+'" min="0" max="10" value="'+score+'"></meter>'+fmt(score)+'</div>';
    }).join('');
  };
  select.onchange();
}
