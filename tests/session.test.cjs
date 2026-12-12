const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('a late request cannot save data or enqueue an action under a different account', async () => {
  const state = {token: 'first'};
  let release;
  const writes = [];
  const context = vm.createContext({
    navigator: {onLine: true}, FormData, console,
    fetch: () => new Promise(resolve => { release = resolve; }),
  });
  const mocks = {
    './state.js': {state},
    './ui.js': {showToast() {}, formatApiDetail() {}, retryHint() {}},
    '../offline/cache.js': {
      getOfflineCache() {}, getStockBaseUpdatedAt() {}, shouldSkipOfflineQueue: () => false,
      saveOfflineCache: () => writes.push('cache'),
    },
    '../offline/queue.js': {addToOfflineQueue: () => writes.push('queue')},
  };
  const api = new vm.SourceTextModule(fs.readFileSync('static/js/shared/api.js', 'utf8'), {context});
  await api.link(name => {
    const mock = mocks[name];
    return new vm.SyntheticModule(Object.keys(mock), function () {
      for (const [key, value] of Object.entries(mock)) this.setExport(key, value);
    }, {context});
  });
  await api.evaluate();
  const pending = api.namespace.apiFetch('/api/stock');
  state.token = 'second';
  release({ok: true, json: async () => ['private']});
  await assert.rejects(pending, /conta mudou/);
  const post = api.namespace.apiFetch('/api/sensory-logs', {method: 'POST', body: {}});
  state.token = 'third';
  release(Promise.reject(new TypeError('Failed to fetch')));
  await assert.rejects(post, /conta mudou/);
  assert.deepEqual(writes, []);
});
