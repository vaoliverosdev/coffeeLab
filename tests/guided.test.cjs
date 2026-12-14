const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('static/js/features/guided.js', 'utf8');

test('guided timer, cancel, pause, double click and offline feedback', async () => {
    let now = 0, calls = 0, confirmed = false;
    const messages = [];
    const controls = {};
    const context = vm.createContext({
        navigator: {vibrate(){}}, Event, window: {dispatchEvent(){},addEventListener(name, fn) { this[name] = fn; }}, Date: {now: () => now},
        document: {
            addEventListener() {},
            getElementById: id => controls[id] ??= {focus(){}, showModal(){this.open=true}, classList: {toggle(name, on) {this[name] = on}, add() {this.hidden = true}, remove() {this.hidden = false}}, addEventListener(name, fn) {this[name] = fn}}
        },
        setInterval() {}, clearInterval() {},
        crypto: {randomUUID: () => 'test-id'},
        confirm: () => confirmed,
        showToast: message => messages.push(message),
        isQueuedResponse: result => result.offlineQueued,
        apiFetch: async (_, {body}) => {
            calls++;
            assert.equal(body.total_time, 65);
            assert.equal(body.operation_id, 'test-id');
            return {offlineQueued: true};
        }
    });
    const guided = new vm.SourceTextModule(code, {context});
    const mocks = {
        '../shared/state.js': {state: {recipes: [{id: 1, coffee_id: 1, coffee_weight: 15, water_weight: 250,
          steps: ['Pré-infusão com 50 g de água', 'Aguarde 30 segundos', 'Verta mais 80 ml', 'Complete até 250 g']}]}},
        '../shared/ui.js': {showToast: context.showToast, isQueuedResponse: context.isQueuedResponse},
        '../shared/api.js': {apiFetch: context.apiFetch},
        './stock.js': {fetchAndRenderStock: () => assert.fail('offline queue is pending')},
    };
    await guided.link(name => new vm.SyntheticModule(Object.keys(mocks[name]), function () {
        for (const [key, value] of Object.entries(mocks[name])) this.setExport(key, value);
    }, {context}));
    await guided.evaluate();
    const helpers = new vm.SourceTextModule(code.slice(code.indexOf('function stepWater'),code.indexOf('let waterStep')) + '\nexport {stepWater, scaledStep};', {context});
    await helpers.link(()=>{});
    await helpers.evaluate();
    const {stepWater, scaledStep} = helpers.namespace;
    assert.equal(stepWater('Despeje 2 vezes 50 g',0,250),100);
    assert.equal(stepWater('3 ataques de 50 ml',20,250),170);
    assert.equal(stepWater('50 g x 2',0,250),100);
    assert.equal(stepWater('Enxágue o filtro com 100 ml',0,250),0);
    assert.equal(scaledStep('Despeje 2 vezes 50 g em 20 s',{baseWater:250,water_weight:125}),'Despeje 2 vezes 25 g em 20 s');
    context.window.recipeActions.startExtraction(1);
    const click = id => controls['btn-guided-' + id].click();
    const decide=async value=>{
        const dialog=controls['guided-review'];
        assert.equal(dialog.open,true);
        now+=8000;
        dialog.returnValue=value;
        dialog.open=false;
        dialog.close();
        await new Promise(resolve=>setImmediate(resolve));
    };
    assert.equal(controls['btn-guided-playpause'].classList['btn-primary'], true);
    assert.equal(controls['btn-guided-next'].disabled, true);
    click('playpause');
    assert.equal(controls['btn-guided-next'].classList['btn-primary'], true);
    assert.equal(controls['btn-guided-next'].disabled, false);
    assert.equal(controls['btn-guided-playpause'].classList['btn-primary'], false);
    assert.equal(+controls['guided-water'].value, 50);
    click('next');
    assert.equal(+controls['guided-water'].value, 50);
    controls['guided-water'].value = '55';
    click('next');
    assert.equal(+controls['guided-water'].value, 135);
    click('next');
    assert.equal(+controls['guided-water'].value, 250);
    now = 60100;
    click('next');
    await decide('cancel');
    assert.equal(controls['btn-guided-playpause'].innerText, 'Pausar');
    assert.equal(controls['guided-timer'].innerText, '01:00');
    click('playpause');
    assert.equal(controls['btn-guided-playpause'].innerText, 'Retomar');
    assert.equal(controls['btn-guided-playpause'].classList['btn-primary'], true);
    now += 10000;
    click('playpause');
    now += 5000;
    confirmed = true;
    click('next'); click('next');
    assert.equal(controls['guided-timer'].innerText,'01:05');
    await decide('save');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    assert.deepEqual(messages, []);
    assert.equal(controls['guided-mode-modal'].classList.hidden, true);
    context.window.recipeActions.startExtraction(1, {water_weight: 125});
    click('playpause');
    assert.equal(+controls['guided-water'].value, 25);
    click('playpause');
    click('playpause');
    assert.equal(+controls['guided-water'].value, 25);
    context.window['coffee:logout']();
    assert.equal(controls['guided-mode-modal'].classList.hidden, true);
});
