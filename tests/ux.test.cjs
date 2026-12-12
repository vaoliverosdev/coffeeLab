const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('a pending form blocks duplicate submissions and releases the button on error', async () => {
  const document = { getElementById() {}, addEventListener() {}, querySelectorAll: () => [] };
  const ui = new vm.SourceTextModule(fs.readFileSync('static/js/shared/ui.js', 'utf8'), {
    context: vm.createContext({ document }),
  });
  await ui.link(() => {});
  await ui.evaluate();
  const form = {
    getAttribute(name) { return this[name]; },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
    classList: { contains: () => false },
  };
  const button = { textContent: 'Salvar café', disabled: false };
  const event = { currentTarget: form, submitter: button, preventDefault() {} };
  let calls = 0;
  let fail;
  const submit = ui.namespace.withSubmission(() => {
    calls++;
    return new Promise((_, reject) => { fail = reject; });
  });
  const first = submit(event);
  await submit(event);
  assert.equal(calls, 1);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, 'Salvando…');
  fail(new Error('offline'));
  await assert.rejects(first, /offline/);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, 'Salvar café');
  assert.equal(form['aria-busy'], undefined);
});

test('mobile shortcuts lead to existing views in the full navigation', () => {
  const html = fs.readFileSync('static/index.html', 'utf8');
  const nav = html.match(/<nav class="quick-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const tabs = [...nav.matchAll(/href="#\/([^"]+)" data-view="([^"]+)"/g)];
  assert.equal(tabs.length, 5);
  assert.equal(new Set(tabs.map(tab => tab[1])).size, tabs.length);
  for (const [, route, view] of tabs) {
    assert.equal(route, view);
    assert.ok(html.includes('id="view-' + view + '"'));
    assert.ok(html.includes('class="nav-link" data-view="' + view + '"'));
  }
});

test('installed icons match the manifest and are available offline', () => {
  const manifest = JSON.parse(fs.readFileSync('static/manifest.json', 'utf8'));
  const shell = fs.readFileSync('sw.js', 'utf8');
  for (const { src, sizes } of manifest.icons) {
    assert.ok(shell.includes(JSON.stringify(src)));
    const png = fs.readFileSync(src.slice(1).split('?')[0]);
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes);
  }
});

test('all navigation and inline icons have a single monochrome symbol', () => {
  const html = fs.readFileSync('static/index.html', 'utf8');
  const symbols = [...html.matchAll(/<symbol id="lab-([^"]+)"[^>]*>(.*?)<\/symbol>/g)];
  const names = new Set(symbols.map(match => match[1]));
  assert.equal(names.size, symbols.length);
  for (const [, , shape] of symbols) assert.doesNotMatch(shape, /fill=|stroke=|style=/);
  for (const [, view] of html.matchAll(/data-view="([^"]+)"/g)) assert.ok(names.has(view), view);
  const scripts = fs.readdirSync('static/js', {recursive: true}).filter(file => file.endsWith('.js'));
  for (const source of [html, ...scripts.map(file => fs.readFileSync('static/js/' + file, 'utf8'))]) {
    for (const [, name] of source.matchAll(/<use href="#lab-([^"]+)"/g)) assert.ok(names.has(name), name);
  }
});
