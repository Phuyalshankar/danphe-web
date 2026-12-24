/**
 * ActionLowerer.js
 * Danphe-Web / Danphe-Native Pro Compiler Pass
 *
 * Lowers legacy string-based `action="..."` / `act="..."` directives at
 * COMPILE TIME into already-existing Official 16-Bit Registers imported
 * directly from TitanRegisters.js (100% Zero Magic Numbers, 1:1 with
 * D:\titan-bus\include\titan_registers.h & 00_MASTER_REGISTER_MAP.md).
 *
 * - Zero new registers invented.
 * - Zero Magic Numbers, Zero Regex, Zero JSON.
 * - Supports Titan-Bus Analog Byte Channels (0x4000 - 0x44FF, clamped 0..255).
 * - Catches misspelled verbs (e.g. `rail:opne`) at compile time.
 */

'use strict';

const { TITAN_REGISTERS: T } = require('../registers/TitanRegisters');

const REG = Object.freeze({
    SYS_POWER:       T.SYS_POWER,
    SYS_AUTH_ROLE:   T.SYS_AUTH_ROLE,
    SYS_THEME_MODE:  T.SYS_THEME_MODE,
    REG_DEVICE_INFO: T.REG_DEVICE_INFO,
    REG_DEV_DEVICES: T.REG_DEV_DEVICES,
    TARGET_BATCH:    T.TARGET_BATCH,
    BARCODE_SCANNER: T.BARCODE_SCANNER,
    ACT_COUNTER_INC: T.ACT_COUNTER_INC,
    ACT_COUNTER_DEC: T.ACT_COUNTER_DEC,
    ACT_COUNTER_RST: T.ACT_COUNTER_RESET,
    REG_NAV_CTRL:    T.REG_NAV_CTRL,
    REG_MODAL_CTRL:  T.REG_MODAL_CTRL,
    REG_DRAWER_BASE: T.REG_DRAWER_BASE,
    REG_TOP_RAIL:    T.REG_TOP_RAIL,
    REG_LEFT_DRAWER: T.REG_LEFT_DRAWER,
    REG_ANALOG_MIN:  T.REG_ANALOG_MIN,
    REG_ANALOG_MAX:  T.REG_ANALOG_MAX
});

const OPEN_CLOSE_TOGGLE = Object.freeze({
    close:  0,
    hide:   0,
    open:   1,
    show:   1,
    toggle: 2
});

const BULK_VERBS = Object.freeze({
    delete:    1,
    del:       1,
    cancel:    2,
    clear:     2,
    all:       3,
    selectall: 3,
    download:  4,
    share:     5
});

const THEME_VERBS = Object.freeze({
    system: 0,
    auto:   0,
    light:  1,
    dark:   2,
    toggle: 3
});

const QR_VERBS = Object.freeze({
    scan:     1,
    pair:     2,
    generate: 3
});

function isAnalogRegister(reg) {
    return reg >= REG.REG_ANALOG_MIN && reg <= REG.REG_ANALOG_MAX;
}

function clampAnalog(val) {
    const n = Number(val);
    if (isNaN(n) || n < 0) return 0;
    if (n > 255) return 255;
    return n | 0;
}

function makeResult(reg, slot, val) {
    const finalVal = isAnalogRegister(reg) ? clampAnalog(val) : val;
    return {
        lowered: true,
        reg,
        slot,
        val: finalVal,
        analog: isAnalogRegister(reg),
        action: isAnalogRegister(reg)
            ? `bus:analog:${reg}:${finalVal}`
            : `bus:${reg}:${slot}:${finalVal}`
    };
}

function parseOptionalInt(str, fallback) {
    if (!str) return fallback;
    const s = String(str).trim();
    const n = (s.startsWith('0x') || s.startsWith('0X')) ? parseInt(s, 16) : parseInt(s, 10);
    return isNaN(n) ? fallback : n;
}

