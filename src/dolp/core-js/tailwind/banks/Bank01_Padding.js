/**
 * Bank01_Padding.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2001: REG_CSS_PADDING (Padding Scale)
 * Governs p-*, px-*, py-*, pt-*, pr-*, pb-*, pl-* and arbitrary p-[..].
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2001;
const BANK_NAME = 'REG_CSS_PADDING';

// R6 slot-semantics axis codes (register-plan/02 §Slot Semantics).
const AXIS_ALL = 0;
const AXIS_TOP = 1;
const AXIS_RIGHT = 2;
const AXIS_BOTTOM = 3;
const AXIS_LEFT = 4;
const AXIS_X = 5;
const AXIS_Y = 6;

/**
 * Parse numeric or bracketed dp value without regex.
 * @param {string} str - e.g. "4", "2.5", "[18px]"
 * @returns {number} dp value
 */
function parsePaddingValue(str) {
    if (!str) return 0;
    if (str.charCodeAt(0) === 91 && str.charCodeAt(str.length - 1) === 93) { // [ ... ]
        const inner = str.substring(1, str.length - 1);
        const val = parseInt(inner, 10);
        return isNaN(val) ? 0 : val;
    }
    const val = parseFloat(str);
    if (isNaN(val)) return 0;
    return Math.round(val * 4);
}

class Bank01_Padding {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token.startsWith('p-') || token.startsWith('px-') || token.startsWith('py-') ||
               token.startsWith('pt-') || token.startsWith('pr-') || token.startsWith('pb-') || token.startsWith('pl-');
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;

        if (token.startsWith('px-')) {
            const dp = parsePaddingValue(token.substring(3));
            state.paddingLeft = dp;
            state.paddingRight = dp;
            return true;
        } else if (token.startsWith('py-')) {
            const dp = parsePaddingValue(token.substring(3));
            state.paddingTop = dp;
            state.paddingBottom = dp;
            return true;
        } else if (token.startsWith('pt-')) {
            state.paddingTop = parsePaddingValue(token.substring(3));
            return true;
        } else if (token.startsWith('pr-')) {
            state.paddingRight = parsePaddingValue(token.substring(3));
            return true;
        } else if (token.startsWith('pb-')) {
            state.paddingBottom = parsePaddingValue(token.substring(3));
            return true;
        } else if (token.startsWith('pl-')) {
            state.paddingLeft = parsePaddingValue(token.substring(3));
            return true;
        } else if (token.startsWith('p-')) {
            const dp = parsePaddingValue(token.substring(2));
            state.paddingTop = dp;
            state.paddingRight = dp;
            state.paddingBottom = dp;
            state.paddingLeft = dp;
            return true;
        }
        return false;
    }

    /**
     * R6 slot semantics: map a parametric padding token to its (slot, value)
     * hotpatch target inside register 0x2001. slot = axis code, value = dp.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (!this.canHandle(token)) return null;
        let axis;
        let suffix;
        if (token.startsWith('px-')) { axis = AXIS_X; suffix = token.substring(3); }
        else if (token.startsWith('py-')) { axis = AXIS_Y; suffix = token.substring(3); }
        else if (token.startsWith('pt-')) { axis = AXIS_TOP; suffix = token.substring(3); }
        else if (token.startsWith('pr-')) { axis = AXIS_RIGHT; suffix = token.substring(3); }
        else if (token.startsWith('pb-')) { axis = AXIS_BOTTOM; suffix = token.substring(3); }
        else if (token.startsWith('pl-')) { axis = AXIS_LEFT; suffix = token.substring(3); }
        else { axis = AXIS_ALL; suffix = token.substring(2); }
        return { slot: axis, value: parsePaddingValue(suffix) };
    }
}

module.exports = Bank01_Padding;
