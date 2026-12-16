import { state } from '../shared/state.js';
import { apiFetch } from '../shared/api.js';
import { escapeHTML as esc } from '../shared/ui.js';
import { mokaGuide } from './onboarding.js';

const lab = document.getElementById('moka-lab');
const content = document.getElementById('moka-content');
const byId = id => document.getElementById(id);
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const method = s => /v60/i.test(s) ? 'Hario V60' : s;
const bases = {
  'Hario V60':[15,240,93,'Média fina',['Umedeça · [+45 g · 40 s]','Complete em círculos · [até 240 g · 90 s]','Aguarde drenar']],
  Chemex:[25,400,94,'Média grossa',['Umedeça · [+75 g · 45 s]','Complete · [até 400 g · 120 s]','Aguarde drenar']],
  Aeropress:[15,200,90,'Média',['Adicione água e mexa · [+200 g · 90 s]','Pressione suavemente · [30 s]']],
  'Prensa Francesa':[20,300,94,'Grossa',['Cubra o café · [+300 g · 240 s]','Pressione e sirva']],
  Espresso:[18,36,93,'Fina',['Distribua e compacte','Extraia até 36 g na xícara · [28 s]']],
  'Cold Brew':[50,500,5,'Grossa',['Estilo: Pronto para beber','Filtro: Papel','Diluição: 0','Infusão refrigerada · [43200 s]']]
};
function suggestion(stock, history, guide, publicRecipes) {
  const choices = [];
  const methods = guide.methods.length ? guide.methods : ['Hario V60','Prensa Francesa','Aeropress'];
  for (const m of methods) {
    if (!Object.hasOwn(bases,m)) continue;
    const [coffee_weight,water_weight,water_temp,grind_size,steps] = bases[m];
    const options = [{name:'Moka · '+m,method:m,coffee_weight,water_weight,water_temp,grind_size,steps}];
    for (const {handle,card:c} of publicRecipes) {
      if (method(c.method)!==m || m==='Cold Brew' || !(c.coffee>0 && c.water>0)) continue;
      options.push({name:c.name.slice(0,105),method:m,coffee_weight:c.coffee,water_weight:c.water,
        water_temp:c.temperature,grind_size:c.grind || grind_size,description:'Inspirada em @'+handle+' · passos adaptados pela Moka',
        steps:steps.map(line=>line.replace(/\d+(?= g)/g,n=>Math.round(Number(n)*c.water/water_weight*10)/10))});
    }
    for (const bean of stock) {
      const hit = guide.flavors.find(f=>fold(bean.coffee.sensory_notes).includes(fold(f).slice(0,-1)));
      const liked = history.some(e=>e.coffee_id===bean.coffee_id && method(e.recipe?.method)===m && e.rating>=4);
      const style = guide.flavors.some(f=>['Flores','Frutas'].includes(f)) ?
        ['Chemex','Hario V60'].includes(m) : guide.flavors.includes('Chocolate') && ['Espresso','Prensa Francesa'].includes(m);
      const why = [liked && 'já recebeu 4 ou 5 estrelas com este método',hit && 'notas de '+hit,
        style && 'método sugerido pelo perfil de sabor',guide.methods.includes(m) && 'método do seu guia',
        bean.is_opened && 'pacote aberto'].filter(Boolean);
      for(const recipe of options) {
        if(bean.current_quantity<recipe.coffee_weight) continue;
        const score = 5*Number(liked)+3*Number(!!hit)+2*Number(style)+Number(bean.is_opened)
          +Number(guide.gear.includes('Coador de papel') && ['Chemex','Hario V60'].includes(m));
        choices.push({bean,recipe,why,score});
      }
    }
  }
  return choices.sort((a,b)=>b.score-a.score);
}

function diagnose(e,bitter) {
  const cold = !!e.cold_result || e.recipe?.method==='Cold Brew';
  const secs = cold ? 1800 : e.recipe?.method==='Espresso' ? 2 : 10;
  const amount = cold ? '30 min' : secs+' s';
  const water = e.actual_water || e.planned_water || e.recipe?.water_weight;
  const temp = e.recipe?.water_temp;
  const changes = {
    moagem: bitter ? 'Engrosse a moagem um clique para reduzir a extração.' : 'Afine a moagem um clique para aumentar a extração.',
    tempo: (bitter?'Encurte':'Prolongue')+' o contato em '+amount+' para '+(bitter?'reduzir':'aumentar')+' a extração.',
  };
  const nextTime = e.total_time + (bitter ? -secs : secs);
  if (!e.total_time || nextTime < (cold ? 900 : 1) || (cold && nextTime > 172800)) delete changes.tempo;
  if (!cold && temp>=80 && temp<=98)
    changes.temperatura = 'Passe de '+temp+' para '+(temp+(bitter?-2:2))+' °C para '+(bitter?'extrair menos':'favorecer a extração')+'.';
  if (water>=11 && water*(bitter?0.95:1.05)<=10000 && e.recipe?.method!=='Espresso')
    changes.proporção = 'Com a mesma dose, use '+Math.round(water*(bitter?0.95:1.05))+' g de água em vez de '+water+' g para '+(bitter?'limitar':'aumentar')+' a extração.';
  return changes;
}

