'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { REG, isAnalogRegister, clampAnalog, lowerAction } = require('../src/compiler/ActionLowerer');
const TitanRegisters = require('../src/registers/TitanRegisters');
const TitanJSXCompiler = require('../src/dolp/core-js/jsx/TitanJSXCompiler');
const DolphinWebEngine = require('../src/web/DolphinWebEngine');

test('ActionLowerer maps all legacy string actions to existing official registers', () => {
    assert.deepEqual(lowerAction('nav:back'),       { lowered: true, reg: REG.REG_NAV_CTRL,    slot: 0, val: 2, analog: false, action: `bus:${0x0500}:0:2` });
    assert.deepEqual(lowerAction('modal:open'),     { lowered: true, reg: REG.REG_MODAL_CTRL,  slot: 0, val: 1, analog: false, action: `bus:${0x0520}:0:1` });
    assert.deepEqual(lowerAction('modal:close'),    { lowered: true, reg: REG.REG_MODAL_CTRL,  slot: 0, val: 0, analog: false, action: `bus:${0x0520}:0:0` });
    assert.deepEqual(lowerAction('modal:toggle'),   { lowered: true, reg: REG.REG_MODAL_CTRL,  slot: 0, val: 2, analog: false, action: `bus:${0x0520}:0:2` });
    assert.deepEqual(lowerAction('rail:open:right'),{ lowered: true, reg: REG.REG_DRAWER_BASE, slot: 0, val: 1, analog: false, action: `bus:${0x0560}:0:1` });
    assert.deepEqual(lowerAction('sheet:toggle'),   { lowered: true, reg: REG.REG_DRAWER_BASE, slot: 2, val: 2, analog: false, action: `bus:${0x0560}:2:2` });
    assert.deepEqual(lowerAction('toprail:open'),   { lowered: true, reg: REG.REG_TOP_RAIL,    slot: 0, val: 1, analog: false, action: `bus:${0x0562}:0:1` });
    assert.deepEqual(lowerAction('drawer:open'),    { lowered: true, reg: REG.REG_LEFT_DRAWER, slot: 0, val: 1, analog: false, action: `bus:${0x0563}:0:1` });
    assert.deepEqual(lowerAction('aside:close'),    { lowered: true, reg: REG.REG_LEFT_DRAWER, slot: 0, val: 0, analog: false, action: `bus:${0x0563}:0:0` });
    assert.deepEqual(lowerAction('drawer:open:right'), { lowered: true, reg: REG.REG_DRAWER_BASE, slot: 0, val: 1, analog: false, action: `bus:${0x0560}:0:1` });
    assert.deepEqual(lowerAction('theme:dark'),     { lowered: true, reg: REG.SYS_THEME_MODE,  slot: 0, val: 2, analog: false, action: `bus:${0x000C}:0:2` });
    assert.deepEqual(lowerAction('theme::light'),   { lowered: true, reg: REG.SYS_THEME_MODE,  slot: 0, val: 1, analog: false, action: `bus:${0x000C}:0:1` });
    assert.deepEqual(lowerAction('theme:toggle'),   { lowered: true, reg: REG.SYS_THEME_MODE,  slot: 0, val: 3, analog: false, action: `bus:${0x000C}:0:3` });
    assert.deepEqual(lowerAction('bulk:delete'),    { lowered: true, reg: REG.TARGET_BATCH,    slot: 0, val: 1, analog: false, action: `bus:${0x00EF}:0:1` });
    assert.deepEqual(lowerAction('bulk-cancel'),    { lowered: true, reg: REG.TARGET_BATCH,    slot: 0, val: 2, analog: false, action: `bus:${0x00EF}:0:2` });
    assert.deepEqual(lowerAction('qr:scan'),        { lowered: true, reg: REG.BARCODE_SCANNER, slot: 2, val: 1, analog: false, action: `bus:${0x0179}:2:1` });
    assert.deepEqual(lowerAction('qr:pair'),        { lowered: true, reg: REG.BARCODE_SCANNER, slot: 2, val: 2, analog: false, action: `bus:${0x0179}:2:2` });
    assert.deepEqual(lowerAction('device:find'),    { lowered: true, reg: REG.REG_DEV_DEVICES, slot: 0, val: 1, analog: false, action: `bus:${0x00A2}:0:1` });
    assert.deepEqual(lowerAction('device:info'),    { lowered: true, reg: REG.REG_DEVICE_INFO, slot: 0, val: 1, analog: false, action: `bus:${0x00A0}:0:1` });
    assert.deepEqual(lowerAction('auth:logout'),    { lowered: true, reg: REG.SYS_AUTH_ROLE,   slot: 0, val: 0, analog: false, action: `bus:${0x0005}:0:0` });
    assert.deepEqual(lowerAction('counter::inc'),   { lowered: true, reg: REG.ACT_COUNTER_INC, slot: 0, val: 1, analog: false, action: `bus:${0x0201}:0:1` });
    assert.deepEqual(lowerAction('power:toggle'),   { lowered: true, reg: REG.SYS_POWER,       slot: 0, val: 2, analog: false, action: `bus:${0x0001}:0:2` });
});

