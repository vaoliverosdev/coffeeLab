const {test} = require('node:test');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
test('Northflank public smoke read only',async t=>{
 const base='https://p01--coffee-lab--z6fy6grlsgby.code.run';
 const b=await chromium.launch({channel:'chrome'});
 t.after(()=>b.close());
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await p.route('**/*',route=>{
  const req=route.request();
  return req.method()==='GET' && req.url().startsWith(base+'/')?route.continue():route.abort();
 });
 for(let i=0;i<4;i++){
   try{
    const get=async url=>(await fetch(base+url,{signal:AbortSignal.timeout(12000)})).text();
    const [sw,schema]=await Promise.all(['/sw.js','/api/v1/openapi.json'].map(get));
    console.log('NF response',sw.slice(0,50));
    if(sw.includes('coffee-lab-v18.46') && JSON.parse(schema).paths['/api/v1/auth/sessions'] && JSON.parse(schema).paths['/api/v1/auth/export'])break;
   }catch(e){console.log("NF status",e.cause?.code || e.name)}
   if(i===3)throw Error('Northflank not updated');
   await new Promise(r=>setTimeout(r,8000));
 }
 const result=await fetch(base+'/api/v1/auth/sessions');
 assert.equal(result.headers.get('API-Version'),'v1');
 assert.equal(result.status,401);
 assert.equal((await result.json()).code,'unauthorized');
 for (const path of ['/health/live','/health/ready']) {
    const before=performance.now();
    const check=await fetch(base+path);
    console.log("Warm timing",path,Math.round(performance.now()-before),check.headers.get('Server-Timing'));
    if(path.endsWith('ready')) assert.match(check.headers.get('Server-Timing'), /db;dur=/);
    console.log('NF revision',check.headers.get('x-coffee-revision'));assert.equal(check.status,200);
    assert.equal((await check.json()).status,'ok');
    assert.ok(check.headers.get('X-Request-ID'));
 }
 assert.equal((await fetch(base+'/api/ops/metrics')).status,404);
 const config=await fetch(base+'/api/auth/config',{headers:{Origin:base}});
 console.log('NF Google enabled', (await config.json()).google_enabled,'origin matches',config.headers.get('access-control-allow-origin')===base);
 await p.goto(base+'/');
 assert.equal(await p.locator('#summary-sync').count(),1);
 await p.locator('#login-form').waitFor();
  const art=await fetch(base+'/static/icons/moka-iced.webp');assert.equal(art.status,200);
 assert.equal(await p.locator('#cold-template').count(),1);
 await p.locator('#go-to-register').click();
 await p.locator('#register-form').waitFor();
 console.log('Northflank 18.46 confirmed');
});