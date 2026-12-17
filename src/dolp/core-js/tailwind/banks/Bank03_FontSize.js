/**
 * Bank03_FontSize.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2003: REG_CSS_FONT_SIZE (Font Sizes & Line Height)
 * Governs text-xs .. text-9xl and leading-none .. leading-loose.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2003;
const BANK_NAME = 'REG_CSS_FONT_SIZE';

const FONT_SIZE_MAP = {
    'text-xs':   { slot: 0, sp: 12 },
    'text-sm':   { slot: 1, sp: 14 },
    'text-base': { slot: 2, sp: 16 },
    'text-lg':   { slot: 3, sp: 18 },
    'text-xl':   { slot: 4, sp: 20 },
    'text-2xl':  { slot: 5, sp: 24 },
    'text-3xl':  { slot: 6, sp: 30 },
    'text-4xl':  { slot: 7, sp: 36 },
    'text-5xl':  { slot: 8, sp: 48 },
    'text-6xl':  { slot: 9, sp: 60 },
    'text-7xl':  { slot: 10, sp: 72 },
    'text-8xl':  { slot: 11, sp: 96 },
    'text-9xl':  { slot: 12, sp: 128 }
};

const LEADING_MAP = {
    'leading-none':    { slot: 16, multiplier: 1.0 },
    'leading-tight':   { slot: 17, multiplier: 1.25 },
    'leading-snug':    { slot: 18, multiplier: 1.375 },
    'leading-normal':  { slot: 19, multiplier: 1.5 },
    'leading-relaxed': { slot: 20, multiplier: 1.625 },
    'leading-loose':   { slot: 21, multiplier: 2.0 }
};

const TRACKING_MAP = {
    'tracking-tighter': { slot: 20, letterSpacing: -0.05 },
    'tracking-tight':   { slot: 21, letterSpacing: -0.025 },
    'tracking-normal':  { slot: 22, letterSpacing: 0.0 },
    'tracking-wide':    { slot: 23, letterSpacing: 0.025 },
    'tracking-wider':   { slot: 24, letterSpacing: 0.05 },
    'tracking-widest':  { slot: 25, letterSpacing: 0.1 }
};

class Bank03_FontSize {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return FONT_SIZE_MAP[token] !== undefined || LEADING_MAP[token] !== undefined ||
               TRACKING_MAP[token] !== undefined ||
               (token.startsWith('text-[') && token.endsWith('px]'));
    }

    static apply(token, state) {
        if (FONT_SIZE_MAP[token]) {
            state.fontSizeSp = FONT_SIZE_MAP[token].sp;
            state.fontSizeSlot = FONT_SIZE_MAP[token].slot;
            return true;
        }
        if (LEADING_MAP[token]) {
            state.leadingMultiplier = LEADING_MAP[token].multiplier;
            state.leadingSlot = LEADING_MAP[token].slot;
            return true;
        }
        if (TRACKING_MAP[token]) {
            state.letterSpacing = TRACKING_MAP[token].letterSpacing;
            state.trackingSlot = TRACKING_MAP[token].slot;
            return true;
        }
        if (token.startsWith('text-[') && token.endsWith('px]')) {
            const val = parseInt(token.substring(6, token.length - 3), 10);
            if (!isNaN(val)) {
                state.fontSizeSp = val;
                return true;
            }
        }
        return false;
    }
}

module.exports = Bank03_FontSize;
