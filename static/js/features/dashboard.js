import { getOfflineCache, saveOfflineCache } from '../offline/cache.js';
import { brewDay } from '../shared/ui.js';
import { loadCold } from './cold.js';
import { repeatExtraction } from './guided.js';
import { state } from '../shared/state.js';
import { escapeHTML, showToast } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

import { welcome } from './onboarding.js';
import { greet } from './profile.js';
import { plan } from './studio.js';

let loadId = 0;
const el = (id) => document.getElementById(id);
const repeat = el('home-repeat-btn');
window.addEventListener('coffee:brewed', () => fetchAndRenderDashboard());
window.addEventListener('coffee:logout', () => {
  ++loadId;
  closeTools();
  el('home-start').disabled=false;
  el('welcome-title').textContent='Olá, Barista!';
  for (const id of ['home-alerts','home-scores','home-tastings','home-baseline','dashboard-next-copy','dashboard-next-title','dashboard-fav-coffee','dashboard-main-metric','dashboard-main-note','dashboard-recipes-count','dashboard-low-stock']) el(id).replaceChildren();
  el('summary-sync').hidden = true;
  el('home-repeat').hidden = el('home-activity').hidden = true;
  for (const id of [
    'home-last',
    'home-week',
    'home-count',
    'home-balance',
    'home-forecast',
    'dashboard-subtitle',
  ])
    el(id).replaceChildren();
  el('home-activity').querySelector('div').replaceChildren();
  repeat.onclick = null;
});
function showRitual({ recent = [], pick, week = [], grams }, token) {
  const last = recent[0];
  const describe = (r) =>
    [
      r.coffee,
      r.recipe || 'Manual',
      r.total_time >= 3600
        ? Math.floor(r.total_time / 3600) + ' h ' + Math.floor(r.total_time % 3600 / 60) + ' min'
        : Math.floor(r.total_time / 60) + ':' + String(r.total_time % 60).padStart(2, '0'),
      r.rating && r.rating + '/5',
    ]
      .filter(Boolean)
      .join(' · ');
  el('home-repeat').hidden = !last;
  repeat.hidden = !(last?.coffee && last?.recipe);
  if (last) el('home-last').textContent = describe(last);
  repeat.onclick = async () => {
    repeat.disabled = true;
    try {
      const preview = await apiFetch('/api/extractions/' + last.id + '/repeat', { cache: 'no-store' });
      if (token === state.token && el('view-dashboard').classList.contains('active'))
        repeatExtraction(last.id, preview);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      repeat.disabled = false;
    }
  };
  el('dashboard-subtitle').textContent = pick
    ? pick.name + ' · ' + pick.grams + ' g disponíveis'
    : 'Cadastre um café e confira seu estoque.';
  el('home-balance').textContent =
    grams == null ? 'Ver estoque' : grams.toLocaleString('pt-BR') + ' g no total';
  el('home-forecast').textContent = pick
    ? pick.name +
      ' · ' +
      (pick.days == null ? 'Ainda sem histórico para estimar a duração' : pick.days + ' dias estimados')
    : 'Reponha seus grãos para preparar.';
  const total = week.reduce((sum, d) => sum + d.count, 0);
  el('home-count').textContent = total + ' preparo' + (total === 1 ? '' : 's');
  const peak = Math.max(1, ...week.map((d) => d.count));
  el('home-week').replaceChildren(
    ...week.map((d) => {
      const day = document.createElement('span');
      const bar = document.createElement('progress');
      bar.setAttribute('aria-label',d.day.split('-').reverse().join('/')+' · '+d.count+' preparos');
      bar.max = peak;
      bar.value = d.count;
      day.append(
        String(d.count),
        bar,
        new Date(d.day + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }),
      );
      return day;
    }),
  );
  el('home-activity').hidden = !last;
  el('home-activity')
    .querySelector('div')
    .replaceChildren(
      ...recent.map((r) => {
        const a = document.createElement('a');
        a.href = '#/extractions';
        a.textContent = brewDay(r.extraction_date).split('-').reverse().join('/') + ' · ' + describe(r);
        return a;
      }),
    );
}

