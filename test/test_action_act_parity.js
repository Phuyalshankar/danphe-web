'use strict';

// Parity lock (register-plan/12): `act` is the official JSX attribute and
// legacy `action` is an accepted alias. A mistaken `action="..."` must never
// change or lose the wire action — both spellings must compile to the exact
// same .dolp bytes. The wire field itself (meta.action) is unchanged.

const test = require('node:test');
const assert = require('node:assert/strict');

const TitanBundler = require('../src/dolp/bundle/TitanBundler');

function bundleWith(propName, value) {
    const props = { tx: '10', val: '0' };
    props[propName] = value;
    return TitanBundler.bundleVNodes([{
        name: 'App',
        node: {
            tag: 'div', props: {}, children: [
                { tag: 'button', props, children: [{ tag: 'span', props: {}, children: [], text: 'B' }] }
            ]
        }
    }]);
}

const CASES = [
    'db:save',
    'switchScreen:Home',
    'custom:thing',
    'nav:back',
    'rail:open:right',
    'modal:open',
    'bulk:delete',
    'qr:scan',
    'theme:dark',
    'TOGGLE'
];

test('act= and action= compile to byte-identical .dolp', () => {
    for (const value of CASES) {
        const viaAction = bundleWith('action', value);
        const viaAct = bundleWith('act', value);
        assert.ok(
            viaAction.bundleBuffer.equals(viaAct.bundleBuffer),
            `dolp bytes differ for "${value}": action="${viaAction.nodes.map(n => n.action).join('|')}" act="${viaAct.nodes.map(n => n.action).join('|')}"`
        );
    }
});

test('unlowered values survive verbatim through both spellings', () => {
    for (const propName of ['action', 'act']) {
        for (const value of ['db:save', 'switchScreen:Home', 'custom:thing']) {
            const result = bundleWith(propName, value);
            const actions = result.nodes.map(n => n.action);
            assert.ok(actions.includes(value), `${propName}="${value}" must reach the wire verbatim, got: ${actions.join('|')}`);
        }
    }
});
