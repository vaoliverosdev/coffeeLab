const test=require('node:test'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
test('Mobile review of 18.40',async()=>{
 for(let i=0;i<16;i++){
 const base='https://coffee-lab.onrender.com';
 try{
 const get=async path=>(await fetch(base+path,{signal:AbortSignal.timeout(10000)})).text();
 const [sw,html,api]=await Promise.all(['/sw.js','/','/openapi.json'].map(get));
 const mode=JSON.parse(api).paths['/api/community/posts'].get.parameters.find(p=>p.name==='mode');
 if(sw.includes('coffee-lab-v18.40')&&html.includes('Meus comentários')&&mode.schema.enum.includes('comments')){console.log('MOBILE published 18.40 confirmed');break}
 }catch{}
 if(i===15)throw Error('Render version not confirmed');
 await new Promise(r=>setTimeout(r,8000))
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-'));
 require('node:child_process').execFileSync('npm',['install','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund','playwright-core@1.51.1']);
 const {chromium}=require(dir+'/node_modules/playwright-core');
 const b=await chromium.launch({channel:'chrome'});
 try{
 const context=await b.newContext({isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const p=await context.newPage();
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>console.log('MOBILE error',e.message));
 let deleted=false;
 await p.route('**/*',async route=>{
 const u=new URL(route.request().url()), name=u.pathname;
 if(u.hostname!=='localhost') return route.abort();
 if(name==='/')return route.fulfill({contentType:'text/html',body:fs.readFileSync('static/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
 if(name.startsWith('/static/')&&fs.existsSync('.'+name))return route.fulfill({path:'.'+name});
 if(name==='/api/community/posts'){
 const mine=u.searchParams.get('mode')==='comments';
 return route.fulfill({json:{items:mine&&!deleted?[{id:31,comment:true,mine:true,created:'2026-12-14T12:00:00',body:'Fiz o V60 com a moagem mais fina e ficou mais doce!'}]:[],more:false,handle:null,moderator:false}})}
 if(name==='/api/community/entries/31'&&route.request().method()==='DELETE'){deleted=true;return route.fulfill({json:{ok:true}})}
 return route.abort();
 });
 p.on('dialog',d=>d.accept());
 for(const width of [320,390]){
 deleted=false;
 await p.setViewportSize({width,height:720});
 await p.goto('http://localhost/?width='+width+'#/community');
 await p.evaluate(async w=>{
 document.documentElement.classList.add('coffee-lab-mobile');
 document.documentElement.dataset.theme=w===390?'light':'dark';
 document.getElementById('app').classList.remove('hidden');
 document.getElementById('view-community').classList.add('active');
 const {state}=await import('/static/js/shared/state.js');
 state.token='fixture';state.user={id:1};
 const m=await import('/static/js/features/community.js');
 await m.openCommunity();
 },width);
 await p.getByText('Meus comentários',{exact:true}).click();
 const button=p.getByText('Excluir comentário',{exact:true});
 await button.waitFor();
 if(await p.locator('#social-feed [data-act]').count()!==1)throw Error('Unexpected controls');
 console.log('SHOTsocial'+width+'='+(await p.screenshot({type:'jpeg',quality:65})).toString('base64'));
 await button.click();
 await p.getByText('Você ainda não tem comentários na comunidade.',{exact:true}).waitFor();
 if(!deleted)throw Error('Not deleted');
 console.log('MOBILE community ok',width)
 }
 }finally{await b.close()}
});