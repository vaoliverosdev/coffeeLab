const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

const base = 'http://127.0.0.1:8100';
const password = 'StrongPass42';

async function account(page, name) {
  const email = name + '@example.com';
  const request = page.request;
  const fresh = await request.post(base + '/api/auth/register', {data:{name, email, password}});
  assert.equal(fresh.status(), 200);
  const token = (await fresh.json()).dev_verification_url.split('token=')[1];
  assert.ok((await request.post(base + '/api/auth/verify-email', {data:{token}})).ok());
  await page.goto(base + '/#/dashboard');
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#app');
  const auth = await page.evaluate(() => localStorage.getItem('coffee_lab_token'));
  return async (path, method='GET', data) => {
    const result = await request.fetch(base + '/api/' + path, {
      method, data, headers:{Authorization:'Bearer ' + auth}
    });
    assert.ok(result.ok(), method + ' ' + path + ' ' + result.status());
    return result.json();
  };
}

test('Cold Brew overnight, offline finish, two tabs and account isolation', async t => {
  const browser = await chromium.launch({channel:'chrome'});
  t.after(() => browser.close());
  const errors = [];
  async function mobile(width) {
    const context = await browser.newContext({isMobile:true,hasTouch:true,
      viewport:{width,height:760},timezoneId:'America/Sao_Paulo'});
    await context.route('**/*', route => route.request().url().startsWith(base + '/') ?
      route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', err => {errors.push(err.message); console.log('Browser error',err.message)});
    page.setDefaultTimeout(9000);
    return page;
  }
  const page = await mobile(320), other = await mobile(390);
  const [api, reader] = await Promise.all([account(page,'barista'),account(other,'reader')]);
  await api('coffees','POST',{name:'Arara',origin:'BR',roastery:'Lab'});
  const [stock] = await api('stock');
  await api('stock/'+stock.id,'PUT',{current_quantity:200});
  await page.waitForFunction(async () => {
    const { getOfflineCache } = await import('/static/js/offline/cache.js');
    return !!(await getOfflineCache('/api/dashboard'));
  });
  let unblock;
  const slow = new Promise(resolve => {unblock = resolve;});
  await page.route('**/api/v1/dashboard', async route => {await slow; await route.continue();});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#summary-sync').filter({hasText:'Resumo salvo'}).waitFor();
  assert.equal(await page.locator('.dashboard-grid').evaluate(el=>el.inert),false);
  unblock();
  await page.waitForSelector('#summary-sync',{state:'hidden'});
  await page.unroute('**/api/v1/dashboard');
  await page.goto(base + '/#/coffees');
  await page.click('[data-coffee="toggleFav"]');
  await page.waitForSelector('[data-coffee="toggleFav"][aria-pressed=true]');
  await page.goto(base + '/#/stock');
  await page.click('[data-stock="openAdjust"]');
  assert.equal(await page.inputValue('#adjust-qty-input'), '200');
  await page.click('#modal-adjust-close');
  await page.goto(base + '/#/recipes');
  await page.click('#cold-template');
  assert.equal(await page.inputValue('#recipe-method-input'),'Cold Brew');
  assert.equal(await page.inputValue('#cold-hours'),'12');
  await page.fill('#recipe-water-weight','550');
  await page.locator('#recipe-water-weight').blur();
  assert.equal(await page.locator('#regular-steps').isVisible(),false);
  await page.click('#recipe-form button[type=submit]');
  await page.selectOption('#filter-recipe-method','Cold Brew');
  await page.click('#recipe-grid .btn-share');
  await page.waitForSelector('#share-editor-modal');
  await page.click('#share-editor-close');
  await page.click('#recipe-grid .btn-prepare');
  await page.click('.bean-choice');
  const start = new Date(Date.now()-12*3600000);
  await page.fill('#ice-start',await page.evaluate(time=>new Date(time-new Date(time).getTimezoneOffset()*60000).toISOString().slice(0,16),start.getTime()));
  await page.click('#brew-confirm');
  await page.waitForSelector('[data-finish]');
  assert.equal((await api('stock'))[0].current_quantity,150);
  assert.deepEqual(await api('extractions'),[]);
  assert.equal((await api('cold')).length,1);
  assert.ok(await page.locator('#cold-active .ice-card svg.ice-moka').evaluate(el=>el.getBoundingClientRect().width>0));
  const context = page.context();
  await page.close();

  const resume = await context.newPage();
  resume.setDefaultTimeout(9000);
  resume.on('pageerror', err => errors.push(err.message));
  await resume.goto(base + '/#/dashboard');
  await resume.waitForSelector('[data-finish]');
  assert.match(await resume.innerText('.ice-card'),/Hora de filtrar/);
  assert.ok(await resume.locator('#cold-active .ice-card').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await resume.click('#cold-active [data-detail]');
  await resume.evaluate(async()=>{const {loadCold}=await import('/static/js/features/cold.js');await loadCold();});
  assert.ok(await resume.locator('#cold-dialog[open] .ice-detail').isVisible());
  await resume.click('#ice-close');
  const tab = await resume.context().newPage();
  await tab.goto(base+'/#/dashboard');
  let deliveries = 0;
  context.on('request', req => {
    if (req.method() === 'PUT' && req.url().endsWith('/finish')) deliveries++;
  });
  await resume.context().setOffline(true);
  await resume.click('[data-finish]');
  await resume.fill('#ice-yield','410');
  await resume.fill('#ice-dilute','100');
  await resume.selectOption('#ice-rating','5');
  await resume.click('#ice-form button[type=submit]');
  await resume.waitForSelector('#review-adjustment');
  deliveries = 0;
  await resume.context().setOffline(false);
  await resume.waitForSelector('#review-adjustment',{state:'hidden'});
  assert.equal(deliveries,1);
  const rows = await api('extractions');
  assert.equal(rows.length,1);
  assert.equal(rows[0].actual_water,550);
  assert.equal(rows[0].cold_result.volume,510);
  assert.deepEqual(await api('cold'),[]);
  await resume.goto(base + '/#/stats');
  await resume.waitForSelector('#cold-stats h2');
  assert.match(await resume.innerText('#cold-stats'), /510 ml/);
  await resume.selectOption('#stats-filter-time','7');
  await resume.waitForSelector('#stats-summary-cards .card');
  assert.ok(rows[0].total_time>=43200 && rows[0].total_time<43320);
  const [after] = await api('stock');
  assert.equal(after.current_quantity,150);
  assert.ok(after.is_opened);
  assert.deepEqual(await reader('extractions'),[]);
  assert.deepEqual(await reader('stock'),[]);
  await api('studio/me','PUT',{handle:'barista_test',visible:true});
  await reader('studio/me','PUT',{handle:'reader_test',visible:true});
  const post = await api('community/posts','POST',{kind:'brew',source:rows[0].id,body:'Infusão da casa'});
  await other.goto(base + '/#/community');
  const card = other.locator('#social-feed [data-entry="' + post.id + '"]');
  await card.getByText('Infusão da casa').waitFor();
  await card.locator('[data-act=like]').click();
  await card.locator('[data-act=like][aria-pressed=true]').waitFor();
  assert.equal((await api('notifications')).filter(row=>row.type==='like').length,1);
  await api('studio/me','PUT',{handle:'barista_test',visible:false});
  await other.reload();
  await other.locator('#social-status').filter({hasText:'Ainda não há publicações'}).waitFor();
  await other.goto(base + '/#/beverages');
  await other.waitForSelector('#beverages-list .card, #beverages-list > *');
  await other.goto(base + '/#/recipes');
  await other.waitForSelector('#cold-template');
  const motor = await other.locator('#motor-coffee').elementHandle();
  await other.goto(base + '/#/dashboard');
  await other.waitForSelector('#view-dashboard.active');
  await other.goto(base + '/#/recipes');
  await other.waitForSelector('#view-recipes.active');
  assert.ok(await motor.evaluate(input => input === document.getElementById('motor-coffee')));
  assert.equal(await other.evaluate(()=>typeof window.recipeActions),'undefined');
  await other.goto(base + '/#/profile');
  await other.click('#devices-panel summary');
  await other.locator('#devices-list article').filter({hasText:'Esta sessão'}).waitFor();
  assert.ok(await other.evaluate(()=>localStorage.getItem('coffee_lab_token').startsWith('browser.')));
  await other.click('#export-panel summary');
  const download = other.waitForEvent('download');
  await other.click('#export-data');
  assert.match((await download).suggestedFilename(),/^coffee-lab-.*json$/);
  await other.click('#erase-panel summary');
  await other.fill('#erase-text','EXCLUIR');
  await other.fill('#erase-password',password);
  other.once('dialog',dialog=>dialog.accept());
  await other.click('#erase-form button');
  await other.waitForSelector('#login-form');
  assert.equal((await api('extractions')).length,1);
  assert.deepEqual(errors,[]);
});


test('installed app reopens without hosting and does not cache API responses', async t => {
  const browser = await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const context = await browser.newContext({viewport:{width:360,height:740},isMobile:true});
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.route('**/*', route=>route.request().url().startsWith(base+'/') ?
    route.continue() : route.abort());
  await page.goto(base+'/');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#login-form');
  await page.click('#go-to-register');
  await page.waitForSelector('#register-form');
  assert.ok(await page.evaluate(async ()=>{
    const cache = await caches.open((await caches.keys()).find(key=>key.startsWith('coffee-lab-v')));
    return (await cache.keys()).every(req=>!new URL(req.url).pathname.startsWith('/api/'));
  }));
});

test('Painel personalizado, estoque e preparo rápido',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(10000);
  const api=await account(page,'ritual');
  await page.waitForSelector('#home-edit');
  await page.click('#home-edit');
  await page.getByRole('button',{name:'Subir Evolução sensorial'}).click();
  await page.getByLabel('Dica da Moka',{exact:true}).uncheck();
  await page.getByRole('button',{name:'Salvar painel'}).click();
  await api('coffees','POST',{name:'Prisma',origin:'BR',roastery:'Lab'});
  const [stock]=await api('stock');
  await api('stock/'+stock.id,'PUT',{current_quantity:120});
  await api('recipes','POST',{name:'Meu V60',method:'V60',coffee_weight:15,water_weight:240,
    grind_size:'Media fina',water_temp:94,steps:['Bloom · [+45 g · 40 s]','Completar · [até 240 g · 30 s]']});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#home-start');
  await page.waitForFunction(()=>document.querySelector('#home-moka').classList.contains('home-omitted'));
  assert.equal(await page.locator('#home-widgets > :nth-child(3)').getAttribute('id'),'home-senses');
  assert.match(await page.innerText('#welcome-title'),/ritual/i);
  assert.ok(await page.locator('#home-widgets').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.click('#home-start');
  await page.waitForSelector('#brew-plan');
  assert.equal(await page.inputValue('#brew-grams'),'15');
  assert.equal((await api('stock'))[0].current_quantity,120);
  await page.click('#brew-bean button');
  assert.deepEqual(await checkScreen(page,'#lab-dialog'),[]);
  await page.click('#brew-confirm');
  assert.deepEqual(await checkScreen(page,'#guided-mode-modal'),[]);
  await page.click('#btn-guided-playpause');
  assert.equal(await page.inputValue('#guided-water'),'45');
  await page.click('#brew-settings summary');
  await page.fill('#stage-seconds','60');
  await page.click('#stage-apply');
  assert.match(await page.innerText('#guided-step-indicator'),/60 s/);
  await page.check('#brew-left');
  await page.click('#btn-guided-next');
  assert.equal(await page.inputValue('#guided-water'),'240');
  await page.click('#brew-prev');
  assert.equal(await page.inputValue('#guided-water'),'45');
  assert.equal(await page.inputValue('#stage-seconds'),'60');
  await page.waitForFunction(()=>document.querySelector('#guided-timer').innerText!=='00:00');
  await page.click('#btn-close-guided');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.click('#resume-brew');
  assert.equal(await page.inputValue('#stage-seconds'),'60');
  assert.ok(await page.isChecked('#brew-left'));
  await page.click('#btn-guided-playpause');
  await page.click('#btn-guided-next');
  assert.equal(await page.inputValue('#guided-water'),'240');
  for (const viewport of [{width:320,height:640},{width:740,height:360}]) {
    await page.setViewportSize(viewport);
    const rect=await page.locator('#btn-guided-next').boundingBox();
    assert.ok(rect.height>=58 && rect.x>=0 && rect.y+rect.height<=viewport.height,JSON.stringify(rect));
  }
  await page.setViewportSize({width:390,height:800});
  await page.click('#btn-guided-next');
  await page.click('#brew-stars [data-score="4"]');
  assert.deepEqual(await checkScreen(page,'#guided-review'),[]);
  await page.fill('#guided-notes','Doce e equilibrado');
  await page.click('#copy-water');
  await page.click('#guided-review [value=save]');
  await page.waitForSelector('#guided-mode-modal',{state:'hidden'});
  const [record]=await api('extractions');
  assert.equal(record.rating,4);
  assert.equal(record.notes,'Doce e equilibrado');
  assert.equal((await api('stock'))[0].current_quantity,105);
  await page.evaluate(()=>location.hash='#/ai');
  await page.evaluate(()=>{
    const original=window.fetch;
    window.fetch=async (url,options)=>{
      if(String(url).endsWith('/ai/chat')){
        window.testConsent=JSON.parse(options.body);
        return Response.json({detail:'Teste indisponível'},{status:503});
      }
      return original(url,options);
    };
  });
  await page.check('#ai-routine');
  await page.check('#ai-use-profile');
  await page.fill('#ai-chat-input','Teste de permissões');
  await page.locator('#ai-chat-form').evaluate(form=>form.requestSubmit());
  await page.waitForFunction(()=>window.testConsent && !document.querySelector('#ai-routine').disabled);
  const sent=await page.evaluate(()=>window.testConsent);
  assert.ok(sent?.use_profile && sent?.use_routine,await page.innerText('#ai-feedback'));
  assert.equal(await page.isChecked('#ai-routine'),false);
  assert.equal(await page.isChecked('#ai-use-profile'),false);
  await page.evaluate(()=>{window.testConsent=null;});
  await page.fill('#ai-chat-input','Segunda pergunta sem contexto');
  await page.locator('#ai-chat-form button').tap();
  await page.waitForFunction(()=>window.testConsent && !document.querySelector('#ai-routine').disabled);
  const retry=await page.evaluate(()=>window.testConsent);
  assert.equal(retry.use_profile,false);
  assert.equal(retry.use_routine,false);
  assert.ok(!retry.routine);
  await page.click('#moka-open');
  await page.waitForSelector('#moka-change',{timeout:6000});
  await page.selectOption('#moka-taste','1');
  assert.match(await page.innerText('#moka-test'),/Afine/);
  await page.click('#moka-log');
  assert.match(await page.innerText('#moka-results'),/Melhorou/);
  await page.selectOption('#moka-variant','2');
  await page.click('#moka-save');
  await page.waitForFunction(()=>document.querySelector('#moka-status').textContent.includes('salva'),null,{timeout:5000});
  assert.ok((await api('recipes')).some(r=>r.name.includes('mais grossa')));
  await page.click('#moka-lab form button');
  await page.evaluate(()=>location.hash='#/profile');
  await page.click('#report-week');
  await page.waitForSelector('#moka-report');
  assert.match(await page.innerText('#moka-report'),/4\/5/);
  await page.click('#report-test-'+record.id);
  await page.waitForSelector('#moka-brew');
  assert.equal(await page.locator('#moka-brew option').count(),1);
  assert.ok((await page.innerText('#moka-brew')).includes('#'+record.id+' ·'));
  await page.click('#moka-lab form button');
  await page.click('#report-week');
  await page.click('#report-share');
  await page.waitForSelector('#lab-art');
  await page.click('#lab-close');
  for(const period of ['month','year']){
    await page.click('#lab-'+period,{timeout:7000});
    const preview=()=>page.locator('#lab-art').evaluate(c=>c.toDataURL());
    const original=await preview();
    await page.selectOption('#lab-palette',{index:2});
    assert.ok(original!==await preview());
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:6000}),page.click('#lab-use')]);
    assert.equal(download.suggestedFilename(),'Coffee-Lab-'+period+'.png');
    assert.equal(await download.failure(),null);
    await page.click('#lab-close');
  }
  assert.equal((await api('stock'))[0].current_quantity,105);
});

