const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('the complete module graph links and is available in the offline shell', async () => {
  const modules = new Map();
  const shell = fs.readFileSync('sw.js', 'utf8');
  const html = fs.readFileSync('static/index.html', 'utf8');
  const styles = [...html.matchAll(/href="(\/static\/css\/[^"]+)"/g)].map(match => match[1]);
  assert.equal(styles.length, fs.readdirSync('static/css').filter(f => f.endsWith('.css')).length);
  for (const url of styles) {
    assert.ok(fs.existsSync(url.slice(1).split('?')[0]));
    assert.ok(shell.includes(JSON.stringify(url)), url);
  }
  const entry = html.match(/<script type="module" src="([^"]+)"/)[1];
  function load(file) {
    if (!modules.has(file)) {
      const url = '/' + file;
      assert.ok(shell.includes('"' + (file === 'static/js/app.js' ? entry : url) + '"'), url);
      modules.set(file, new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), {identifier: file}));
    }
    return modules.get(file);
  }
  const app = load(entry.slice(1).split('?')[0]);
  const resolve = (name, parent) => load(path.posix.join(path.posix.dirname(parent.identifier), name));
  await app.link(resolve);
  for (const feature of ['stats','share','community','discover','beverages']) {
    assert.ok(!modules.has('static/js/features/' + feature + '.js'), feature + ' should be lazy');
  }
  // Map iteration also visits newly linked chunks, including their own dynamic imports.
  for (const parent of modules.values()) {
    const source = fs.readFileSync(parent.identifier, 'utf8');
    for (const [,name] of source.matchAll(/\bimport\(['"]([^'"]+\.js)['"]\)/g)) {
      const chunk = resolve(name, parent);
      if (chunk.status === 'unlinked') await chunk.link(resolve);
    }
  }
  const files = fs.readdirSync('static/js', {recursive: true}).filter(f => f.endsWith('.js'));
  assert.equal(modules.size, files.length);
  const linked = new Set();
  function visit(mod, stack) {
    if (linked.has(mod.identifier)) return;
    assert.ok(!stack.includes(mod.identifier), 'Circular imports: ' + [...stack, mod.identifier].join(' -> '));
    for (const dep of mod.moduleRequests) {
      visit(modules.get(path.posix.join(path.posix.dirname(mod.identifier), dep.specifier)), [...stack, mod.identifier]);
    }
    linked.add(mod.identifier);
  }
  for (const mod of modules.values()) visit(mod, []);
});
