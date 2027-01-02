'use strict';

// Web-runtime parity lock (register-plan/12): the browser engine renders
// JSX props directly (not .dolp bytes), so `act` (official) and legacy
// `action` (accepted alias) must produce identical HTML here too — the same
// contract the canonical compiler locks for Android/LVGL in
// test_action_act_parity.js.

const test = require('node:test');
const assert = require('node:assert/strict');

const DolphinWebEngine = require('../src/web/DolphinWebEngine');

function renderButton(propName, value, extra) {
    const engine = new DolphinWebEngine();
    const props = { children: 'Go' };
    props[propName] = value;
    if (extra) Object.assign(props, extra);
    return engine.renderToWebHTML({
        type: 'div',
        props: { children: [{ type: 'button', props }] }
    });
}

const CASES = ['nav:back', 'db:save', 'rail:open:right', 'theme:dark', 'bulk:delete', 'custom:thing'];

test('DolphinWebEngine renders act= and action= identically', () => {
    for (const value of CASES) {
        const viaAction = renderButton('action', value);
        const viaAct = renderButton('act', value);
        assert.equal(viaAct, viaAction, `web HTML differs for "${value}"`);
    }
});

test('DolphinWebEngine keeps click wiring for act= values that survive verbatim', () => {
    const html = renderButton('act', 'db:save');
    assert.ok(html.includes('tb-on:click="action:db:save"'), 'act=db:save must emit the click handler');
    const withTx = renderButton('act', 'db:save', { tx: '10', val: '0' });
    const withTxLegacy = renderButton('action', 'db:save', { tx: '10', val: '0' });
    assert.equal(withTx, withTxLegacy, 'tx + act must match tx + action');
});

test('DolphinWebEngine slider honours act=', () => {
    const engine = new DolphinWebEngine();
    const renderSlider = (propName) => {
        const props = {};
        props[propName] = 'level:set';
        return engine.renderToWebHTML({
            type: 'div',
            props: { children: [{ type: 'slider', props }] }
        });
    };
    assert.equal(renderSlider('act'), renderSlider('action'));
    assert.ok(renderSlider('act').includes('tb-on:input="action:level:set"'), 'slider act= must emit the input handler');
});