const errorPanel = document.getElementById('summary-error');
errorPanel.querySelector('button').addEventListener('click', fetchAndRenderDashboard);

async function fetchAndRenderDashboard() {
  const currentView = location.hash.replace('#', '').replace('/', '') || 'dashboard';
  if (!state.token || currentView !== 'dashboard') return;
  const token = state.token;
  greet();
  el('home-date').textContent = new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Sao_Paulo'});
  applyLayout(readLayout());
  loadCold();
  const id = ++loadId;
  const view = document.getElementById('view-dashboard');
  view.setAttribute('aria-busy', 'true');
  view.querySelector('.dashboard-grid').inert = true;
  view.classList.remove('summary-failed');
  errorPanel.hidden = true;
  const sync = el('summary-sync');
  const valid = () => token === state.token && id === loadId;
  const message = text => {
    sync.textContent = text;
    sync.hidden = !text;
  };
  let saved = '';
  let done = false;
  message('Atualizando seu resumo…');
  const preview = getOfflineCache('/api/dashboard', true).then(row => {
    if (!row?.data || !valid() || done) return;
    renderSummary(row.data, token);
    saved = 'Resumo salvo em ' + new Date(row.updatedAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
    message(saved + (navigator.onLine ? ' · Atualizando…' : ' · Sem conexão'));
    view.querySelector('.dashboard-grid').inert = false;
    view.setAttribute('aria-busy','false');
  }).catch(() => {});
  try {
    const summary = await apiFetch('/api/dashboard', {cache:'no-store'});
    if (!valid()) return;
    done = true;
    renderSummary(summary, token);
    message('');
    await saveOfflineCache('/api/dashboard',summary);
  } catch (err) {
    await preview;
    if (!valid()) return;
    if (saved) {
      message(saved + (navigator.onLine ? ' · Atualização indisponível' : ' · Sem conexão'));
      return;
    }
    message('');
    view.classList.add('summary-failed');
    errorPanel.hidden = false;
    errorPanel.querySelector('p').textContent =
      err.message === 'OFFLINE_NO_CACHE'
        ? 'Conecte-se uma vez para salvar o resumo neste aparelho.'
        : 'Não foi possível atualizar o painel. Confira sua conexão.';
  } finally {
    if (id === loadId) {
      view.setAttribute('aria-busy', 'false');
      view.querySelector('.dashboard-grid').inert = false;
    }
  }
}

function renderSummary(summary, token) {
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  const setHref = (id, href) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute('href', href);
  };

  setText('dashboard-main-metric', String(summary.today));
  setText(
    'dashboard-main-note',
    summary.today > 0
      ? 'Avalie sua última xícara no Diário Sensorial.'
      : 'Escolha uma receita para começar o preparo guiado.',
  );
  setText('dashboard-fav-coffee', summary.favorite || (summary.coffees ? 'Nenhum favorito. Toque para escolher.' : 'Cadastre seu primeiro grão'));
  setText('dashboard-low-stock', summary.low_stock === 1 ? '1 item' : summary.low_stock + ' itens');
  setText('dashboard-recipes-count', String(summary.recipes));

  if (summary.coffees && !summary.grams) {
    setText('dashboard-next-title','Quanto café você tem?');
    setText('dashboard-next-copy','Informe os gramas disponíveis no estoque para iniciar o preparo.');
    setHref('dashboard-next-link', '#/stock');
  } else if (summary.low_stock > 0) {
    setText('dashboard-next-title', 'Revise o estoque antes do próximo preparo');
    setText(
      'dashboard-next-copy',
      `${summary.low_name || 'Um café'} está no limite ou abaixo dele. Ajuste a quantidade ou registre uma compra.`,
    );
    setHref('dashboard-next-link', '#/stock');
  } else if (summary.recipes > 0) {
    setText('dashboard-next-title', 'Escolha uma receita salva');
    setText(
      'dashboard-next-copy',
      'Escolha uma receita, use o modo guiado e deixe o Coffee Lab registrar o resultado.',
    );
    setHref('dashboard-next-link', '#/recipes');
  } else if (summary.coffees > 0) {
    setText('dashboard-next-title', 'Transforme seu grão em receita');
    setText('dashboard-next-copy', 'Defina as quantidades de café e água para repetir o preparo.');
    setHref('dashboard-next-link', '#/recipes');
  } else {
    setText('dashboard-next-title', 'Comece pela biblioteca de cafés');
    setText(
      'dashboard-next-copy',
      'Cadastre seu primeiro grão para liberar estoque, receitas e estatísticas mais interessantes.',
    );
    setHref('dashboard-next-link', '#/coffees');
  }

  showRitual(summary, token);
  insights(summary);
  const last = summary.recent?.[0];
  if (last?.rating && summary.today) setText('dashboard-main-note', 'Última avaliação · ' + last.rating + '/5');
  if (last && summary.pick && !summary.low_stock) {
    setText(
      'dashboard-next-title',
      last.rating >= 4
        ? 'Repita o que deu certo'
        : last.rating
          ? 'Ajuste uma variável por vez'
          : 'O que achou da última xícara?',
    );
    setText(
      'dashboard-next-copy',
      last.rating >= 4
        ? 'Use a mesma dose e moagem de ' + (last.recipe || 'seu último preparo') + ' como referência.'
        : last.rating
          ? 'Mantenha a dose. Se ficou amargo, teste uma moagem mais grossa. Se ficou ácido, tente uma mais fina.'
          : 'Registre as notas de ' +
            (last.coffee || 'seu café') +
            ' para comparar com o próximo preparo.',
    );
    setHref('dashboard-next-link', last.rating ? '#/recipes' : '#/sensory');
  }
  if (!summary.low_stock && summary.pick && summary.recipes && !last) {
    setText('dashboard-next-title','Experimente '+summary.pick.name);
    setText('dashboard-next-copy',(summary.pick.favorite?'É um dos seus favoritos. ':'')+'Você tem '+summary.pick.grams.toLocaleString('pt-BR')+' g disponíveis. Escolha uma receita e confira a dose.');
  }
  if(last?.rating && last.rating < 4 && summary.pick && !summary.low_stock && summary.sensory?.current){
    const {acidity,sweetness}=summary.sensory.current;
    if(acidity>sweetness+1){
      setText('dashboard-next-copy','Na última semana, sua média de acidez foi maior que a de doçura. Se achou a xícara ácida demais, teste uma moagem um pouco mais fina e mantenha a dose.');
    }
  }
  welcome(summary);
  renderOnboardingSteps({
    coffeesCount: summary.coffees,
    stockCount: summary.has_extractions || summary.grams > 0 ? summary.stock : 0,
    recipesCount: summary.recipes,
    extractionsCount: Number(summary.has_extractions),
  });
}

