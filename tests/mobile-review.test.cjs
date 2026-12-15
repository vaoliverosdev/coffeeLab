const test=require('node:test'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
test('Mobile review of 18.37',async()=>{
 for(let i=0;i<12;i++){
 const base='https://coffee-lab.onrender.com';
 const sw=await (await fetch(base+'/sw.js')).text();
 const api=await (await fetch(base+'/openapi.json')).json();
 const key=api.paths['/api/stock/{stock_id}/refill']?.post?.parameters.some(p=>p.name==='operation_id' && p.required);
 if(sw.includes('coffee-lab-v18.37') && key){ console.log('MOBILE published 18.37 and refill UUID confirmed'); break; }
 if(i===11) throw Error('Render version not confirmed');
 await new Promise(r=>setTimeout(r,8000));
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-'));
 require('node:child_process').execFileSync('npm',['install','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund','playwright-core@1.51.1']);
 const {chromium}=require(dir+'/node_modules/playwright-core');
 const b=await chromium.launch({channel:'chrome'});
 try{
 const p=await b.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>console.log('MOBILE error',e.message));
 const mock={today:1,coffees:3,favorite:null,low_stock:0,recipes:2,has_extractions:true,grams:210,week:[],recent:[]};
 const notices=Array.from({length:7},(_,i)=>({id:i+1,type:'recipe',title:'Nova receita disponível',message:'A receita V60 da manhã foi adicionada ao seu livro de receitas.',action_url:'#/recipes'}));
 await p.route('**/*',route=>{
 const u=new URL(route.request().url()), name=u.pathname;
 if(u.hostname!=='localhost')return route.abort();
 if(name==='/')return route.fulfill({contentType:'text/html',body:fs.readFileSync('static/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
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
 state.token='fixture';state.user={id:1};state.recipes=[{name:'V60 da manhã',id:1,method:'V60',coffee_weight:15,water_weight:250,steps:['Pré-infusão com 50 g de água','Despeje mais 80 ml de água em círculos lentos','Complete até 250 g']}];
 const feature=k=>import('/static/js/features/'+k+'.js');
 await (await feature('dashboard')).fetchAndRenderDashboard();
 (await feature('notifications')).initNotificationSystem();
 (await feature('share')).initShareStoryEditor();
 await feature('guided');await feature('studio');
 },width);
 async function audit(tag,selectors){
 await p.waitForTimeout(350);
 const boxes=await p.evaluate(s=>s.map(sel=>{const el=document.querySelector(sel);if(!el)return [sel,'missing'];const r=el.getBoundingClientRect();return [sel,...[r.x,r.y,r.width,r.height,el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight].map(Math.round)]}),selectors);
 console.log('MOBILE',width,tag,JSON.stringify(boxes));
 if((width===390 || width===320) && tag!=="home")shots.push([tag+width,await p.screenshot({type:'jpeg',quality:48})]);
 }
 await p.locator('#dashboard-fav-coffee').scrollIntoViewIfNeeded();
 await audit('home',['#dashboard-fav-coffee','.main']);
 await p.locator('#notifications-toggle').click();
 await audit('bell',['#notifications-panel','#notifications-list','.notifications-header']);
 await p.locator('#notifications-toggle').click();
 await p.evaluate(()=>window.shareCoffeeLabItem('recipe',1));
 await p.click('[data-tool="format"]');await p.selectOption('#share-format',width===390?'feed':'story');await p.click('[data-tool="color"]');
 const picture=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=480;c.height=320;const ctx=c.getContext('2d');ctx.fillStyle='#c47945';ctx.fillRect(0,0,480,320);for(const [r,color] of [[126,'#f9e7cd'],[103,'#703621'],[87,'#3a1709']]){ctx.beginPath();ctx.arc(240,160,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()}return c.toDataURL().split(',')[1]});
 await p.locator('#share-photo-input').setInputFiles({name:'mock.png',mimeType:'image/png',buffer:Buffer.from(picture,'base64')});
 await audit('share',['.share-editor-card','#share-preview-canvas','#share-camera','#share-colors','#share-fonts','#share-editor-export']);

 await p.locator('#share-colors button').last().click();
 await p.click('[data-tool="font"]');await p.locator('#share-fonts button').last().click();await audit('options',['#share-fonts button:last-child','#share-colors button:last-child','#share-editor-export']);
 await p.locator('#share-editor-close').click();
 await p.evaluate(()=>{localStorage.clear();window.recipeActions.plan(1)});
 await p.waitForSelector('.bean-choice');if(!await p.isDisabled('#brew-confirm'))throw Error('auto-selected');
 await p.locator('.bean-choice').nth(1).click();await audit('beans',['#brew-bean','#brew-confirm']);
 const box = await p.locator('#brew-confirm').boundingBox();
 if(box.y+box.height>height || box.height<44) throw Error('Confirm button clipped '+JSON.stringify(box));await p.click('#brew-confirm');
 await p.locator('#btn-guided-playpause').click();
 await p.locator('#btn-guided-next').click();
 if(width!==390)await p.locator('#btn-guided-next').click();
 await audit('brew',['#guided-timer','.guided-controls','#guided-water','#water-hint','#btn-guided-next','#btn-guided-reset','#btn-guided-playpause']);
 console.log('MOBILE water',await p.locator('#guided-water').inputValue());
 }
 for(const [tag,bytes] of shots)console.log('SHOT'+tag+'='+bytes.toString('base64'));
 }finally{await b.close()}
});