/**
 * Bank04_FontStyle.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2004: REG_CSS_FONT_STYLE (Font Weight & Text Style)
 * Governs font-thin..black (100..900), font-sans/serif/mono, italic, underline, uppercase, truncate.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2004;
const BANK_NAME = 'REG_CSS_FONT_STYLE';

const FONT_WEIGHT_MAP = {
    'font-thin':       { slot: 0, weight: 100 },
    'font-extralight': { slot: 1, weight: 200 },
    'font-light':      { slot: 2, weight: 300 },
    'font-normal':     { slot: 3, weight: 400 },
    'font-medium':     { slot: 4, weight: 500 },
    'font-semibold':   { slot: 5, weight: 600 },
    'font-bold':       { slot: 6, weight: 700 },
    'font-extrabold':  { slot: 7, weight: 800 },
    'font-black':      { slot: 8, weight: 900 }
};

const FONT_FAMILY_MAP = {
    'font-sans':  { slot: 16, family: 'sans-serif' },
    'font-serif': { slot: 17, family: 'serif' },
    'font-mono':  { slot: 18, family: 'monospace' }
};

const TEXT_DECORATION_MAP = {
    'italic':       24,
    'not-italic':   24,
    'underline':    25,
    'no-underline': 25,
    'line-through': 26,
    'uppercase':    27,
    'lowercase':    28,
    'capitalize':   29,
    'normal-case':  29,
    'truncate':     30
};

class Bank04_FontStyle {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return FONT_WEIGHT_MAP[token] !== undefined ||
               FONT_FAMILY_MAP[token] !== undefined ||
               TEXT_DECORATION_MAP[token] !== undefined;
    }

    static apply(token, state) {
        if (FONT_WEIGHT_MAP[token]) {
            state.fontWeight = FONT_WEIGHT_MAP[token].weight;
            state.fontWeightSlot = FONT_WEIGHT_MAP[token].slot;
            return true;
        }
        if (FONT_FAMILY_MAP[token]) {
            state.fontFamily = FONT_FAMILY_MAP[token].family;
            state.fontFamilySlot = FONT_FAMILY_MAP[token].slot;
            return true;
        }
        if (TEXT_DECORATION_MAP[token] !== undefined) {
            state.textDecoration = token;
            state.textDecorationSlot = TEXT_DECORATION_MAP[token];
            if (token === 'truncate') state.truncate = true;
            if (token === 'italic') { state.italic = true; state.isItalic = true; }
            if (token === 'underline') state.underline = true;
            if (token === 'uppercase') state.uppercase = true;
            if (token === 'lowercase') state.lowercase = true;
            if (token === 'capitalize') state.capitalize = true;
            return true;
        }
        return false;
    }
}

module.exports = Bank04_FontStyle;
