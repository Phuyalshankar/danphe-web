/**
 * Bank02_Margin.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2002: REG_CSS_MARGIN (Margin Scale)
 * Governs m-*, mx-*, my-*, mt-*, mr-*, mb-*, ml-*, m-auto, space-x-*, space-y-*.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2002;
const BANK_NAME = 'REG_CSS_MARGIN';

const AUTO_MARGIN = 127; // Centered block auto-margin flag

// R6 slot-semantics axis codes (register-plan/02 §Slot Semantics).
const AXIS_ALL = 0;
const AXIS_TOP = 1;
const AXIS_RIGHT = 2;
const AXIS_BOTTOM = 3;
const AXIS_LEFT = 4;
const AXIS_X = 5;
const AXIS_Y = 6;
const AXIS_SPACE_X = 7;
const AXIS_SPACE_Y = 8;

function parseMarginValue(str) {
    if (!str) return 0;
    if (str === 'auto') return AUTO_MARGIN;
    if (str.charCodeAt(0) === 91 && str.charCodeAt(str.length - 1) === 93) { // [ ... ]
        const inner = str.substring(1, str.length - 1);
        const val = parseInt(inner, 10);
        return isNaN(val) ? 0 : val;
    }
    const val = parseFloat(str);
    if (isNaN(val)) return 0;
    return Math.round(val * 4);
}

class Bank02_Margin {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token.startsWith('m-') || token.startsWith('mx-') || token.startsWith('my-') ||
               token.startsWith('mt-') || token.startsWith('mr-') || token.startsWith('mb-') || token.startsWith('ml-') ||
               token.startsWith('-m-') || token.startsWith('-mx-') || token.startsWith('-my-') ||
               token.startsWith('-mt-') || token.startsWith('-mr-') || token.startsWith('-mb-') || token.startsWith('-ml-') ||
               token.startsWith('space-x-') || token.startsWith('space-y-');
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;

        const isNeg = token.startsWith('-');
        const cleanToken = isNeg ? token.substring(1) : token;
        const sign = isNeg ? -1 : 1;

        if (cleanToken.startsWith('mx-')) {
            const dp = parseMarginValue(cleanToken.substring(3)) * sign;
            state.marginLeft = dp;
            state.marginRight = dp;
            return true;
        } else if (cleanToken.startsWith('my-')) {
            const dp = parseMarginValue(cleanToken.substring(3)) * sign;
            state.marginTop = dp;
            state.marginBottom = dp;
            return true;
        } else if (cleanToken.startsWith('mt-')) {
            state.marginTop = parseMarginValue(cleanToken.substring(3)) * sign;
            return true;
        } else if (cleanToken.startsWith('mr-')) {
            state.marginRight = parseMarginValue(cleanToken.substring(3)) * sign;
            return true;
        } else if (cleanToken.startsWith('mb-')) {
            state.marginBottom = parseMarginValue(cleanToken.substring(3)) * sign;
            return true;
        } else if (cleanToken.startsWith('ml-')) {
            state.marginLeft = parseMarginValue(cleanToken.substring(3)) * sign;
            return true;
        } else if (cleanToken.startsWith('m-')) {
            const dp = parseMarginValue(cleanToken.substring(2)) * sign;
            state.marginTop = dp;
            state.marginRight = dp;
            state.marginBottom = dp;
            state.marginLeft = dp;
            return true;
        } else if (cleanToken.startsWith('space-x-')) {
            state.gapX = parseMarginValue(cleanToken.substring(8));
            return true;
        } else if (cleanToken.startsWith('space-y-')) {
            state.gapY = parseMarginValue(cleanToken.substring(8));
            return true;
        }
        return false;
    }

    /**
     * R6 slot semantics: map a parametric margin token to its (slot, value)
     * hotpatch target inside register 0x2002. slot = axis code, value = signed dp.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (!this.canHandle(token)) return null;
        const isNeg = token.startsWith('-');
        const clean = isNeg ? token.substring(1) : token;
        const sign = isNeg ? -1 : 1;

        let axis;
        let suffix;
        if (clean.startsWith('mx-')) { axis = AXIS_X; suffix = clean.substring(3); }
        else if (clean.startsWith('my-')) { axis = AXIS_Y; suffix = clean.substring(3); }
        else if (clean.startsWith('mt-')) { axis = AXIS_TOP; suffix = clean.substring(3); }
        else if (clean.startsWith('mr-')) { axis = AXIS_RIGHT; suffix = clean.substring(3); }
        else if (clean.startsWith('mb-')) { axis = AXIS_BOTTOM; suffix = clean.substring(3); }
        else if (clean.startsWith('ml-')) { axis = AXIS_LEFT; suffix = clean.substring(3); }
        else if (clean.startsWith('space-x-')) { axis = AXIS_SPACE_X; suffix = clean.substring(8); }
        else if (clean.startsWith('space-y-')) { axis = AXIS_SPACE_Y; suffix = clean.substring(8); }
        else { axis = AXIS_ALL; suffix = clean.substring(2); }
        return { slot: axis, value: parseMarginValue(suffix) * sign };
    }
}

module.exports = Bank02_Margin;