test('Titan-Bus Analog Bank (0x4000-0x44FF) clamping and dynamic allocator protection', () => {
    assert.equal(isAnalogRegister(0x4000), true);
    assert.equal(isAnalogRegister(0x44FF), true);
    assert.equal(isAnalogRegister(0x8000), false);
    assert.equal(clampAnalog(300), 255);
    assert.equal(clampAnalog(-50), 0);
    assert.equal(clampAnalog(128), 128);

    assert.deepEqual(lowerAction('bus:analog:0x4000:300'), {
        lowered: true, reg: 0x4000, slot: 0, val: 255, analog: true, action: `bus:analog:${0x4000}:255`
    });
    assert.deepEqual(lowerAction('bus:analog:16384:-10'), {
        lowered: true, reg: 16384, slot: 0, val: 0, analog: true, action: 'bus:analog:16384:0'
    });

    // Dynamic user forms MUST allocate in 0x8000-0xFFFF, NEVER colliding with 0x4000-0x44FF Analog Bank
    TitanRegisters.resetDynamicRegistry();
    const userForm = TitanRegisters.reg('customDemoForm { title, count }');
    assert.ok(userForm._baseReg >= 0x8000, `Expected dynamic form >= 0x8000, got 0x${userForm._baseReg.toString(16)}`);
});

test('ActionLowerer catches misspelled verbs at compile time', () => {
    assert.throws(() => lowerAction('rail:opne:right'), /Unknown rail action/);
    assert.throws(() => lowerAction('modal:clsoe'),     /Unknown modal action/);
    assert.throws(() => lowerAction('sheet:toggl'),     /Unknown sheet action/);
    assert.throws(() => lowerAction('bulk:delet'),      /Unknown bulk action/);
    assert.throws(() => lowerAction('qr:scna'),         /Unknown qr action/);
});

test('ActionLowerer leaves dynamic URL/path/custom payload actions untouched', () => {
    assert.equal(lowerAction('fetch:https://api.example.com/items:1').lowered, false);
    assert.equal(lowerAction('vdisk:pick:avatar:private').lowered, false);
    assert.equal(lowerAction('qr:generate:custom-token').lowered, false);
    assert.equal(lowerAction('theme:ocean').lowered, false);
    assert.equal(lowerAction('db:save:users').lowered, false);
});

test('TitanJSXCompiler lowers legacy string actions into pure register targets', () => {
    const compiler = new TitanJSXCompiler();
    const tree = {
        tag: 'div',
        props: {},
        children: [
            { tag: 'button', props: { action: 'rail:open:right' }, text: 'Open Rail', children: [] },
            { tag: 'button', props: { act: 'sheet:toggle' }, text: 'Toggle Sheet', children: [] },
            { tag: 'button', props: { action: 'nav:back' }, text: 'Back', children: [] },
            { tag: 'button', props: { act: 'bulk:delete' }, text: 'Delete', children: [] },
            { tag: 'button', props: { act: 'qr:scan' }, text: 'Scan', children: [] }
        ]
    };
    compiler.traverse(tree);

    assert.equal(tree.children[0].props.targetReg, 0x0560);
    assert.equal(tree.children[0].props.targetSlot, 0);
    assert.equal(tree.children[0].props.targetVal, 1);
    assert.equal(tree.children[0].action, `bus:${0x0560}:0:1`);

    assert.equal(tree.children[1].props.targetReg, 0x0560);
    assert.equal(tree.children[1].props.targetSlot, 2);
    assert.equal(tree.children[1].props.targetVal, 2);

    assert.equal(tree.children[2].props.targetReg, 0x0500);
    assert.equal(tree.children[2].props.targetVal, 2);

    assert.equal(tree.children[3].props.targetReg, 0x00EF);
    assert.equal(tree.children[3].props.targetVal, 1);

    assert.equal(tree.children[4].props.targetReg, 0x0179);
    assert.equal(tree.children[4].props.targetSlot, 2);
    assert.equal(tree.children[4].props.targetVal, 1);
});

