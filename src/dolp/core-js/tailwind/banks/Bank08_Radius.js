/**
 * Bank08_Radius.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2008: REG_CSS_RADIUS (Corner Radii)
 * Governs rounded-none..3xl, rounded-full, rounded-t/b/l/r, and rounded-[..].
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2008;
const BANK_NAME = 'REG_CSS_RADIUS';

const RADIUS_MAP = {
    'rounded-none': 0,
    'rounded-sm':   2,
    'rounded':      4,
    'rounded-md':   8,
    'rounded-lg':   12,
    'rounded-xl':   16,
    'rounded-2xl':  24,
    'rounded-3xl':  32,
    'rounded-full': 255
};

// R6 slot-semantics axis codes (register-plan/02 §Slot Semantics).
const AXIS_ALL = 0;
const AXIS_TOP = 1;
const AXIS_RIGHT = 2;
const AXIS_BOTTOM = 3;
const AXIS_LEFT = 4;

function parseRadiusValue(suffix) {
    if (!suffix) return 4; // Default "rounded"
    if (RADIUS_MAP[`rounded-${suffix}`] !== undefined) {
        return RADIUS_MAP[`rounded-${suffix}`];
    }
    if (suffix.charCodeAt(0) === 91 && suffix.charCodeAt(suffix.length - 1) === 93) { // [ ... ]
        const inner = suffix.substring(1, suffix.length - 1);
        const val = parseInt(inner, 10);
        return isNaN(val) ? 0 : val;
    }
    const val = parseInt(suffix, 10);
    return isNaN(val) ? 0 : val;
}

class Bank08_Radius {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token === 'rounded' || token.startsWith('rounded-');
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;

        if (token === 'rounded') {
            state.radius = 4;
            return true;
        }

        if (RADIUS_MAP[token] !== undefined) {
            state.radius = RADIUS_MAP[token];
            return true;
        }

        // Bracket arbitrary: rounded-[18px]
        if (token.startsWith('rounded-[')) {
            const val = parseRadiusValue(token.substring(8));
            state.radius = val;
            return true;
        }

        // Directional rounded (t, b, l, r)
        if (token.startsWith('rounded-t-') || token === 'rounded-t') {
            const val = token === 'rounded-t' ? 4 : parseRadiusValue(token.substring(10));
            state.radiusTopLeft = val;
            state.radiusTopRight = val;
            state.radius = val;
            return true;
        } else if (token.startsWith('rounded-b-') || token === 'rounded-b') {
            const val = token === 'rounded-b' ? 4 : parseRadiusValue(token.substring(10));
            state.radiusBottomLeft = val;
            state.radiusBottomRight = val;
            state.radius = val;
            return true;
        } else if (token.startsWith('rounded-l-') || token === 'rounded-l') {
            const val = token === 'rounded-l' ? 4 : parseRadiusValue(token.substring(10));
            state.radiusTopLeft = val;
            state.radiusBottomLeft = val;
            state.radius = val;
            return true;
        } else if (token.startsWith('rounded-r-') || token === 'rounded-r') {
            const val = token === 'rounded-r' ? 4 : parseRadiusValue(token.substring(10));
            state.radiusTopRight = val;
            state.radiusBottomRight = val;
            state.radius = val;
            return true;
        }

        return false;
    }

    /**
     * R6 slot semantics: map a parametric radius token to its (slot, value)
     * hotpatch target inside register 0x2008. slot = axis code, value = dp.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (!this.canHandle(token)) return null;
        if (token === 'rounded') return { slot: AXIS_ALL, value: 4 };
        if (RADIUS_MAP[token] !== undefined) return { slot: AXIS_ALL, value: RADIUS_MAP[token] };
        if (token.startsWith('rounded-[')) return { slot: AXIS_ALL, value: parseRadiusValue(token.substring(8)) };
        if (token === 'rounded-t' || token.startsWith('rounded-t-')) {
            return { slot: AXIS_TOP, value: token === 'rounded-t' ? 4 : parseRadiusValue(token.substring(10)) };
        }
        if (token === 'rounded-b' || token.startsWith('rounded-b-')) {
            return { slot: AXIS_BOTTOM, value: token === 'rounded-b' ? 4 : parseRadiusValue(token.substring(10)) };
        }
        if (token === 'rounded-l' || token.startsWith('rounded-l-')) {
            return { slot: AXIS_LEFT, value: token === 'rounded-l' ? 4 : parseRadiusValue(token.substring(10)) };
        }
        if (token === 'rounded-r' || token.startsWith('rounded-r-')) {
            return { slot: AXIS_RIGHT, value: token === 'rounded-r' ? 4 : parseRadiusValue(token.substring(10)) };
        }
        return null;
    }
}

module.exports = Bank08_Radius;
