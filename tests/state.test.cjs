const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('late responses cannot replace a newer search or the next account', async () => {
  const data = new Map();
  const context = vm.createContext({localStorage:{
    getItem: key => data.get(key), setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k),
  }});
  const module = new vm.SourceTextModule(fs.readFileSync('static/js/shared/state.js','utf8'), {context});
  await module.link(()=>{});
  await module.evaluate();
  const {setSession, collectionLoader, state} = module.namespace;
  const load = collectionLoader('recipes');
  setSession('first', {id:1});
  let complete;
  const delayed = () => new Promise(resolve => { complete = resolve; });
  const stale = load(delayed, assert.fail, assert.fail);
  await load(async () => ['new'], () => {}, assert.fail);
  complete(['old']);
  await stale;
  assert.deepEqual(state.recipes, ['new']);
  const previous = load(delayed, assert.fail, assert.fail);
  state.filterFav = true;
  setSession('second', {id:2});
  complete(['private']);
  await previous;
  assert.equal(state.recipes.length, 0);
  assert.equal(state.filterFav, false);
  setSession(null, null);
  assert.equal(data.size, 0);
});