test('DolphinWebEngine SSR emits pure bus:<reg>:<slot>:<val> instead of raw string actions', () => {
    const engine = new DolphinWebEngine();
    const vdom = {
        type: 'div',
        props: {
            children: [
                { type: 'button', props: { action: 'rail:open:right', children: 'Rail' } },
                { type: 'button', props: { action: 'theme:dark', children: 'Dark' } },
                { type: 'button', props: { action: 'device:find', children: 'Find' } },
                { type: 'button', props: { act: 'bulk:delete', children: 'Del' } }
            ]
        }
    };
    const html = engine.renderToWebHTML(vdom);
    assert.ok(html.includes(`data-action="bus:${0x0560}:0:1"`), 'rail:open:right should lower to 0x0560:0:1');
    assert.ok(html.includes(`data-action="bus:${0x000C}:0:2"`), 'theme:dark should lower to 0x000C:0:2');
    assert.ok(html.includes(`data-action="bus:${0x00A2}:0:1"`), 'device:find should lower to 0x00A2:0:1');
    assert.ok(html.includes(`data-action="bus:${0x00EF}:0:1"`), 'bulk:delete should lower to 0x00EF:0:1');
    assert.ok(!html.includes('data-action="rail:'), 'no raw rail: string action in Web HTML');
    assert.ok(!html.includes('data-action="theme:'), 'no raw theme: string action in Web HTML');
    assert.ok(!html.includes('data-action="device:'), 'no raw device: string action in Web HTML');
    assert.ok(!html.includes('data-action="bulk:'), 'no raw bulk: string action in Web HTML');
});

test('CI Guardrail: danphe-web stays free of legacy string parsers, magic numbers, and duplicate compilers', () => {
    const fs = require('fs');
    const path = require('path');
    const webEngineSrc = fs.readFileSync(path.join(__dirname, '../src/web/DolphinWebEngine.js'), 'utf8');
    const forbiddenWeb = [
        "lowerAct.startsWith('device:find')",
        "lowerAct.startsWith('device:info')",
        "lowerAct.startsWith('bulk:')",
        "lowerAct === 'drawer:toggle'",
        "lowerAct === 'theme:toggle'",
        "lowerAct === 'power:toggle'",
        "lowerAct === 'counter::inc'"
    ];
    for (const pat of forbiddenWeb) {
        assert.ok(!webEngineSrc.includes(pat), `CI Guardrail violated: forbidden legacy string parser "${pat}" re-introduced in DolphinWebEngine.js`);
    }

    const lowererSrc = fs.readFileSync(path.join(__dirname, '../src/compiler/ActionLowerer.js'), 'utf8');
    assert.ok(lowererSrc.includes("require('../registers/TitanRegisters')"), 'ActionLowerer must import symbols from TitanRegisters.js');
    for (const hex of ['0x0560', '0x0520', '0x000C', '0x00EF', '0x0179', '0x00A0', '0x00A2']) {
        assert.ok(!lowererSrc.includes(hex), `CI Guardrail violated: magic hex "${hex}" found in ActionLowerer.js`);
    }

    const logicShim = fs.readFileSync(path.join(__dirname, '../src/compiler/TitanLogicCompiler.js'), 'utf8');
    assert.ok(logicShim.split('\n').length <= 20, 'src/compiler/TitanLogicCompiler.js must stay a thin SSOT re-export');
});

test('TitanPatro verified 2000-2099 BS dates match dolphin-cpp patro.hpp 1:1', () => {
    const Patro = require('../src/core/TitanPatro');
    assert.equal(Patro.fromAD(1943, 4, 14).isoBs, '2000-01-01');
    assert.equal(Patro.fromAD(2023, 4, 14).isoBs, '2080-01-01');
    assert.equal(Patro.fromAD(2024, 4, 13).isoBs, '2081-01-01');
    assert.equal(Patro.fromAD(2025, 4, 14).isoBs, '2082-01-01');
    assert.equal(Patro.fromAD(2026, 4, 14).isoBs, '2083-01-01');
    assert.equal(Patro.fromAD(2026, 12, 24).isoBs, '2083-09-09');
    assert.equal(Patro.fromAD(2027, 4, 14).isoBs, '2084-01-01');
});
