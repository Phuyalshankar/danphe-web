'use strict';

const assert = require('node:assert');
const { TitanLogicCompiler, TitanCompiler, DolphinBinaryProtocol, pipeline } = require('../src/index');
const DolpReader = require('../src/dolp/core-js/dolp/DolpReader');

console.log('🧪 Testing Phase 1: TitanLogicCompiler (1..29), DrawVM & Generic Opcodes 0x58..0x5E...');

const sym = (id) => {
    const map = {
        'meter.kw': { reg: 0x8100, slot: 1 },
        'meter.pf': { reg: 0x8100, slot: 2 },
        'meter.lbl': { reg: 0x8100, slot: 3 },
        'meter.series': { reg: 0x8100, slot: 4 },
        'alarm.trip': { reg: 0x8101, slot: 0 },
        'alarm.audio': { reg: 0x8101, slot: 1 }
    };
    return map[id] || null;
};

// 1. Extended opcodes 20..29 compilation
const src = `
const pf = clamp(meter.pf, 800, 1000);
const scaled = scale(meter.kw, 0, 50000, 0, 180);
const angle = sin(30);
fmtNum(meter.lbl, 12.34, 2, "kW");
if (meter.kw > 45000) {
    storeStr(alarm.audio, "High load alert");
    emitAudio(alarm.audio, 1);
} else {
    emitTx(alarm.trip, 0);
}
const len = arrLen(meter.series);
const s0 = arrGet(meter.series, 0);
meter.kw = pf >= 950 ? scaled : 0;
`;

const compiled = TitanLogicCompiler.compileBody(src, sym);
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.CLAMP), 'OP_CLAMP emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.SCALE), 'OP_SCALE emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.TRIG_SIN), 'OP_TRIG_SIN emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.PUSH_FIXED), 'OP_PUSH_FIXED emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.FMT_NUM), 'OP_FMT_NUM emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.STORE_STR), 'OP_STORE_STR emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.EMIT_TX), 'OP_EMIT_TX emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.ARR_LEN), 'OP_ARR_LEN emitted');
assert.ok(compiled.ops.includes(TitanLogicCompiler.OP.ARR_GET), 'OP_ARR_GET emitted');
assert.ok(compiled.logicAction.includes('|strs:'), 'String table appended');
assert.ok(compiled.strings.includes('kW') && compiled.strings.includes('High load alert'), 'String literals preserved');

// 2. DrawVM bytecode compilation
const draw = TitanLogicCompiler.compileDrawBody(`
color(0xFF10B981);
stroke(4, 1);
bindReg(meter.kw, 1, 0, 50000, 0, 180);
arc(20, 20, 180, 180, 180, 180, 0);
text(100, 120, 18, 1, "OUTPUT");
`, sym, '200x200');
assert.ok(draw.ops.includes(TitanLogicCompiler.DRAW_OP.COLOR), 'DRAW_COLOR emitted');
assert.ok(draw.ops.includes(TitanLogicCompiler.DRAW_OP.BIND_REG), 'DRAW_BIND_REG emitted');
assert.ok(draw.ops.includes(TitanLogicCompiler.DRAW_OP.ARC), 'DRAW_ARC emitted');
assert.ok(draw.spec.startsWith('draw:200x200|'), 'Draw spec header accurate');

// 3. Generic opcodes 0x58..0x5E use the canonical 24-byte DOLP format.
const vnode = {
    tag: 'vstack',
    props: { gap: 4 },
    children: [
        { tag: 'gauge', props: { rx: 0x8100, variant: 'semi', min: 0, max: 100, target: 85, unit: '%' } },
        { tag: 'chart', props: { rx: 0x8102, type: 'line', unit: 'kW', channels: [{ key: 'p', label: 'Load', color: '#10b981' }] } },
        { tag: 'data-table', props: { rx: 0x8103, searchable: true, columns: [{ key: 'id', label: 'ID' }, { key: 'val', label: 'Val' }] } },
        { tag: 'flow-graph', props: { rx: 0x8104, nodes: [{ id: 'src', label: 'Source' }, { id: 'dst', label: 'Load' }], edges: [{ from: 'src', to: 'dst' }] } },
        { tag: 'metric-matrix', props: { rx: 0x8105, cols: 4, min: 0, max: 100, unit: 'A' } },
        { tag: 'schema-form', props: { action: '/api/config', fields: [{ name: 'host', type: 'text', label: 'Host' }] } },
        { tag: 'draw-vm', props: { viewBox: '200x120', ops: 'color(0xFF38BDF8);rect(10,10,190,110,8);' } }
    ]
};

