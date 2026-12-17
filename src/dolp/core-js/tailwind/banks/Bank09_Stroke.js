/**
 * Bank09_Stroke.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2009: REG_CSS_STROKE (Border Width, Style & Color)
 * Governs border-0..8, border-solid/dashed/dotted, and border-{color}-{shade}.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2009;
const BANK_NAME = 'REG_CSS_STROKE';

const Bank00_Palette = require('./Bank00_Palette');

const BORDER_WIDTH_MAP = {
    'border-0': 0,
    'border':   1,
    'border-2': 2,
    'border-4': 4,
    'border-8': 8
};

const BORDER_STYLE_MAP = {
    'border-solid':  8,
    'border-dashed': 9,
    'border-dotted': 10
};

// R6 slot-semantics family codes (register-plan/02 §Slot Semantics).
const FAM_WIDTH = 0;
const FAM_STYLE = 1;
const FAM_COLOR = 2;
const FAM_TOP = 3;
const FAM_RIGHT = 4;
const FAM_BOTTOM = 5;
const FAM_LEFT = 6;

class Bank09_Stroke {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return token === 'border' || token.startsWith('border-');
    }

    static apply(token, state) {
        if (!this.canHandle(token)) return false;

        // 1. Width
        if (BORDER_WIDTH_MAP[token] !== undefined) {
            state.borderWidth = BORDER_WIDTH_MAP[token];
            return true;
        }

        // 2. Style
        if (BORDER_STYLE_MAP[token] !== undefined) {
            state.borderStyleSlot = BORDER_STYLE_MAP[token];
            return true;
        }

        // 3. Directional borders
        if (token.startsWith('border-t-') || token === 'border-t') {
            const val = token === 'border-t' ? 1 : parseInt(token.substring(9), 10) || 1;
            state.borderTopWidth = val;
            state.borderWidth = val;
            return true;
        } else if (token.startsWith('border-b-') || token === 'border-b') {
            const val = token === 'border-b' ? 1 : parseInt(token.substring(9), 10) || 1;
            state.borderBottomWidth = val;
            state.borderWidth = val;
            return true;
        } else if (token.startsWith('border-l-') || token === 'border-l') {
            const val = token === 'border-l' ? 1 : parseInt(token.substring(9), 10) || 1;
            state.borderLeftWidth = val;
            state.borderWidth = val;
            return true;
        } else if (token.startsWith('border-r-') || token === 'border-r') {
            const val = token === 'border-r' ? 1 : parseInt(token.substring(9), 10) || 1;
            state.borderRightWidth = val;
            state.borderWidth = val;
            return true;
        }

        // 4. Border Color (e.g. border-slate-800, border-blue-500, border-black, border-white/10)
        if (token.startsWith('border-')) {
            let rest = token.substring(7);
            let alphaShade = null;
            const slashIdx = rest.indexOf('/');
            if (slashIdx !== -1) {
                const ap = parseInt(rest.substring(slashIdx + 1), 10);
                if (!isNaN(ap)) {
                    const a = Math.min(100, Math.max(0, ap));
                    alphaShade = Math.min(255, Math.max(0, 128 + Math.round(((100 - a) * 127) / 100)));
                }
                rest = rest.substring(0, slashIdx);
            }
            const dashIdx = rest.indexOf('-');
            if (dashIdx === -1) {
                // border-black, border-white, border-transparent
                const colorId = Bank00_Palette.colors[rest];
                if (colorId !== undefined) {
                    state.borderColorId = colorId;
                    state.borderColorShade = alphaShade !== null ? alphaShade : (rest === 'white') ? 24 : (rest === 'black' ? 230 : 128);
                    if (state.borderWidth === 0) state.borderWidth = 1;
                    return true;
                }
            } else {
                const colorName = rest.substring(0, dashIdx);
                const colorId = Bank00_Palette.colors[colorName];
                if (colorId !== undefined) {
                    const shadeNum = parseInt(rest.substring(dashIdx + 1), 10);
                    state.borderColorId = colorId;
                    state.borderColorShade = alphaShade !== null ? alphaShade : isNaN(shadeNum) ? 128 : Math.min(255, Math.max(0, Math.round((shadeNum * 255) / 1000)));
                    if (state.borderWidth === 0) state.borderWidth = 1;
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * R6 slot semantics: map a parametric border token to its (slot, value)
     * hotpatch target inside register 0x2009. Color packs (colorId<<8)|shade.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (!this.canHandle(token)) return null;
        if (BORDER_WIDTH_MAP[token] !== undefined) return { slot: FAM_WIDTH, value: BORDER_WIDTH_MAP[token] };
        if (BORDER_STYLE_MAP[token] !== undefined) return { slot: FAM_STYLE, value: BORDER_STYLE_MAP[token] };

        if (token === 'border-t' || token.startsWith('border-t-')) {
            return { slot: FAM_TOP, value: token === 'border-t' ? 1 : (parseInt(token.substring(9), 10) || 1) };
        }
        if (token === 'border-b' || token.startsWith('border-b-')) {
            return { slot: FAM_BOTTOM, value: token === 'border-b' ? 1 : (parseInt(token.substring(9), 10) || 1) };
        }
        if (token === 'border-l' || token.startsWith('border-l-')) {
            return { slot: FAM_LEFT, value: token === 'border-l' ? 1 : (parseInt(token.substring(9), 10) || 1) };
        }
        if (token === 'border-r' || token.startsWith('border-r-')) {
            return { slot: FAM_RIGHT, value: token === 'border-r' ? 1 : (parseInt(token.substring(9), 10) || 1) };
        }

        if (token.startsWith('border-')) {
            const rest = token.substring(7);
            const dashIdx = rest.indexOf('-');
            let colorName;
            let shade;
            if (dashIdx === -1) {
                colorName = rest;
                shade = (rest === 'white') ? 24 : (rest === 'black' ? 230 : 128);
            } else {
                colorName = rest.substring(0, dashIdx);
                const shadeNum = parseInt(rest.substring(dashIdx + 1), 10);
                shade = isNaN(shadeNum) ? 128 : Math.min(255, Math.max(0, Math.round((shadeNum * 255) / 1000)));
            }
            const colorId = Bank00_Palette.colors[colorName];
            if (colorId !== undefined) return { slot: FAM_COLOR, value: (colorId << 8) | shade };
        }
        return null;
    }
}

module.exports = Bank09_Stroke;
