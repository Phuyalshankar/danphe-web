/**
 * Bank05_Flexbox.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2005: REG_CSS_FLEXBOX (Flex Direction & Wrap)
 * Governs flex-row/col, flex-wrap/nowrap, flex-1, flex-auto, grow, shrink.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2005;
const BANK_NAME = 'REG_CSS_FLEXBOX';

const FLEXBOX_MAP = {
    'flex-row':         { slot: 0, dir: 1, isRow: true },
    'flex-row-reverse': { slot: 1, dir: 2, isRow: true, isReverse: true },
    'flex-col':         { slot: 2, dir: 0, isRow: false },
    'flex-col-reverse': { slot: 3, dir: 3, isRow: false, isReverse: true },
    'flex-wrap':        { slot: 4, wrap: 1 },
    'flex-nowrap':      { slot: 5, wrap: 0 },
    'flex-1':           { slot: 8, flex: 1, grow: 1 },
    'flex-auto':        { slot: 9, flex: 2 },
    'grow':             { slot: 10, grow: 1 },
    'grow-0':           { slot: 11, grow: 0 },
    'shrink':           { slot: 12, shrink: 1 },
    'shrink-0':         { slot: 13, shrink: 0 },
    // Note: overflow-* tokens moved to Bank12_Overflow (0x200C)
    // Slots 32..39: Position Modes
    'static':           { slot: 32, position: 'static', posCode: 0 },
    'relative':         { slot: 33, position: 'relative', posCode: 1 },
    'absolute':         { slot: 34, position: 'absolute', posCode: 2 },
    'fixed':            { slot: 35, position: 'fixed', posCode: 3 },
    'sticky':           { slot: 36, position: 'sticky', posCode: 4 },
    // Slots 40..47: Display & Visibility
    'hidden':           { slot: 40, display: 'hidden', isHidden: 1 },
    'block':            { slot: 41, display: 'block', isHidden: 0 },
    'inline-block':     { slot: 42, display: 'inline-block', isHidden: 0 },
    'flex':             { slot: 43, display: 'flex', isHidden: 0 }
};

// DolphinCSS absolute-position combos: posCode=2 + zero offsets
// (center variants approximate the 50% translate with edge offsets).
const ABSOLUTE_COMBOS = {
    'absolute-top':           { top: 0, left: 0, right: 0 },
    'absolute-bottom':        { bottom: 0, left: 0, right: 0 },
    'absolute-left':          { top: 0, bottom: 0, left: 0 },
    'absolute-right':         { top: 0, bottom: 0, right: 0 },
    'absolute-top-left':      { top: 0, left: 0 },
    'absolute-top-right':     { top: 0, right: 0 },
    'absolute-bottom-left':   { bottom: 0, left: 0 },
    'absolute-bottom-right':  { bottom: 0, right: 0 },
    'absolute-center':        { top: 0, left: 0 },
    'absolute-x-center':      { left: 0 },
    'absolute-y-center':      { top: 0 },
    'absolute-bottom-center': { bottom: 0 },
    'absolute-top-center':    { top: 0 }
};

function parseOffsetValue(str) {
    if (!str) return 0;
    if (str === 'auto') return 0;
    if (str === 'full') return 1000;
    if (str.charCodeAt(0) === 91 && str.charCodeAt(str.length - 1) === 93) { // [..px]
        const val = parseInt(str.substring(1, str.length - 1), 10);
        return isNaN(val) ? 0 : val;
    }
    const val = parseFloat(str);
    if (isNaN(val)) return 0;
    return Math.round(val * 4); // 4px multiplier (e.g. 1 = 4dp, 2 = 8dp)
}

class Bank05_Flexbox {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        if (FLEXBOX_MAP[token] !== undefined) return true;
        if (ABSOLUTE_COMBOS[token] !== undefined) return true;
        // Insets: top-*, -top-*, bottom-*, -bottom-*, left-*, -left-*, right-*, -right-*, inset-*
        if (token.startsWith('top-') || token.startsWith('-top-') ||
            token.startsWith('bottom-') || token.startsWith('-bottom-') ||
            token.startsWith('left-') || token.startsWith('-left-') ||
            token.startsWith('right-') || token.startsWith('-right-') ||
            token.startsWith('inset-') || token.startsWith('-inset-')) {
            return true;
        }
        return false;
    }

    static apply(token, state) {
        const item = FLEXBOX_MAP[token];
        if (item) {
            if (item.display === 'flex') {
                state.display = 'flex';
                if (state.dirSlot === undefined) state.dir = 1;
            }
            if (item.dir !== undefined) {
                state.dir = item.dir;
                state.dirSlot = item.slot;
            }
            if (item.wrap !== undefined) state.wrap = item.wrap;
            if (item.flex !== undefined) state.flex = item.flex;
            if (item.grow !== undefined) state.grow = item.grow;
            if (item.shrink !== undefined) state.shrink = item.shrink;
            if (item.posCode !== undefined) {
                state.position = item.position;
                state.posCode = item.posCode;
            }
            if (item.isHidden !== undefined) state.isHidden = item.isHidden;
            return true;
        }

        if (ABSOLUTE_COMBOS[token] !== undefined) {
            const o = ABSOLUTE_COMBOS[token];
            state.position = 'absolute';
            state.posCode = 2;
            if (o.top !== undefined) state.top = o.top;
            if (o.bottom !== undefined) state.bottom = o.bottom;
            if (o.left !== undefined) state.left = o.left;
            if (o.right !== undefined) state.right = o.right;
            return true;
        }

        // Offset Coordinates Parsing (top, bottom, left, right, inset)
        let isNeg = false;
        let t = token;
        if (t.charCodeAt(0) === 45) { // '-'
            isNeg = true;
            t = t.substring(1);
        }

        if (t.startsWith('top-')) {
            const v = parseOffsetValue(t.substring(4));
            state.top = isNeg ? -v : v;
            return true;
        } else if (t.startsWith('bottom-')) {
            const v = parseOffsetValue(t.substring(7));
            state.bottom = isNeg ? -v : v;
            return true;
        } else if (t.startsWith('left-')) {
            const v = parseOffsetValue(t.substring(5));
            state.left = isNeg ? -v : v;
            return true;
        } else if (t.startsWith('right-')) {
            const v = parseOffsetValue(t.substring(6));
            state.right = isNeg ? -v : v;
            return true;
        } else if (t.startsWith('inset-x-')) {
            const v = parseOffsetValue(t.substring(8));
            const signed = isNeg ? -v : v;
            state.left = signed;
            state.right = signed;
            return true;
        } else if (t.startsWith('inset-y-')) {
            const v = parseOffsetValue(t.substring(8));
            const signed = isNeg ? -v : v;
            state.top = signed;
            state.bottom = signed;
            return true;
        } else if (t.startsWith('inset-')) {
            const v = parseOffsetValue(t.substring(6));
            const signed = isNeg ? -v : v;
            state.top = signed;
            state.right = signed;
            state.bottom = signed;
            state.left = signed;
            return true;
        }

        return false;
    }
}

module.exports = Bank05_Flexbox;
