const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('background push opens the inbox without exposing social content', async () => {
  const listeners = {};
  const self = {
    addEventListener: (name, handler) => { listeners[name] = handler; },
    registration: { showNotification: async (title, options) => ({title,options}) },
  };
  vm.runInNewContext(fs.readFileSync('sw.js','utf8'), {self});
  let result;
  listeners.push({waitUntil: promise => {result = promise;}});
  const {title,options} = await result;
  assert.equal(title, 'Coffee Lab');
  assert.equal(options.data.action_url, '#/inbox');
  assert.equal(options.body, 'Há novidades na sua comunidade.');
});

test('a due infusion triggers one reminder followed by the regular inbox', async () => {
  const listeners = {};
  const self = {
    addEventListener: (name, handler) => { listeners[name] = handler; },
    registration: { showNotification: async (title, options) => ({title,options}) },
  };
  let dates = [Date.now()-5000, Date.now()+3600000];
  const caches = {open: async () => ({
    match: async () => ({json: async () => dates}),
    put: async (_, response) => { dates = await response.json(); }
  })};
  vm.runInNewContext(fs.readFileSync('sw.js','utf8'), {self, caches, Response});
  let result;
  const waitUntil = promise => {result = promise;};
  listeners.push({waitUntil});
  assert.equal((await result).options.data.action_url, '#/dashboard');
  assert.equal(dates.length, 1);
  listeners.push({waitUntil});
  assert.equal((await result).options.data.action_url, '#/inbox');
});

test('installed shell opens without network and private routes never hit its cache', async () => {
  const listeners = {};
  const origin = 'https://example.test';
  const self = {location:{origin}, addEventListener:(name,fn)=>{listeners[name]=fn;}};
  const hits = [];
  const caches = {open:async()=>({match:async key=>{hits.push(key); return 'offline shell';}})};
  vm.runInNewContext(fs.readFileSync('sw.js','utf8'), {self,caches,URL,fetch:()=>{throw Error('Network used')}});
  function navigate(path) {
    let response;
    listeners.fetch({request:{method:'GET',url:origin+path,mode:'navigate'},respondWith:r=>{response=r;}});
    return response;
  }
  assert.equal(await navigate('/'), 'offline shell');
  assert.equal(navigate('/api/v1/auth/export'), undefined);
  assert.equal(navigate('/health/ready'), undefined);
  assert.deepEqual(hits,['/static/index.html']);
});