function renderOnboardingSteps({ coffeesCount, stockCount, recipesCount, extractionsCount }) {
  const panel = document.getElementById('dashboard-onboarding');
  const list = document.getElementById('dashboard-onboarding-steps');
  if (!panel || !list) return;

  const steps = [
    {
      done: coffeesCount > 0,
      title: 'Cadastre um grão especial',
      copy: 'Nome, torrefação, origem, processo e notas para montar sua prateleira.',
      href: '#/coffees',
      action: coffeesCount > 0 ? 'Feito' : 'Adicionar',
    },
    {
      done: stockCount > 0,
      title: 'Ajuste o estoque',
      copy: 'Informe gramas disponíveis e limite mínimo para receber alertas úteis.',
      href: '#/stock',
      action: stockCount > 0 ? 'Feito' : 'Revisar',
    },
    {
      done: recipesCount > 0,
      title: 'Crie uma receita base',
      copy: 'Defina a proporção de água e café, a moagem e as etapas.',
      href: '#/recipes',
      action: recipesCount > 0 ? 'Feito' : 'Criar',
    },
    {
      done: extractionsCount > 0,
      title: 'Registre a primeira xícara',
      copy: 'Use o modo guiado para gerar histórico, estatísticas e memória sensorial.',
      href: '#/recipes',
      action: extractionsCount > 0 ? 'Feito' : 'Preparar',
    },
  ];
  const count = steps.filter((step) => step.done).length;
  const complete = count === steps.length;
  document.getElementById('setup-count').textContent = count + ' de 4 passos concluídos';
  document.getElementById('setup-progress').value = count;

  panel.classList.toggle('hidden', complete);
  list.innerHTML = steps
    .map(
      (step, index) => `
                <a class="onboarding-step ${step.done ? 'done' : ''}" href="${escapeHTML(step.href)}">
                    <span class="onboarding-step-icon">${step.done ? '&#10003;' : index + 1}</span>
                    <span>
                        <strong>${escapeHTML(step.title)}</strong>
                        <span>${escapeHTML(step.copy)}</span>
                    </span>
                    <span class="onboarding-step-action">${escapeHTML(step.action)}</span>
                </a>
            `,
    )
    .join('');
}

