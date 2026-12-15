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
  assert.equal(await page.locator('.step-seconds').first().inputValue(),'12');
  await page.fill('#recipe-water-weight','550');
  await page.locator('#recipe-water-weight').blur();
  assert.equal(await page.locator('.step-grams').first().inputValue(),'550');
  await page.click('#recipe-form button[type=submit]');
  await page.selectOption('#filter-recipe-method','Cold Brew');
  await page.click('#recipe-grid .btn-share');
  await page.waitForSelector('#share-editor-modal');
  await page.click('#share-editor-close');
  await page.click('#recipe-grid .btn-prepare');
  await page.click('.bean-choice');
  await page.click('#brew-confirm');
  await page.clock.setFixedTime(new Date(Date.now() - 12 * 3600000));
  await page.click('#btn-guided-playpause');
  await page.click('#btn-close-guided');
  const context = page.context();
  await page.close();

  const resume = await context.newPage();
  resume.setDefaultTimeout(9000);
  resume.on('pageerror', err => errors.push(err.message));
  // Clock overrides belong to the entire context, including newly opened tabs.
  await resume.clock.setFixedTime(new Date());
  await resume.goto(base + '/#/dashboard');
  await resume.click('#resume-brew');
  assert.match(await resume.innerText('#guided-timer'),/^12:00:/);
  assert.equal(await resume.inputValue('#guided-water'),'550');
  assert.ok(await resume.locator('#guided-timer').evaluate(el=>el.scrollWidth<=el.clientWidth));
  const tab = await resume.context().newPage();
  await tab.goto(base+'/#/dashboard');
  let deliveries = 0;
  context.on('request', req => {
    if (req.method() === 'POST' && req.url() === base + '/api/extractions') deliveries++;
  });
  await resume.context().setOffline(true);
  await resume.click('#btn-guided-next');
  await resume.click('#btn-guided-next');
  await resume.fill('#actual-water','498');
  await resume.click('#guided-review button[value=save]');
  await resume.waitForSelector('#review-adjustment');
  deliveries = 0;
  await resume.context().setOffline(false);
  await resume.waitForSelector('#review-adjustment',{state:'hidden'});
  assert.equal(deliveries,1);
  const rows = await api('extractions');
  assert.equal(rows.length,1);
  assert.equal(rows[0].actual_water,498);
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
  assert.deepEqual(errors,[]);
});