const androidOut = pipeline.toAndroid(vnode, 'PanelTest');
const decoded = DolpReader.parseDolpFull(androidOut.bundleBuffer);
const opcodes = decoded.headers.map((c) => c.opcode);
for (const expected of [0x58, 0x59, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E]) {
    assert.ok(opcodes.includes(expected), `Missing compiled opcode 0x${expected.toString(16)}`);
}
const rawStrings = androidOut.stringPool;
assert.ok(rawStrings.some((s) => s.includes('v=semi') && s.includes('tgt=85')), 'Gauge meta payload packed');
assert.ok(rawStrings.some((s) => s.includes('draw:200x120|')), 'DrawVM meta payload packed');
assert.ok(decoded.meta.some((m) => m.text.includes('v=semi') && m.text.includes('tgt=85')), 'Gauge meta stored in capsule');
assert.ok(decoded.meta.some((m) => m.text.startsWith('draw:200x120|')), 'DrawVM meta stored in capsule');

// 4. Signed & hardware-locked .dolp trailer verification
const secret = 'danphe-hmac-test-secret-key';
const signed = DolphinBinaryProtocol.signBundle(androidOut.bundleBuffer, secret, {
    tier: 1,
    expiryEpochSec: 4102444800,
    hardwareId: 'STEREO-UNIT-991'
});
const okRes = DolphinBinaryProtocol.verifySignedBundle(signed, secret, { deviceId: 'STEREO-UNIT-991', nowEpochSec: 1797170000 });
assert.strictEqual(okRes.valid, true, 'Signed bundle validates on matching device');
assert.strictEqual(okRes.tier, 1);
const badHw = DolphinBinaryProtocol.verifySignedBundle(signed, secret, { deviceId: 'WRONG-UNIT', nowEpochSec: 1797170000 });
assert.strictEqual(badHw.valid, false);
assert.strictEqual(badHw.reason, 'HARDWARE_MISMATCH');
const tampered = Buffer.from(signed);
tampered[50] ^= 0xFF;
const badSig = DolphinBinaryProtocol.verifySignedBundle(tampered, secret, { deviceId: 'STEREO-UNIT-991' });
assert.strictEqual(badSig.valid, false);
assert.strictEqual(badSig.reason, 'SIGNATURE_INVALID');
const roundtripSigned = DolpReader.parseDolpFull(signed);
assert.strictEqual(roundtripSigned.components.length, decoded.components.length, 'Signed bundle parses cleanly');

// 5. Phase 4 Web SSR Parity for 0x58..0x5E
const webHtml = pipeline.toWeb(vnode, { title: 'Panel Web Parity' });
assert.ok(webHtml.includes('data-panel-op="0x58"') && webHtml.includes('<svg viewBox="0 0 180 128"'), 'Web Gauge rendered');
assert.ok(webHtml.includes('data-panel-op="0x59"') && webHtml.includes('class="pc-line"'), 'Web Chart rendered');
assert.ok(webHtml.includes('data-panel-op="0x5A"') && webHtml.includes('class="panel-table"'), 'Web DataTable rendered');
assert.ok(webHtml.includes('data-panel-op="0x5B"') && webHtml.includes('class="pf-edge"'), 'Web FlowGraph rendered');
assert.ok(webHtml.includes('data-panel-op="0x5C"') && webHtml.includes('panel-matrix'), 'Web MetricMatrix rendered');
assert.ok(webHtml.includes('data-panel-op="0x5D"') && webHtml.includes('<form class="panel-widget panel-schema-form'), 'Web SchemaForm rendered');
assert.ok(webHtml.includes('data-panel-op="0x5E"') && webHtml.includes('viewBox="0 0 200 120"'), 'Web DrawVM SVG rendered');
assert.ok(webHtml.includes('window.__danphePanelWidgetsReady'), 'Panel Web runtime hydration script injected');

console.log('✅ Phase 1, Phase 3 & Phase 4 Test PASSED: Opcodes 1..29, DrawVM, 0x58..0x5E, Signed .dolp & Web Parity verified!');
