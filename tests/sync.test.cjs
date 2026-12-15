const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture() {
  const entries = new Map([['coffee_lab_token', 'one']]);
  const read = file => fs.readFileSync('static/js/offline/' + file + '.js', 'utf8')
    .replace(/^import .*;$/gm, '').split('export {')[0];
  const dom = {classList:{toggle() {}}, addEventListener(){}, close(){}, replaceChildren(){}};
  const context = vm.createContext({
    state:{user:{id:1},token:'one'}, console, crypto:require('node:crypto'), Event,
    localStorage:{getItem:k=>entries.get(k),setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)},
    document:{getElementById:()=>dom,addEventListener(){}}, window:new EventTarget(),
    navigator:{onLine:true, locks:{request:(_, ...args)=>args.at(-1)(true)}},
    structuredClone, AbortController, URLSearchParams, setTimeout:()=>0, clearTimeout(){},
    showToast(){}, route(){},
  });
  vm.runInContext(read('cache') + '\n' + read('queue') + '\n' + read('offline'), context);
  return context;
}

test('offline retry respects backoff, Retry-After and operation IDs', async () => {
  const c = fixture();
  const row = await c.addToOfflineQueue({endpoint:'/api/stock/3/refill?quantity_added=100',method:'POST'});
  let calls=0;
  c.fetch = async url => {
    calls++;
    assert.ok(url.endsWith('operation_id=' + row.id));
    return new Response(null,{status:429,headers:{'Retry-After':'60'}});
  };
  const start = Date.now();
  await c.run();
  assert.ok(c.getOfflineQueue()[0].nextAt >= start + 60000);
  await c.run();
  assert.equal(calls,1);
  assert.ok(c.retry({attempts:2}).nextAt >= start + 20000);
  c.fetch = async () => new Response(null,{status:204});
  await c.run(row.id);
  assert.equal(c.getOfflineQueue().length,0);
  assert.ok(c.localStorage.getItem(c.getOfflineQueueKey()+':last'));
});

test('account switch during replay never commits into another queue', async () => {
  const c = fixture();
  const action={method:'POST',endpoint:'/api/extractions',body:{operation_id:'a'}};
  await c.addToOfflineQueue(action);
  const old=c.getOfflineQueueKey();
  c.fetch = async () => {
    c.state.token='two';
    c.localStorage.setItem('coffee_lab_token','two');
    c.state.user.id=2;
    await c.addToOfflineQueue({...action,body:{operation_id:'b'}});
    return new Response();
  };
  await c.run();
  assert.equal(JSON.parse(c.localStorage.getItem(old))[0].body.operation_id,'a');
  assert.equal(c.getOfflineQueue()[0].body.operation_id,'b');
  assert.equal(c.localStorage.getItem(c.getOfflineQueueKey()+':last'),undefined);
});

test('ambiguous POST waits for review and preserves concurrent additions', async () => {
  const c = fixture();
  await c.addToOfflineQueue({method:'POST',endpoint:'/api/coffees'});
  c.fetch = async () => {
    await c.addToOfflineQueue({method:'DELETE',endpoint:'/api/recipes/1'});
    throw Error('network');
  };
  await c.run();
  assert.equal(c.getOfflineQueue().length,2);
  assert.equal(c.getOfflineQueue()[0].uncertain,true);
  assert.equal(c.getOfflineQueue()[0].failedPermanently,true);
});
