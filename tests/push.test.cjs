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
