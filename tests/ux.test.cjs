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
