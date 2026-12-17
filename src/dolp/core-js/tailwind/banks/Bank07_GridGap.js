/**
 * Bank07_GridGap.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2007: REG_CSS_GRID_GAP (Grid Templates & Gap)
 * Governs grid-cols-1..12, col-span-1..12, gap-0..64, gap-x-*, gap-y-*.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2007;
const BANK_NAME = 'REG_CSS_GRID_GAP';

const GRID_COLS_MAP = {
    'grid-cols-1':  { slot: 0, cols: 1 },
    'grid-cols-2':  { slot: 1, cols: 2 },
    'grid-cols-3':  { slot: 2, cols: 3 },
    'grid-cols-4':  { slot: 3, cols: 4 },
    'grid-cols-5':  { slot: 4, cols: 5 },
    'grid-cols-6':  { slot: 5, cols: 6 },
    'grid-cols-12': { slot: 6, cols: 12 }
};

function parseGapValue(str) {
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

class Bank07_GridGap {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token === 'grid' || token.startsWith('grid-cols-') || token.startsWith('col-span-') ||
               token.startsWith('gap-') || token.startsWith('gap-x-') || token.startsWith('gap-y-');
    }

    static apply(token, state) {
        if (token === 'grid') {
            state.display = 'grid';
            state.isGrid = true;
            return true;
        }
        
        if (token.startsWith('grid-cols-')) {
            const num = parseInt(token.substring(10), 10);
            if (!isNaN(num) && num >= 1 && num <= 12) {
                state.gridCols = num;
                state.gridColsSlot = num - 1;
                return true;
            }
            return false;
        }

        if (token.startsWith('col-span-')) {
            const span = parseInt(token.substring(9), 10);
            if (!isNaN(span)) {
                state.colSpan = span;
                return true;
            }
        }

        if (token.startsWith('gap-x-')) {
            state.gapX = parseGapValue(token.substring(6));
            return true;
        } else if (token.startsWith('gap-y-')) {
            state.gapY = parseGapValue(token.substring(6));
            return true;
        } else if (token.startsWith('gap-')) {
            const val = parseGapValue(token.substring(4));
            state.gap = Math.min(val, 127);
            state.gapX = val;
            state.gapY = val;
            return true;
        }

        return false;
    }
}

module.exports = Bank07_GridGap;
