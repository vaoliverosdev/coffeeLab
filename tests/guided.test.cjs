const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('static/js/app.js', 'utf8');

test('guided timer, cancel, pause, double click and offline feedback', async () => {
    let now = 0, calls = 0, confirmed = false;
    const messages = [];
    const controls = {};
    const context = vm.createContext({
        Date: {now: () => now},
        document: {
            addEventListener() {},
            getElementById: id => controls[id] ??= {classList: {add() {}}, addEventListener() {}}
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
    const run = source => vm.runInContext(source, context);
    const part = (start, end) => code.slice(code.indexOf(start), code.indexOf(end, code.indexOf(start)));
    run(part('let timerInterval = null;', 'window.recipeActions = window.recipeActions') +
        part('function renderGuidedTime()', "document.getElementById('btn-close-guided')"));
    run('activeRecipeForExtraction = {id: 1, coffee_id: 1, coffee_weight: 15}; toggleGuidedTimer()');
    now = 60100;
    await run('finalizeExtractionProcess()');
    assert.equal(run('isTimerRunning'), true);
    assert.equal(controls['guided-timer'].innerText, '01:00');
    run('toggleGuidedTimer()');
    now += 10000;
    run('toggleGuidedTimer()');
    now += 5000;
    confirmed = true;
    await run('Promise.all([finalizeExtractionProcess(), finalizeExtractionProcess()])');
    assert.equal(calls, 1);
    assert.deepEqual(messages, []);
    assert.equal(run('activeRecipeForExtraction'), null);
});
