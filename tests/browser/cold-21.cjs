const {test}=require('node:test');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');

test('Duas infusões no celular e detalhe do segundo café',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const now=Date.now(), hour=3600000;
  const rows=['Prisma','Bela Época'].map((coffee,i)=>({
    key:'batch-'+i,started:new Date(now-hour),due:new Date(now+hour*(i?3:1)),
    plan:{coffee,request:{dose:50,water:500,minutes:i?240:120,filtration:'Papel',style:'Concentrado',dilution:100},recipe:{name:'Teste'}}
  }));
  await page.route('**/api/cold',route=>route.fulfill({json:rows}));
  await page.goto(process.env.PUBLIC_BASE_URL+'/',{waitUntil:'domcontentloaded'});
  await page.evaluate(async()=>{
    const {state}=await import('/static/js/shared/state.js');
    const {loadCold}=await import('/static/js/features/cold.js');
    state.token='mock';
    await loadCold();
    document.body.prepend(document.querySelector('#cold-prep'));
  });
  for(const selector of ['#cold-active','#cold-prep']){
    assert.deepEqual(await page.locator(selector+' .ice-percent').allTextContents(),['50%','25%']);
  }
  assert.ok(await page.locator('#cold-prep').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.locator('#cold-prep [data-detail]').last().click();
  assert.equal(await page.locator('#cold-title').innerText(),'Bela Época');
  assert.equal(await page.locator('#ice-form').count(),0);
  const time=page.locator('#cold-dialog output');
  const before=await time.innerText();
  await page.waitForFunction(value=>document.querySelector('#cold-dialog output').textContent!==value,before);
  await page.locator('#ice-close').click();
  assert.equal(await page.locator('#cold-dialog[open]').count(),0);
});
