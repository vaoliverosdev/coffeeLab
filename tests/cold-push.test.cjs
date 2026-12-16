const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
test('Cold Brew com app fechado: andamento, filtragem e push social', async()=>{
  const handlers={}, shown=[];
  let now=Date.now(), stored;
  const start=now;
  const cache={put:async(k,v)=>{stored=await v.json()},match:async()=>({json:async()=>stored})};
  const self={addEventListener:(k,f)=>(handlers[k]??=[]).push(f),
    registration:{showNotification:(title,opts)=>shown.push([title,opts.body])}};
  vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{self,Response,caches:{open:async()=>cache},Date:{now:()=>now},URL});
  let work;
  const waitUntil=p=>{work=p};
  handlers.message.forEach(fn=>fn({waitUntil,data:{type:'cold-times',dates:[3600000,7200000].map(time=>({time:start+time,started:start,due:start+7200000}))}}));
  await work;
  assert.equal(stored.length,2);
  for(const delta of [3600000,7200000,7201000]) {now=start+delta;handlers.push.forEach(fn=>fn({waitUntil}));await work}
  assert.match(shown[0][1],/50%/);
  assert.match(shown[1][0],/filtrar/);
  assert.match(shown[2][1],/comunidade/);
});
