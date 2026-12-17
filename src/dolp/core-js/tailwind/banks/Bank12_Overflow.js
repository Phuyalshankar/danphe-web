/**
 * Bank12_Overflow.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x200C: REG_CSS_OVERFLOW (Overflow & Scroll Behavior)
 * Governs overflow-*, overflow-x-*, overflow-y-*, scroll behavior.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x200C;
const BANK_NAME = 'REG_CSS_OVERFLOW';

const OVERFLOW_MAP = {
    'overflow-visible': { slot: 0, value: 'visible' },
    'overflow-hidden':  { slot: 1, value: 'hidden' },
    'overflow-scroll':  { slot: 2, value: 'scroll' },
    'overflow-auto':    { slot: 3, value: 'auto', isScroll: true },
    'overflow-x-auto':  { slot: 4, value: 'auto', axis: 'x', isScroll: true },
    'overflow-y-auto':  { slot: 5, value: 'auto', axis: 'y', isScroll: true },
    'overflow-x-hidden':{ slot: 6, value: 'hidden', axis: 'x' },
    'overflow-y-hidden':{ slot: 7, value: 'hidden', axis: 'y' },
    'overflow-x-scroll':{ slot: 8, value: 'scroll', axis: 'x', isScroll: true },
    'overflow-y-scroll':{ slot: 9, value: 'scroll', axis: 'y', isScroll: true }
};

class Bank12_Overflow {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return OVERFLOW_MAP[token] !== undefined;
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;
        
        const overflow = OVERFLOW_MAP[token];
        if (!overflow) return false;

        state.overflowSlot = overflow.slot;
        state.overflowValue = overflow.value;
        
        if (overflow.axis === 'y') {
            state.overflowY = overflow.value;
            if (overflow.isScroll) {
                state.isScrollContainer = true;
                state.scrollAxis = 'vertical';
                // Ensure vertical scroll containers use dir=0 (vertical layout)
                state.dir = 0;
            }
        } else if (overflow.axis === 'x') {
            state.overflowX = overflow.value;
            if (overflow.isScroll) {
                state.isScrollContainer = true;
                state.scrollAxis = 'horizontal';
                // Ensure horizontal scroll containers use dir=1 (horizontal layout)
                state.dir = 1;
            }
        } else {
            state.overflow = overflow.value;
            if (overflow.isScroll) {
                state.isScrollContainer = true;
                state.scrollAxis = 'both';
                // Default to vertical scroll for overflow-auto
                state.dir = 0;
            }
        }

        return true;
    }
}

module.exports = Bank12_Overflow;
