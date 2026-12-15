const test=require('node:test'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
test('Mobile review of 18.39',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-'));
 require('node:child_process').execFileSync('npm',['install','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund','playwright-core@1.51.1']);
 const {chromium}=require(dir+'/node_modules/playwright-core');
 const b=await chromium.launch({channel:'chrome'});
 try{
 const context=await b.newContext({isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const p=await context.newPage();
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>console.log('MOBILE error',e.message));
 for(let i=0;i<16;i++){
 const base='https://coffee-lab.onrender.com';
 try{
 const get=async path=>(await fetch(base+path,{signal:AbortSignal.timeout(10000)})).text();
 const [sw,html,js]=await Promise.all(['/sw.js','/','/static/js/offline/offline.js'].map(get));
 if(sw.includes('coffee-lab-v18.39')&&html.includes('id="sync-center"')&&js.includes('Comparar saldo')){console.log('MOBILE published 18.39 confirmed');break}
 }catch{}
 if(i===15)throw Error('Render version not confirmed');
 await new Promise(r=>setTimeout(r,8000))
 }
 const ctx=b.contexts()[0], second=await ctx.newPage();
 let sends=0,adjusts=0;
 await ctx.route('**/*',async route=>{
 const name=new URL(route.request().url()).pathname;
 if(name==='/')return route.fulfill({contentType:'text/html',body:fs.readFileSync('static/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
 if(name.startsWith('/static/')&&fs.existsSync('.'+name))return route.fulfill({path:'.'+name});
 if(name==='/api/extractions' && route.request().method()==='POST'){
 sends++;await new Promise(r=>setTimeout(r,350));return route.fulfill({json:{id:1}})}
 if(name==='/api/stock/8'){
 adjusts++;return route.fulfill({status:route.request().postDataJSON().expected_updated_at==='new'?200:409,json:{}})}
 if(name==='/api/stock')return route.fulfill({json:[{id:8,current_quantity:95,updated_at:'new',coffee:{name:'Prisma'}}]});
 if(name.startsWith('/api/'))return route.fulfill({json:[]});
 return route.abort();
 });
 
 for(const page of [p,second]){
 await page.goto('http://localhost/#/profile');
 await page.evaluate(async()=>{
 localStorage.setItem('coffee_lab_token','fixture');localStorage.setItem('coffee_lab_user','{"id":1}');
 document.getElementById('app').classList.remove('hidden');
 await import('/static/js/offline/offline.js');
 window.queue=await import('/static/js/offline/queue.js');
 document.getElementById('open-sync').click();
 });
 }
 await p.evaluate(async()=>{
 await queue.addToOfflineQueue({endpoint:'/api/extractions',method:'POST',body:{operation_id:'test',brew_dose:15}});
 await queue.addToOfflineQueue({endpoint:'/api/stock/8',method:'PUT',body:{expected_updated_at:'old',current_quantity:80,min_quantity:20}});
 });
 await Promise.all([p,second].map(page=>page.evaluate(()=>window.dispatchEvent(new Event('online')))));
 await p.waitForFunction(()=>queue.getOfflineQueue()[0]?.stockConflict);
 if(sends!==1||adjusts!==1)throw Error('duplicate '+sends+' '+adjusts);
 for(const width of [320,390]){
 await p.setViewportSize({width,height:640});
 if(!await p.evaluate(()=>{const d=document.querySelector('#sync-center');return d.open&&d.scrollWidth<=d.clientWidth}))throw Error('overflow');
 console.log('SHOTsync'+width+'='+(await p.screenshot({type:'jpeg',quality:65})).toString('base64'));
 }
 p.on('dialog',d=>d.accept());
 await p.getByText('Comparar saldo',{exact:true}).click();
 await p.waitForFunction(()=>queue.getOfflineQueue().length===0);
 if(adjusts!==2)throw Error('wrong count');
 console.log('MOBILE sync two tabs and conflict ok');
 await p.evaluate(async()=>{
 const {state}=await import('/static/js/shared/state.js');
 state.token='other';state.user={id:2};localStorage.setItem('coffee_lab_token','other');
 window.dispatchEvent(new Event('coffee:signed-in'));
 if(!document.querySelector('#sync-summary').textContent.includes('nenhum')) throw Error('leak');
 });
 console.log('MOBILE account ok');
 }finally{await b.close()}
});