export { fetchAndRenderDashboard };

const tools = el('home-tools');
const choices = el('home-choices');
const widgets = {
  'home-daily':'Resumo de hoje',
  'home-trends':'Estoque e semana',
  'home-moka':'Dica da Moka',
  'home-senses':'Evolução sensorial',
  'home-activity':'Atividades recentes'
};
const layoutKey = () => 'coffee_lab_home_v1_'+state.user?.id;
function readLayout() {
  let saved;
  try { if(state.user?.id) saved=JSON.parse(localStorage.getItem(layoutKey())); } catch {}
  const ids=Object.keys(widgets);
  const order=Array.isArray(saved?.order) ? saved.order.filter(id=>ids.includes(id)) : [];
  return [...new Set([...order,...ids])].map(id=>({id,visible:!Array.isArray(saved?.hidden)||!saved.hidden.includes(id)}));
}
function applyLayout(items) {
  for(const item of items){
    const node=el(item.id);
    node.classList.toggle('home-omitted',!item.visible);
    el('home-widgets').append(node);
  }
}
function closeTools(){
  tools.close();
  choices.replaceChildren();
}
tools.addEventListener('close',()=>{ if(!tools.open) choices.replaceChildren(); });
el('home-close').onclick=closeTools;
window.addEventListener('hashchange',()=>{if(tools.open) closeTools();});
function action(label,handler,kind='secondary'){
  const b=document.createElement('button');
  b.type='button';
  b.className='btn btn-'+kind;
  b.textContent=label;
  b.onclick=handler;
  return b;
}
el('home-edit').onclick=()=>{
  let items=readLayout();
  el('home-tools-title').textContent='Personalizar início';
  function draw(){
    const hint=document.createElement('p');
    hint.textContent='Escolha e ordene os blocos neste aparelho. Preparos ativos ficam sempre à vista.';
    choices.replaceChildren(hint);
    items.forEach((item,index)=>{
      const row=document.createElement('div'), label=document.createElement('label');
      const input=document.createElement('input');
      input.type='checkbox';
      input.checked=item.visible;
      input.onchange=()=>{item.visible=input.checked;};
      label.append(input,widgets[item.id]);
      row.append(label);
      for(const dir of [-1,1]){
        const next=index+dir;
        const move=action(dir<0?'↑':'↓',()=>{
          [items[index],items[next]]=[items[next],items[index]];
          draw();
          choices.querySelectorAll('input')[next].focus();
        });
        move.disabled=!items[next];
        move.setAttribute('aria-label',(dir<0?'Subir ':'Descer ')+widgets[item.id]);
        row.append(move);
      }
      choices.append(row);
    });
    choices.append(action('Salvar painel',()=>{
      if(!items.some(i=>i.visible && (i.id!=='home-activity'||!el(i.id).hidden))){
        hint.textContent='Selecione pelo menos um bloco disponível.';
        hint.setAttribute('role','alert');
        return;
      }
      applyLayout(items);
      closeTools();
      try {
        if(!state.user?.id) throw Error();
        localStorage.setItem(layoutKey(),JSON.stringify({order:items.map(i=>i.id),hidden:items.filter(i=>!i.visible).map(i=>i.id)}));
      } catch { showToast('Não foi possível salvar as preferências neste navegador.','error'); }
    },'primary'),action('Restaurar padrão',()=>{
      items=Object.keys(widgets).map(id=>({id,visible:true}));
      draw();
    }));
  }
  draw();
  tools.showModal();
};
el('home-start').onclick=async()=>{
  const token=state.token;
  const valid=()=>token && state.token===token && el('view-dashboard').classList.contains('active');
  el('home-start').disabled=true;
  try {
    const list=await apiFetch('/api/recipes?search=&method=');
    if(!valid()) return;
    if(!list.length){ location.hash='#/recipes'; return; }
    if(list.length===1) return await plan(list[0].id,null,list[0]);
    el('home-tools-title').textContent='Qual receita hoje?';
    choices.replaceChildren();
    const search=document.createElement('input');
    search.type='search';
    search.placeholder='Buscar receita ou método';
    search.setAttribute('aria-label',search.placeholder);
    const results=document.createElement('section');
    list.sort((a,b)=>Number(!!b.is_favorite)-Number(!!a.is_favorite));
    const draw=()=>{
      const term=search.value.trim().toLocaleLowerCase('pt-BR');
      const hits=list.filter(r=>(r.name+' '+r.method).toLocaleLowerCase('pt-BR').includes(term));
      results.replaceChildren(...hits.map(r=>action((r.is_favorite?'★ ':'')+r.name+' · '+r.method+' · '+r.coffee_weight+' g',()=>{
        closeTools();
        if(valid()) plan(r.id,null,r);
      })));
      if(!hits.length) results.textContent='Nenhuma receita encontrada.';
    };
    search.oninput=draw;
    draw();
    choices.append(search,results,action('Abrir todas as receitas',()=>{closeTools();location.hash='#/recipes';}));
    tools.showModal();
  } catch { if(valid()) location.hash='#/recipes'; }
  finally { if(token===state.token) el('home-start').disabled=false; }
};