function render([stock,history,community], source) {
  if(source) history=history.filter(e=>e.id===source.id);
  const guide = mokaGuide();
  const list = suggestion(stock,history,guide,community?.recipes || []);
  const key = 'moka-tests-v1-'+state.user.id;
  let results = [];
  try {
    const saved=JSON.parse(localStorage.getItem(key) || '[]');
    if(Array.isArray(saved)) results=saved.filter(v=>typeof v==='string').slice(0,20);
  } catch {}
  const select = (label,id,items) => '<label>'+label+'<select id="'+id+'">'+items.map((s,i)=>'<option value="'+i+'">'+esc(s)+'</option>').join('')+'</select></label>';
  content.innerHTML = '<h3>Próxima xícara</h3>'+(list.length ?
    select('Café e receita','moka-pick',list.map(({bean,recipe:r})=>bean.coffee.name+' · '+r.name+(r.description?' · Comunidade':'')))+
    select('Variação','moka-variant',['Original','Moagem mais fina','Moagem mais grossa'])+
    '<p id="moka-detail"></p><button id="moka-save">Salvar na biblioteca</button><p id="moka-status"></p>' :
    '<p>Confira o estoque e os métodos do guia. Preciso de café suficiente para uma dose.</p>')+
    (!community?'<p>Comunidade indisponível agora.</p>':'')+
    '<h3>Como ficou?</h3>'+(history.length ?
    select('Preparo recente','moka-brew',history.map(e=>'#'+e.id+' · '+(e.coffee?.name || e.recipe?.name || 'Preparo')+' · '+e.total_time+' s'))+
    select('O que incomodou?','moka-taste',['Amargor excessivo','Acidez indesejada'])+
    '<div id="moka-options"></div><p id="moka-test"></p>'+
    select('Depois de testar','moka-result',['Melhorou','Igual','Piorou'])+
    '<button id="moka-log">Registrar resultado neste aparelho</button><p id="moka-results"></p>' :
    '<p>Não encontrei um preparo para analisar. Confira seu histórico.</p>');
  if(list.length) {
    let draft;
    function preview(){
      const {bean,recipe,why}=list[byId('moka-pick').selectedIndex];
      draft={...recipe,coffee_id:null};
      const variation=byId('moka-variant').selectedIndex;
      if(variation){
        const delta=variation===1?'mais fina':'mais grossa';
        draft.grind_size='Um clique '+delta+' que '+recipe.grind_size.slice(0,80);
        draft.name+=' · '+delta;
      }
      byId('moka-detail').textContent=[bean.current_quantity+' g disponíveis',...why,draft.description,
        draft.coffee_weight+' g de café',draft.water_weight+(draft.method==='Espresso'?' g na xícara':' g de água'),
        draft.grind_size,draft.water_temp!=null && draft.water_temp+' °C',...draft.steps].filter(Boolean).join(' · ');
      byId('moka-status').textContent='';
      byId('moka-save').disabled=false;
    }
    byId('moka-pick').onchange=byId('moka-variant').onchange=preview;
    preview();
    byId('moka-save').onclick=async event=>{
      const button=event.currentTarget, status=byId('moka-status'), item=draft;
      button.disabled=true;
      try {
        const saved=await apiFetch('/api/recipes',{method:'POST',body:item});
        if(item===draft) status.textContent=saved?.id?'Receita salva! Escolha o café ao preparar.':'Confira a sincronização da receita.';
      } catch {if(item===draft){ status.textContent='Não consegui salvar. Tente de novo.'; button.disabled=false; }}
    };
  }
  if(!history.length) return;
  function update(){
    const e=history[byId('moka-brew').selectedIndex];
    const bitter=!byId('moka-taste').selectedIndex;
    const changes=diagnose(e,bitter);
    byId('moka-options').innerHTML=select('Ajuste','moka-change',Object.keys(changes));
    const explain=()=>byId('moka-test').textContent=(bitter?'Pode ter extraído demais. ':'Pode ter extraído de menos. ')+
      Object.values(changes)[byId('moka-change').selectedIndex]+' Mantenha o restante igual e compare.';
    byId('moka-change').onchange=explain;
    explain();
  }
  byId('moka-brew').onchange=byId('moka-taste').onchange=update;
  update();
  const show=()=>byId('moka-results').textContent=results.slice(0,5).join('\n');
  show();
  byId('moka-log').onclick=()=>{
    const result=new Date().toLocaleDateString('pt-BR')+' · #'+history[byId('moka-brew').selectedIndex].id+' · '+byId('moka-result').selectedOptions[0].text+' · '+byId('moka-test').textContent;
    const next=[result,...results.filter(r=>r!==result)].slice(0,20);
    try { localStorage.setItem(key,JSON.stringify(next)); results=next; show(); }
    catch { byId('moka-results').textContent='O navegador não permitiu salvar.'; }
  };
}

let revision=0;
lab.onclose=()=>{ revision++; content.replaceChildren(); };
window.addEventListener('coffee:logout',()=>lab.close());
byId('moka-open').onclick=()=>openLab();
window.addEventListener('coffee:diagnose',event=>openLab(event.detail));
async function openLab(source){
  if(lab.open) return;
  if(source && !Number.isSafeInteger(source.id)) return;
  const id=++revision;
  lab.showModal();
  content.textContent='Consultando seus preparos…';
  try {
    const data=await Promise.all([apiFetch('/api/stock'),apiFetch(source ? '/api/extractions?extraction_id='+source.id : '/api/extractions?limit=20'),
      apiFetch('/api/community/discover?q=').catch(()=>null)]);
    if(id===revision && lab.open) render(data,source);
  } catch { if(id===revision) content.textContent='Não consegui consultar seus dados. Abra de novo para tentar.'; }
};