test('Guia da Moka, teclado, preferências, telas estreitas e acessibilidade', async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:700},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  await page.goto(base+'/');
  await page.waitForSelector('#login-email');
  await audit('#auth-screen');
  const api=await account(page,'ritualguide');
  async function audit(selector){
    await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    const violations=await page.evaluate(async selector=>{
      const report=await window.axe.run(document.querySelector(selector),{
        runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
      });
      return report.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]);
    },selector);
    assert.deepEqual(violations,[]);
  }
  await page.waitForSelector('#ritual-start');
  await audit('.quick-nav');
  await audit('#view-dashboard');
  await page.click('#ritual-start');
  await page.check('#ritual-options input >> nth=0');
  await page.click('#ritual-next');
  await page.getByLabel('Chemex',{exact:true}).check();
  await audit('#ritual-guide');
  await page.keyboard.press('Escape');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.click('#ritual-start');
  assert.ok(await page.getByLabel('Chemex',{exact:true}).isChecked());
  await page.click('#ritual-later');
  await page.goto(base+'/#/profile');
  await page.click('#ritual-profile');
  await page.click('#ritual-next');
  await page.getByLabel('Chocolate',{exact:true}).check();
  await page.click('#ritual-next');
  await page.getByLabel('Moedor',{exact:true}).check();
  await page.click('#ritual-next');
  assert.match(await page.innerText('#ritual-options'),/Chemex/);
  await page.click('#ritual-next');
  await page.click('.quick-nav [data-view="recipes"]');
  await page.fill('#recipe-search','semresultados');
  await page.locator('#recipe-grid').getByText('Limpar filtros').click();
  assert.equal(await page.inputValue('#recipe-search'),'');
  await page.click('#btn-add-recipe');
  assert.equal(await page.inputValue('#recipe-method-input'),'Chemex');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#recipe-modal',{state:'hidden'});
  await page.click('.quick-nav [data-view="coffees"]');
  await page.waitForSelector('#coffee-search');
  await audit('#view-coffees');
  await page.locator('#btn-add-coffee').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#modal-coffee-title');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#coffee-modal',{state:'hidden'});
  assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-add-coffee');
  await page.locator('#skip-main').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
  for(const width of [320,390,820]){
    await page.setViewportSize({width,height:760});
    assert.ok(await page.locator('.quick-nav').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await page.locator('.topbar').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.deepEqual(await api('extractions'),[]);
});

