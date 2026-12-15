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
