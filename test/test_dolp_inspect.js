'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { serializeDolp } = require('../src/dolp/core-js/dolp/DolpWriter');
const { DolphinBinaryProtocol } = require('../src/protocol/DolphinBinaryProtocol');
const { cmdInspect } = require('../src/cli/commands/inspect');

function captureInspectOutput(bundle) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe-dolp-inspect-'));
    const bundlePath = path.join(dir, 'app.dolp');
    const output = [];
    const originalLog = console.log;

    try {
        fs.writeFileSync(bundlePath, bundle);
        console.log = (...args) => output.push(args.join(' '));
        cmdInspect(bundlePath);
        return output.join('\n');
    } finally {
        console.log = originalLog;
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

test('inspect reads canonical 0x0301 DOLP capsules', () => {
    const header24 = Buffer.alloc(24);
    header24[1] = 0x20;
    header24.writeUInt16BE(0x9001, 22);
    const bundle = serializeDolp({
        components: [{
            header24,
            text: 'Hello DOLP',
            action: 'screen:open',
            pageNum: -1,
            targetVal: -1,
            styleState: {}
        }],
        protocolVer: 0x0301
    }).dolpBuffer;

    const output = captureInspectOutput(bundle);
    assert.match(output, /Version:\s+3\.1/);
    assert.match(output, /Components:\s+1/);
    assert.match(output, /<button> opcode=0x20 reg=0x9001/);
    assert.match(output, /Text: Hello DOLP/);
    assert.match(output, /Action: screen:open/);
});

test('inspect keeps reading legacy 0x0200 DOLP bundles during migration', () => {
    const component = Buffer.alloc(24);
    component[1] = 0x20;
    const bundle = new DolphinBinaryProtocol().serialize({
        screens: [{ name: 'Main', components: [component] }],
        components: [component],
        entry: 'Main'
    });

    const output = captureInspectOutput(bundle);
    assert.match(output, /Version:\s+2\.0/);
    assert.match(output, /Screens:\s+1/);
    assert.match(output, /Components:\s+1/);
});