async function checkScreen(page,selector){
  if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const issues=await page.evaluate(async selector=>{
    const node=document.querySelector(selector);
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    await frame();
    const active=node.getAnimations({subtree:true}).filter(a=>
      a.playState==='running' && Number.isFinite(a.effect.getComputedTiming().endTime));
    await Promise.allSettled(active.map(animation=>animation.finished));
    await frame();
    const report=await window.axe.run(node,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
    const problems=report.violations.map(v=>[v.id,v.nodes[0].failureSummary,v.nodes.map(n=>n.target)]);
    if(node.scrollWidth>node.clientWidth+2) problems.push(['overflow',node.clientWidth,node.scrollWidth]);
    return problems;
  },selector);
  console.log('Audit',selector,JSON.stringify(issues));
  return issues;
}
test('Revisão mobile das telas da fase 8',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const api=await account(page,'mobileaudit');
  await page.waitForSelector('#ritual-start');
  await page.click('#notifications-toggle');
  await page.waitForSelector('#notifications-panel');
  for(const width of [320,390,820,360]){
    await page.setViewportSize({width,height:740});
    const bounds=await page.locator('#notifications-panel').boundingBox();
    assert.ok(bounds && bounds.x>=0 && bounds.x+bounds.width<=width+1,JSON.stringify({width,bounds}));
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#notifications-toggle','aria-expanded'),'false');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'notifications-toggle');
  const problems=[];
  for(const theme of ['dark','light']){
    await page.goto(base+'/#/dashboard');
    if(await page.getAttribute('html','data-theme')!==theme) {
      await page.click('#theme-toggle');
      await page.waitForFunction(()=>!document.documentElement.classList.contains('theme-switching'));
      assert.equal(await page.getAttribute('html','data-theme'),theme);
      problems.push(...await checkScreen(page,'#view-dashboard'));
    }
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForSelector('#home-start');
    assert.equal(await page.getAttribute('html','data-theme'),theme);
    for(const name of ['dashboard','coffees','recipes','stock','extractions','sensory','profile','ai','stats','inbox','community','discover','explorer','beverages']){
      await page.goto(base+'/#/'+name);
      const sel='#view-'+name;
      await page.waitForSelector(sel+'.active');
      const ready={profile:'#barista-info',stats:'.coffee-day-cell',discover:'#discovery-tabs button'};
      if(ready[name]) await page.waitForSelector(ready[name],{state:'attached'});
      await page.waitForFunction(()=>document.querySelector('#view-loading').hidden);
      problems.push(...await checkScreen(page,sel));
      if(['coffees','recipes'].includes(name)){
        const type=name.slice(0,-1);
        await page.click('#btn-add-'+type);
        problems.push(...await checkScreen(page,'#'+type+'-modal'));
        await page.keyboard.press('Escape');
        await page.waitForSelector('#'+type+'-modal',{state:'hidden'});
      }
    }
  }
  await api('coffees','POST',{name:'Controle',origin:'BR',roastery:'Lab'});
  await page.goto(base+'/#/dashboard');
  await page.waitForFunction(()=>document.getElementById('dashboard-next-title').textContent==='Quanto café você tem?');
  assert.equal(await page.locator('#dashboard-onboarding-steps a[href="#/stock"].done').count(),0);
  assert.deepEqual(problems,[]);
});
