/**
 * Bank10_Dimensions.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x200A: REG_CSS_DIMENSIONS (Width & Height Sizing)
 * Governs w-*, h-*, w-full, h-full, w-auto, h-auto, w-screen, fractions (w-1/2, 1/3, 2/3, 1/4), min/max.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x200A;
const BANK_NAME = 'REG_CSS_DIMENSIONS';

const MATCH_PARENT = 0xFFFF;
const WRAP_CONTENT = 0xFFFE;
const SCREEN_SIZE  = 0xFFFD;

const FRACTION_MAP = {
    '1/2': 0xFFF0,
    '1/3': 0xFFF1,
    '2/3': 0xFFF2,
    '1/4': 0xFFF3,
    '3/4': 0xFFF4
};

// R6 slot-semantics family codes (register-plan/02 §Slot Semantics).
const FAM_WIDTH = 0;
const FAM_HEIGHT = 1;
const FAM_MIN_W = 2;
const FAM_MAX_W = 3;
const FAM_MIN_H = 4;
const FAM_MAX_H = 5;

const NAMED_WIDTHS = {
    'none': 0,
    'xs': 320, 'sm': 384, 'md': 448, 'lg': 512, 'xl': 576,
    '2xl': 672, '3xl': 768, '4xl': 896, '5xl': 1024, '6xl': 1152, '7xl': 1280
};

function parseDimension(str) {
    if (!str) return WRAP_CONTENT;
    if (str === 'full') return MATCH_PARENT;
    if (str === 'auto' || str === 'fit') return WRAP_CONTENT;
    if (str === 'screen') return SCREEN_SIZE;

    if (FRACTION_MAP[str]) return FRACTION_MAP[str];
    if (NAMED_WIDTHS[str] !== undefined) return NAMED_WIDTHS[str];

    if (str.charCodeAt(0) === 91 && str.charCodeAt(str.length - 1) === 93) { // [ ... ]
        const inner = str.substring(1, str.length - 1);
        const val = parseInt(inner, 10);
        return isNaN(val) ? WRAP_CONTENT : val;
    }

    const val = parseFloat(str);
    if (isNaN(val)) return WRAP_CONTENT;
    return Math.round(val * 4);
}

class Bank10_Dimensions {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }
    static get MATCH_PARENT() { return MATCH_PARENT; }
    static get WRAP_CONTENT() { return WRAP_CONTENT; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token.startsWith('w-') || token.startsWith('h-') ||
               token.startsWith('min-w-') || token.startsWith('max-w-') ||
               token.startsWith('min-h-') || token.startsWith('max-h-');
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;

        if (token.startsWith('min-w-')) {
            state.minWidth = parseDimension(token.substring(6));
            return true;
        } else if (token.startsWith('max-w-')) {
            state.maxWidth = parseDimension(token.substring(6));
            return true;
        } else if (token.startsWith('min-h-')) {
            state.minHeight = parseDimension(token.substring(6));
            return true;
        } else if (token.startsWith('max-h-')) {
            state.maxHeight = parseDimension(token.substring(6));
            return true;
        } else if (token.startsWith('w-')) {
            state.width = parseDimension(token.substring(2));
            return true;
        } else if (token.startsWith('h-')) {
            state.height = parseDimension(token.substring(2));
            return true;
        }

        return false;
    }

    /**
     * R6 slot semantics: map a parametric sizing token to its (slot, value)
     * hotpatch target inside register 0x200A. slot = family code, value = size.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (!this.canHandle(token)) return null;
        if (token.startsWith('min-w-')) return { slot: FAM_MIN_W, value: parseDimension(token.substring(6)) };
        if (token.startsWith('max-w-')) return { slot: FAM_MAX_W, value: parseDimension(token.substring(6)) };
        if (token.startsWith('min-h-')) return { slot: FAM_MIN_H, value: parseDimension(token.substring(6)) };
        if (token.startsWith('max-h-')) return { slot: FAM_MAX_H, value: parseDimension(token.substring(6)) };
        if (token.startsWith('w-')) return { slot: FAM_WIDTH, value: parseDimension(token.substring(2)) };
        if (token.startsWith('h-')) return { slot: FAM_HEIGHT, value: parseDimension(token.substring(2)) };
        return null;
    }
}

module.exports = Bank10_Dimensions;
