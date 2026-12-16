import { state } from '../shared/state.js';
import { showToast } from '../shared/ui.js';

const el = id => document.getElementById('ritual-'+id);
const guide = el('guide');
const steps = [
  ['level','Como é sua rotina?','Escolha a descrição mais próxima. Tudo aqui é opcional.',
    ['Estou começando','Já preparo em casa','Faço experimentos']],
  ['methods','Como você prepara café?','Marque os métodos que usa. O primeiro que marcar será sugerido nas novas receitas.',
    Array.from(document.querySelectorAll('#recipe-method-input option'),o=>o.value).filter(Boolean)],
  ['flavors','O que procura na xícara?','Escolha quantos sabores quiser.',
    ['Chocolate','Caramelo','Frutas','Flores','Castanhas','Especiarias']],
  ['gear','O que tem na bancada?','Marque os equipamentos que já usa.',
    ['Moedor','Balança','Chaleira','Termômetro','Coador de papel','Filtro de metal']]
];
let summary, draft;
const key = () => 'coffee_lab_welcome_v1_'+state.user?.id;
function read(){
  try {
    if (state.user?.id) {
      const data=JSON.parse(localStorage.getItem(key()));
      if(data && typeof data==='object' && !Array.isArray(data)) return data;
    }
  } catch {}
  return {};
}
function write(data){
  try {
    if(!state.user?.id) return false;
    localStorage.setItem(key(),JSON.stringify(data));
    return true;
  } catch {return false;}
}
function answers(data){
  const result={};
  for(const [name,,,options] of steps){
    result[name]=Array.isArray(data?.[name]) ? data[name].filter(v=>options.includes(v)) : [];
  }
  return result;
}
export function mokaGuide(){ return answers(read().saved); }
export function preferredMethod(){
  return answers(read().saved).methods[0];
}
function nextTask(){
  if(!summary) return ['Voltar ao início','#/dashboard'];
  if(!summary.coffees) return ['Adicionar café','#/coffees','btn-add-coffee'];
  if(!summary.grams) return ['Informar estoque','#/stock'];
  if(!summary.recipes) return ['Criar receita','#/recipes','btn-add-recipe'];
  return ['Preparar café','#/dashboard','home-start'];
}
function go(){
  const [,href,button]=nextTask();
  const token=state.token;
  const open=()=>{
    if(button && state.token===token && location.hash===href) document.getElementById(button).click();
  };
  if(location.hash===href) open();
  else {
    window.addEventListener('hashchange',()=>requestAnimationFrame(open),{once:true});
    location.hash=href;
  }
}
function advice(data){
  const [method]=data.methods;
  const lines=[
    ['Vamos começar com um café e uma receita simples.','Repita uma receita conhecida e compare o resultado.','Mude uma variável por vez e anote a diferença.'][steps[0][3].indexOf(data.level[0])] || 'Escolha uma receita e veja o que funciona para você.',
    method ? 'Método inicial: '+method+'.' : 'Você pode escolher o método ao criar a receita.',
    data.gear.includes('Moedor')?'Anote a regulagem do moedor para conseguir repetir.':
      data.gear.includes('Balança')?'Pese o café e a água antes de começar.':'Use a mesma medida de café em cada teste.',
    data.flavors.length?'No diário, procure estas notas: '+data.flavors.join(', ').toLowerCase()+'.':'Anote no diário o primeiro sabor que perceber.'
  ];
  if(!summary?.coffees) lines.push('Em Cafés, use a câmera ou digite os dados. Confira o rótulo antes de salvar.');
  if(!summary?.has_extractions) lines.push('Informe o peso no estoque. Em Preparo, escolha uma receita e o café, confira a dose e inicie o cronômetro.');
  return lines;
}
export function welcome(data){
  summary=data;
  const prefs=read();
  const done=!!prefs.saved && !prefs.draft;
  el('intro').hidden=!!prefs.skipped || (!!data.has_extractions && !prefs.draft);
  el('title').textContent=done?'Sua próxima xícara':prefs.draft?'Vamos continuar?':'Oi, sou a Moka!';
  el('copy').textContent=done?advice(answers(prefs.saved)).slice(0,2).join(' '):
    'Vamos montar seu guia de preparo? Suas escolhas ficam nesta conta, neste navegador.';
  el('start').textContent=done?nextTask()[0]:prefs.draft?'Retomar guia':'Começar guia';
  el('start').onclick=done?go:openGuide;
  el('profile').textContent=prefs.draft?'Retomar guia da Moka':prefs.saved?'Editar preferências de preparo':'Meu guia com a Moka';
}
function saveDraft(){
  if(!write({...read(),draft,skipped:false})) el('storage').textContent='Armazenamento indisponível. As escolhas não serão salvas.';
}
function draw(){
  const i=draft.page, step=steps[i];
  el('progress').value=i+1;
  el('index').textContent='Moka · '+(i+1)+' de 5';
  el('heading').textContent=step?.[1] || 'Seu plano de preparo';
  el('description').textContent=step?.[2] || 'Você pode revisar estas escolhas no Perfil.';
  el('back').disabled=i===0;
  el('next').textContent=step?'Continuar':'Salvar preferências';
  const box=el('options');
  box.replaceChildren();
  if(step){
    const [name,,,values]=step;
    const group=document.createElement('fieldset');
    group.setAttribute('aria-labelledby','ritual-heading');
    for(const value of values){
      const label=document.createElement('label'),input=document.createElement('input');
      input.type=i===0?'radio':'checkbox';
      input.name='ritual-'+name;
      input.checked=draft[name].includes(value);
      input.onchange=()=>{
        draft[name]=i===0?[value]:input.checked?[...draft[name],value]:draft[name].filter(v=>v!==value);
        if(name==='methods') el('description').textContent=draft.methods.length?'Método inicial: '+draft.methods[0]+'. Desmarque para trocar.':step[2];
        saveDraft();
      };
      label.append(input,value);
      group.append(label);
    }
    box.append(group);
  }else{
    const list=document.createElement('ul');
    for(const line of advice(draft)){
      const li=document.createElement('li');
      li.textContent=line;
      list.append(li);
    }
    box.append(list);
  }
  guide.scrollTop=0;
  el('heading').focus({preventScroll:true});
}
function openGuide(){
  const data=read();
  const page=data.draft?.page;
  draft={...answers(data.draft || data.saved),page:Number.isInteger(page)&&page>=0&&page<=4?page:0};
  el('storage').textContent='';
  guide.showModal();
  draw();
}
function pause(skip){
  if(draft) saveDraft();
  if(skip && !write({...read(),skipped:true})) showToast('Não foi possível guardar a preferência.','info');
  guide.close();
  if(summary) welcome(summary);
  if(skip) {
    el('intro').hidden=true;
    document.getElementById('home-start').focus();
    showToast('Retome o guia pelo Perfil quando quiser.','info');
  }
  draft=null;
}
el('profile').onclick=openGuide;
el('skip').onclick=()=>pause(true);
el('later').onclick=()=>pause(true);
el('close').onclick=()=>pause(false);
guide.oncancel=event=>{event.preventDefault();pause(false);};
el('back').onclick=()=>{if(draft.page){draft.page--;saveDraft();draw();}};
el('next').onclick=()=>{
  if(draft.page<4){draft.page++;saveDraft();draw();return;}
  if(!write({saved:answers(draft)})){
    el('storage').textContent='Não foi possível salvar. Confira o armazenamento do navegador.';
    return;
  }
  draft=null;
  guide.close();
  if(summary) welcome(summary);
  showToast('Preferências salvas neste navegador.');
};
window.addEventListener('hashchange',()=>{if(guide.open) pause(false);});
window.addEventListener('coffee:logout',()=>{
  draft=summary=null;
  guide.close();
  el('intro').hidden=true;
  el('options').replaceChildren();
  el('copy').textContent='';
  el('profile').textContent='Meu guia com a Moka';
});
