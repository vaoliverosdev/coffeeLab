const test=require('node:test'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
test('Mobile review of 18.38',async()=>{
 for(let i=0;i<14;i++){
 const base='https://coffee-lab.onrender.com';
 try{
 const sw=await(await fetch(base+'/sw.js',{signal:AbortSignal.timeout(10000)})).text();
 const api=await(await fetch(base+'/openapi.json',{signal:AbortSignal.timeout(10000)})).json();
 const schema=api.components.schemas.ExtractionCreate.properties;
 if(sw.includes('coffee-lab-v18.38') && schema.actual_water && schema.recipe_at_start && schema.finished_at){console.log('MOBILE published 18.38 confirmed');break}
 }catch{}
 if(i===13)throw Error('Render version not confirmed');
 await new Promise(r=>setTimeout(r,8000))
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-'));
 require('node:child_process').execFileSync('npm',['install','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund','playwright-core@1.51.1']);
 const {chromium}=require(dir+'/node_modules/playwright-core');
 const b=await chromium.launch({channel:'chrome'});
 try{
 const p=await b.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>console.log('MOBILE error',e.message));
 let saved;const mock={today:1,coffees:3,favorite:null,low_stock:0,recipes:2,has_extractions:true,grams:210,week:[],recent:[]};
 const notices=Array.from({length:7},(_,i)=>({id:i+1,type:'recipe',title:'Nova receita disponível',message:'A receita V60 da manhã foi adicionada ao seu livro de receitas.',action_url:'#/recipes'}));
 await p.route('**/*',route=>{
 const u=new URL(route.request().url()), name=u.pathname;
 if(u.hostname!=='localhost')return route.abort();
 if(name==='/')return route.fulfill({contentType:'text/html',body:fs.readFileSync('static/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
 if(name==='/api/extractions' && route.request().method()==='POST'){saved=route.request().postDataJSON();return route.fulfill({json:{id:9,stock_deducted:15}})}
 if(name.startsWith('/api/'))return route.fulfill({json:name==='/api/stock'?[1,2,3].map(id=>({coffee_id:id,current_quantity:100*id,is_opened:id===1,coffee:{name:['','Prisma','Néctar dos Deuses','Bela Época Orgânico'][id],roastery:'Coffee Lab'}})):name==='/api/dashboard'?mock:name==='/api/notifications'?notices:[]});
 if(name.startsWith('/static/')&&fs.existsSync('.'+name))return route.fulfill({path:'.'+name});
 return route.abort();
 });
 const shots=[];
 try {
 const r=await fetch('https://coffee-lab.onrender.com/sw.js',{signal:AbortSignal.timeout(12000)});
 console.log('MOBILE published',r.status,(await r.text()).match(/coffee-lab-v[\d.]+/)?.[0]);
 } catch {console.log('MOBILE published unavailable')}
 for(const [width,height] of [[375,812],[320,568],[390,844],[430,932]]){
 await p.setViewportSize({width,height});
 await p.goto('http://localhost/?w='+width+'#/dashboard');
 await p.evaluate(async w=>{
 const id=n=>document.getElementById(n);
 document.documentElement.classList.add('coffee-lab-mobile');
 document.documentElement.dataset.theme=w===390?'light':'dark';
 id('app').classList.remove('hidden');id('view-dashboard').classList.add('active');
 const {state}=await import('/static/js/shared/state.js');
 state.token='fixture';state.user={id:1};state.recipes=[{name:'V60 da manhã',id:1,method:'V60',coffee_weight:15,water_weight:250,steps:['Pré-infusão · [+50 g · 30 s]','Despeje em círculos · [+80 g · 25 s]','Complete · [até 250 g]']}];
 const feature=k=>import('/static/js/features/'+k+'.js');
 await (await feature('dashboard')).fetchAndRenderDashboard();
 (await feature('notifications')).initNotificationSystem();
 (await feature('share')).initShareStoryEditor();
 await feature('recipes');await feature('guided');await feature('studio');
 },width);
 async function audit(tag,selectors){
 await p.waitForTimeout(350);
 const boxes=await p.evaluate(s=>s.map(sel=>{const el=document.querySelector(sel);if(!el)return [sel,'missing'];const r=el.getBoundingClientRect();return [sel,...[r.x,r.y,r.width,r.height,el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight].map(Math.round)]}),selectors);
 console.log('MOBILE',width,tag,JSON.stringify(boxes));
 if((width===390 || width===320) && tag!=="home")shots.push([tag+width,await p.screenshot({type:'jpeg',quality:48})]);
 }
 await p.evaluate(()=>document.getElementById('btn-add-recipe').click());
 await p.locator('.step-grams').fill('50');await p.locator('.step-seconds').fill('30');
 await audit('recipe',['.step-plan','.step-mode','.step-grams','.step-seconds']);
 await p.click('#modal-recipe-close');
 await p.evaluate(()=>{localStorage.clear();window.recipeActions.plan(1)});
 await p.waitForSelector('.bean-choice');if(!await p.isDisabled('#brew-confirm'))throw Error('auto-selected');
 await p.locator('.bean-choice').nth(1).click();await audit('beans',['#brew-bean','#brew-confirm']);
 const box = await p.locator('#brew-confirm').boundingBox();
 if(box.y+box.height>height || box.height<44) throw Error('Confirm button clipped '+JSON.stringify(box));await p.click('#brew-confirm');
 await p.locator('#btn-guided-playpause').click();
 await p.locator('#btn-guided-next').click();
 await p.waitForTimeout(1200);
 await p.click('#btn-close-guided');
 await p.click('#resume-brew');
 if(await p.inputValue('#guided-water')!=='130')throw Error('wrong water after resume');
 await p.click('#btn-guided-playpause');
 await audit('brew',['#guided-timer','.guided-controls','#guided-water','#water-hint','#btn-guided-next','#btn-guided-reset','#btn-guided-playpause']);
 await p.click('#btn-guided-next');await p.click('#btn-guided-next');
 await p.fill('#actual-water','246.5');
 await audit('review',['#guided-review','#actual-water','#copy-water']);
 await p.click('#guided-review button[value=save]');await p.waitForSelector('#guided-review',{state:'hidden'});
 await p.waitForTimeout(150);
 if(saved?.actual_water!==246.5||saved?.recipe_at_start?.coffee_weight!==15||saved?.coffee_id!==2||!saved?.finished_at)throw Error('wrong recorded inputs');
 console.log('MOBILE water',saved.actual_water,width);
 }
 for(const [tag,bytes] of shots)console.log('SHOT'+tag+'='+bytes.toString('base64'));
 }finally{await b.close()}
});