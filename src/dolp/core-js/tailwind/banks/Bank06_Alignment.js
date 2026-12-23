/**
 * Bank06_Alignment.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2006: REG_CSS_ALIGNMENT (Justify, Items & Text Alignment)
 * Governs justify-*, items-*, self-*, and text-left/center/right.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2006;
const BANK_NAME = 'REG_CSS_ALIGNMENT';

const ALIGNMENT_MAP = {
    // Justify (Main Axis)
    'justify-start':   { slot: 0, justify: 0, gravity: 0 },
    'justify-end':     { slot: 1, justify: 1, gravity: 4 },
    'justify-center':  { slot: 2, justify: 2, gravity: 1 },
    'justify-between': { slot: 3, justify: 3, gravity: 6 },
    'justify-around':  { slot: 4, justify: 4, gravity: 7 },
    'justify-evenly':  { slot: 5, justify: 5, gravity: 8 },

    // Items (Cross Axis)
    'items-start':   { slot: 8, items: 0 },
    'items-end':     { slot: 9, items: 1, gravity: 5 },
    'items-center':  { slot: 10, items: 2, gravity: 2 },
    'items-stretch': { slot: 11, items: 3 },
    'items-baseline': { slot: 12, items: 4 },

    // Self
    'self-auto':   { slot: 16, self: 0 },
    'self-start':  { slot: 17, self: 1 },
    'self-center': { slot: 18, self: 2 },
    'self-end':    { slot: 19, self: 3 },

    // Text Align & Truncation / Line-Clamp (packed in high nibble of textAlign byte)
    'text-left':    { slot: 24, textAlign: 'left' },
    'text-center':  { slot: 25, textAlign: 'center', gravity: 1 },
    'text-right':   { slot: 26, textAlign: 'right', gravity: 4 },
    'truncate':     { slot: 27, maxLines: 1 },
    'line-clamp-1': { slot: 27, maxLines: 1 },
    'line-clamp-2': { slot: 28, maxLines: 2 },
    'line-clamp-3': { slot: 29, maxLines: 3 }
};

class Bank06_Alignment {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return ALIGNMENT_MAP[token] !== undefined;
    }

    static apply(token, state) {
        const item = ALIGNMENT_MAP[token];
        if (!item) return false;

        if (item.justify !== undefined) state.justify = item.justify;
        if (item.items !== undefined) state.items = item.items;
        if (item.self !== undefined) state.self = item.self;
        if (item.textAlign !== undefined) state.textAlign = item.textAlign;
        if (item.maxLines !== undefined) state.maxLines = item.maxLines;

        // Composite gravity for 4-bit 24-byte layout packet
        if (item.gravity !== undefined) {
            if (item.gravity === 1) { // Horizontal Center
                state.gravity = (state.gravity === 2 || state.gravity === 3) ? 3 : 1;
            } else if (item.gravity === 2) { // Vertical Center
                if (state.gravity === 6 || state.gravity === 9) state.gravity = 9;
                else if (state.gravity === 7 || state.gravity === 10) state.gravity = 10;
                else if (state.gravity === 8 || state.gravity === 11) state.gravity = 11;
                else state.gravity = (state.gravity === 1 || state.gravity === 3) ? 3 : 2;
            } else if (item.gravity === 6) { // justify-between
                state.gravity = (state.gravity === 2 || state.gravity === 9) ? 9 : 6;
            } else if (item.gravity === 7) { // justify-around
                state.gravity = (state.gravity === 2 || state.gravity === 10) ? 10 : 7;
            } else if (item.gravity === 8) { // justify-evenly
                state.gravity = (state.gravity === 2 || state.gravity === 11) ? 11 : 8;
            } else if (state.gravity === 0) {
                state.gravity = item.gravity;
            }
        }

        return true;
    }
}

module.exports = Bank06_Alignment;