function insights(summary){
  const alerts=el('home-alerts');
  alerts.replaceChildren();
  for(const item of summary.alerts||[]){
    const line=document.createElement('span');
    const status=item.grams===0?'Esgotado':item.low?'Estoque baixo':item.soon?'Repor em breve':'Perto do fim';
    line.textContent=status+' · '+item.name+' · '+item.grams.toLocaleString('pt-BR')+' g'+(item.days>0?' · ~'+item.days+' d':'');
    alerts.append(line);
  }
  if(summary.alert_count>3) alerts.append('Ver mais '+(summary.alert_count-3)+' no estoque');
  const {current,previous}=summary.sensory||{};
  const scores=el('home-scores');
  scores.replaceChildren();
  el('home-tastings').textContent=current ? current.count+(current.count===1?' degustação':' degustações')+' em 7 dias' : 'Como estava sua xícara?';
  el('home-baseline').textContent=!current?'Registre uma degustação no diário para acompanhar os sabores.':previous?
    'Médias de 1 a 10 · variação em relação aos 7 dias anteriores ('+previous.count+' registros).':
    'Médias de 1 a 10 · ainda sem registros nos 7 dias anteriores.';
  if(!current) return;
  const fmt=n=>n.toLocaleString('pt-BR',{maximumFractionDigits:1});
  for(const [key,label] of Object.entries({aroma:'Aroma',acidity:'Acidez',body:'Corpo',sweetness:'Doçura',aftertaste:'Finalização'})){
    const row=document.createElement('div'),bar=document.createElement('progress');
    bar.max=10;
    bar.value=current[key];
    bar.setAttribute('aria-label',label);
    const diff=previous?Math.round((current[key]-previous[key])*10)/10:null;
    row.append(label,bar,fmt(current[key]),diff===null?'':(diff>0?' +':' ')+fmt(diff));
    scores.append(row);
  }
}