/**
 * Lower a single string action into its canonical existing 16-bit register.
 *
 * @param {string} rawAction - Raw `act` / `action` / `target` string
 * @param {object} [ctx] - Optional compiler context `{ rxReg, txReg, activeCardReg, strict }`
 * @returns {{ lowered: boolean, reg?: number, slot?: number, val?: number, analog?: boolean, action?: string }}
 */
function lowerAction(rawAction, ctx) {
    if (typeof rawAction !== 'string') return { lowered: false };
    const trimmed = rawAction.trim();
    if (!trimmed) return { lowered: false };
    const low = trimmed.toLowerCase();
    const strict = !ctx || ctx.strict !== false;

    // 0. Titan-Bus Analog Byte Channels: bus:analog:<reg>:<0..255>
    if (low.startsWith('bus:analog:')) {
        const parts = trimmed.split(':');
        const reg = parseOptionalInt(parts[2], -1);
        const rawVal = parseOptionalInt(parts[3], 0);
        if (reg >= 0) {
            const clamped = clampAnalog(rawVal);
            return {
                lowered: true,
                reg,
                slot: 0,
                val: clamped,
                analog: true,
                action: `bus:analog:${reg}:${clamped}`
            };
        }
        if (strict) throw new Error(`[ActionLowerer] Invalid analog action "${trimmed}" (expected bus:analog:<reg>:<0..255>)`);
        return { lowered: false };
    }

    // 1. Navigation back -> REG_NAV_CTRL (slot=0, val=2 POP)
    if (low === 'nav:back' || low === 'nav::back') {
        return makeResult(REG.REG_NAV_CTRL, 0, 2);
    }

    // 2. Modal -> REG_MODAL_CTRL (slot=0, val=0|1|2)
    if (low.startsWith('modal:')) {
        const verb = low.slice(6).split(':')[0];
        if (OPEN_CLOSE_TOGGLE[verb] !== undefined) {
            return makeResult(REG.REG_MODAL_CTRL, 0, OPEN_CLOSE_TOGGLE[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown modal action "${trimmed}" (expected modal:open|close|toggle)`);
        return { lowered: false };
    }

    // 3. Panels & Drawers -> already-existing drawer.* registers
    if (low.startsWith('rail:')) {
        const verb = low.slice(5).split(':')[0];
        if (OPEN_CLOSE_TOGGLE[verb] !== undefined) {
            return makeResult(REG.REG_DRAWER_BASE, 0, OPEN_CLOSE_TOGGLE[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown rail action "${trimmed}" (expected rail:open|close|toggle)`);
        return { lowered: false };
    }
    if (low.startsWith('sheet:')) {
        const verb = low.slice(6).split(':')[0];
        if (OPEN_CLOSE_TOGGLE[verb] !== undefined) {
            return makeResult(REG.REG_DRAWER_BASE, 1, OPEN_CLOSE_TOGGLE[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown sheet action "${trimmed}" (expected sheet:open|close|toggle)`);
        return { lowered: false };
    }
    if (low.startsWith('toprail:')) {
        const verb = low.slice(8).split(':')[0];
        if (OPEN_CLOSE_TOGGLE[verb] !== undefined) {
            return makeResult(REG.REG_TOP_RAIL, 0, OPEN_CLOSE_TOGGLE[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown toprail action "${trimmed}" (expected toprail:open|close|toggle)`);
        return { lowered: false };
    }
    if (low.startsWith('drawer:') || low.startsWith('aside:')) {
        const parts = low.split(':');
        const verb = parts[1] || '';
        const side = parts[2] || 'left';
        if (OPEN_CLOSE_TOGGLE[verb] !== undefined) {
            const v = OPEN_CLOSE_TOGGLE[verb];
            if (side === 'right') return makeResult(REG.REG_DRAWER_BASE, 0, v);
            if (side === 'bottom') return makeResult(REG.REG_DRAWER_BASE, 1, v);
            if (side === 'top') return makeResult(REG.REG_TOP_RAIL, 0, v);
            return makeResult(REG.REG_LEFT_DRAWER, 0, v);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown drawer action "${trimmed}" (expected drawer:open|close|toggle)`);
        return { lowered: false };
    }

    // 4. Theme -> SYS_THEME_MODE (slot=0, val=0..3)
    if (low === 'theme' || low.startsWith('theme:') || low.startsWith('theme::')) {
        const tail = low === 'theme' ? 'toggle'
            : (low.startsWith('theme::') ? low.slice(7) : low.slice(6));
        if (THEME_VERBS[tail] !== undefined) {
            return makeResult(REG.SYS_THEME_MODE, 0, THEME_VERBS[tail]);
        }
        return { lowered: false };
    }

    // 5. Bulk selection -> TARGET_BATCH (slot=0, val=1..5)
    if (low.startsWith('bulk:') || low === 'bulk-delete' || low === 'bulk-clear' || low === 'bulk-cancel') {
        const verb = low.slice(5);
        if (BULK_VERBS[verb] !== undefined) {
            return makeResult(REG.TARGET_BATCH, 0, BULK_VERBS[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown bulk action "${trimmed}" (expected bulk:delete|cancel|clear|all|download|share)`);
        return { lowered: false };
    }

    // 6. QR / Barcode -> BARCODE_SCANNER (slot=2 cmd, val=1..3)
    if (low.startsWith('qr:')) {
        const parts = low.split(':');
        const verb = parts[1] || '';
        if (verb === 'generate' && parts.length > 2 && parts[2].length > 0) {
            return { lowered: false };
        }
        if (QR_VERBS[verb] !== undefined) {
            return makeResult(REG.BARCODE_SCANNER, 2, QR_VERBS[verb]);
        }
        if (strict) throw new Error(`[ActionLowerer] Unknown qr action "${trimmed}" (expected qr:scan|pair|generate)`);
        return { lowered: false };
    }

    // 7. Device Discovery & Info -> REG_DEV_DEVICES / REG_DEVICE_INFO
    if (low === 'device:find' || low.startsWith('device:find:') || low === 'getdevice') {
        const explicit = low.startsWith('device:find:') ? parseOptionalInt(low.slice(12), 0) : 0;
        const fallback = (ctx && (ctx.rxReg || ctx.txReg || ctx.activeCardReg)) || 1;
        return makeResult(REG.REG_DEV_DEVICES, 0, explicit > 0 ? explicit : fallback);
    }
    if (low === 'device:info' || low.startsWith('device:info:') || low === 'getdeviceinfo') {
        const explicit = low.startsWith('device:info:') ? parseOptionalInt(low.slice(12), 0) : 0;
        const fallback = (ctx && (ctx.rxReg || ctx.txReg)) || 1;
        return makeResult(REG.REG_DEVICE_INFO, 0, explicit > 0 ? explicit : fallback);
    }

    // 8. Auth Logout -> SYS_AUTH_ROLE (slot=0, val=0)
    if (low === 'auth:logout' || low.startsWith('auth:logout:')) {
        return makeResult(REG.SYS_AUTH_ROLE, 0, 0);
    }

    // 9. Power Toggle -> SYS_POWER (slot=0, val=2 toggle)
    if (low === 'power' || low === 'power:toggle') {
        return makeResult(REG.SYS_POWER, 0, 2);
    }

    // 10. Counter Starter Directives -> ACT_COUNTER_*
    if (low === 'counter::inc' || low === 'counter:inc' || low === 'counter:increment' || low === 'counter.increment' || low === 'app.increment') {
        return makeResult(REG.ACT_COUNTER_INC, 0, 1);
    }
    if (low === 'counter::dec' || low === 'counter:dec' || low === 'counter:decrement' || low === 'counter.decrement' || low === 'app.decrement') {
        return makeResult(REG.ACT_COUNTER_DEC, 0, 1);
    }
    if (low === 'counter::reset' || low === 'counter:reset' || low === 'app.reset' || low === 'app.resetall' || low === 'store.reset') {
        return makeResult(REG.ACT_COUNTER_RST, 0, 1);
    }

    return { lowered: false };
}

module.exports = { REG, isAnalogRegister, clampAnalog, lowerAction };
