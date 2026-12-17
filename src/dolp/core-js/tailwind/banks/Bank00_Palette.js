/**
 * Bank00_Palette.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x2000: REG_CSS_PALETTE (Color Palette & Continuous Shades)
 * Governs 22 Official Tailwind Colors + Black/White/Transparent + Continuous Shades (0..255).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const BANK_ADDRESS = 0x2000;
const BANK_NAME = 'REG_CSS_PALETTE';

// 22 Official Tailwind Colors + Special Colors (Slots 0..24)
const COLOR_SLOTS = {
    transparent: 0,
    slate: 1,
    gray: 2,
    zinc: 3,
    neutral: 4,
    stone: 5,
    red: 6,
    orange: 7,
    amber: 8,
    yellow: 9,
    lime: 10,
    green: 11,
    emerald: 12,
    teal: 13,
    cyan: 14,
    sky: 15,
    blue: 16,
    indigo: 17,
    violet: 18,
    purple: 19,
    fuchsia: 20,
    pink: 21,
    rose: 22,
    black: 23,
    white: 24
};

// Aliases for convenience
COLOR_SLOTS['dark'] = 23;
// Semantic color aliases (DolphinCSS): bg-success, text-primary-600, border-danger...
COLOR_SLOTS['primary'] = 8;
COLOR_SLOTS['success'] = 12;
COLOR_SLOTS['warning'] = 8;
COLOR_SLOTS['danger'] = 22;
COLOR_SLOTS['info'] = 15;
COLOR_SLOTS['secondary'] = 2;

/**
 * Normalize shade integer (50..950) into continuous 8-bit scale (0..255, 128 = 500 base).
 * @param {number|string} shade
 * @returns {number} 8-bit integer (0..255)
 */
function normalizeShade(shade) {
    const val = typeof shade === 'number' ? shade : parseFloat(shade);
    if (isNaN(val)) return 128; // Default 500 base
    return Math.min(255, Math.max(0, Math.round((val * 255) / 1000)));
}

/**
 * Parse shade from token without regex (e.g. "bg-slate-900" -> color "slate", shade 900).
 * @param {string} token
 * @param {number} prefixLen
 * @returns {{ colorName: string, shade: number } | null}
 */
function alphaToShade(alphaPct) {
    // Alpha approximation mapped onto the continuous shade byte (128 = base):
    // lower alpha blends the color toward black (dark-surface approximation
    // of translucency; documented degradation for glass/overlay tokens).
    const a = Math.min(100, Math.max(0, alphaPct));
    return Math.min(255, Math.max(0, 128 + Math.round(((100 - a) * 127) / 100)));
}

function parseColorToken(token, prefixLen) {
    let rest = token.substring(prefixLen);
    let alphaShade = null;
    const slashIdx = rest.indexOf('/');
    if (slashIdx !== -1) {
        const alphaPct = parseInt(rest.substring(slashIdx + 1), 10);
        if (!isNaN(alphaPct)) alphaShade = alphaToShade(alphaPct);
        rest = rest.substring(0, slashIdx);
    }
    const dashIdx = rest.indexOf('-');
    if (dashIdx === -1) {
        // e.g. "bg-black", "bg-white", "bg-transparent"
        const colorName = rest;
        if (COLOR_SLOTS[colorName] !== undefined) {
            const defaultShade = alphaShade !== null ? alphaShade
                : (colorName === 'white') ? 24 : (colorName === 'black' ? 230 : 128);
            return { colorName, shade: defaultShade };
        }
        return null;
    }

    const colorName = rest.substring(0, dashIdx);
    if (COLOR_SLOTS[colorName] === undefined) return null;

    const shadeStr = rest.substring(dashIdx + 1);
    const shadeNum = parseInt(shadeStr, 10);
    let shade = isNaN(shadeNum) ? 128 : normalizeShade(shadeNum);
    if (alphaShade !== null) shade = alphaShade;

    return { colorName, shade };
}

// Semantic standalone color variants (DolphinCSS component tokens):
// white text on the semantic palette color.
const SEMANTIC_COLORS = {
    primary: 8,   // amber
    success: 12,  // emerald
    warning: 8,   // amber
    danger: 22,   // rose
    info: 15      // sky
};

const GRADIENT_DIRS = {
    'bg-gradient-to-r': 1,
    'bg-gradient-to-l': 2,
    'bg-gradient-to-b': 3,
    'bg-gradient-to-t': 4,
    'bg-gradient-to-br': 5,
    'bg-gradient-to-bl': 6,
    'bg-gradient-to-tr': 7,
    'bg-gradient-to-tl': 8
};

// R6 slot-semantics family codes (register-plan/02 §Slot Semantics).
// slot = (family << 5) | colorId, value = shade (0..255).
const FAM_BG = 0;
const FAM_TEXT = 1;
const FAM_FROM = 2;
const FAM_TO = 3;
const FAM_VIA = 4;
const FAM_GRAD_DIR = 5;

class Bank00_Palette {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }
    static get colors() { return COLOR_SLOTS; }

    /**
     * Check if token belongs to Palette bank (e.g. "bg-*", "text-*", "from-*", "to-*", "via-*").
     * @param {string} token
     * @returns {boolean}
     */
    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        if (SEMANTIC_COLORS[token] !== undefined) return true;
        if (token === 'gradient' || token.startsWith('gradient-') || token.startsWith('angle-') ||
            token.startsWith('radial-') || token.startsWith('conic-') || token === 'text-gradient') return true;
        if (GRADIENT_DIRS[token] !== undefined) return true;
        if (token.startsWith('from-') || token.startsWith('to-') || token.startsWith('via-')) {
            const pLen = token.startsWith('from-') ? 5 : (token.startsWith('to-') ? 3 : 4);
            return parseColorToken(token, pLen) !== null;
        }
        if (token.startsWith('bg-')) return true;
        if (token.startsWith('text-')) {
            // Distinguish text color from text sizing ("text-sm", "text-center")
            const parsed = parseColorToken(token, 5);
            return parsed !== null;
        }
        return false;
    }

    /**
     * Process color token and update layout state.
     * @param {string} token
     * @param {object} state
     * @returns {boolean} True if handled
     */
    static apply(token, state) {
        if (SEMANTIC_COLORS[token] !== undefined) {
            state.bgColorId = SEMANTIC_COLORS[token];
            state.bgShade = 128;
            state.textColorId = 24;
            state.textShade = 128;
            return true;
        }
        if (GRADIENT_DIRS[token] !== undefined) {
            state.gradDir = GRADIENT_DIRS[token];
            return true;
        }
        if (token === 'gradient' || token.startsWith('gradient-') || token.startsWith('radial-') || token.startsWith('conic-') || token === 'text-gradient') {
            state.gradDir = 1; // to-r approximation for named/radial/conic gradients
            return true;
        }
        if (token.startsWith('angle-')) {
            const degRaw = parseInt(token.substring(6), 10);
            const deg = isNaN(degRaw) ? 90 : ((degRaw % 360) + 360) % 360;
            state.gradDir = (deg < 45 || deg >= 315) ? 4 : (deg < 135 ? 1 : (deg < 225 ? 3 : 2));
            return true;
        }
        if (token.startsWith('from-')) {
            const parsed = parseColorToken(token, 5);
            if (parsed) {
                state.gradFromColorId = COLOR_SLOTS[parsed.colorName];
                state.gradFromShade = parsed.shade;
                return true;
            }
        } else if (token.startsWith('to-')) {
            const parsed = parseColorToken(token, 3);
            if (parsed) {
                state.gradToColorId = COLOR_SLOTS[parsed.colorName];
                state.gradToShade = parsed.shade;
                return true;
            }
        } else if (token.startsWith('via-')) {
            const parsed = parseColorToken(token, 4);
            if (parsed) {
                state.gradViaColorId = COLOR_SLOTS[parsed.colorName];
                state.gradViaShade = parsed.shade;
                return true;
            }
        } else if (token.startsWith('bg-')) {
            const slashPos = token.indexOf('/');
            const alphaVal = slashPos !== -1 ? parseInt(token.substring(slashPos + 1), 10) : NaN;
            const parsed = parseColorToken(token, 3);
            if (parsed) {
                if (!isNaN(alphaVal) && alphaVal <= 20 && parsed.colorName === 'white') {
                    if (!state.bgColorId) {
                        state.bgColorId = COLOR_SLOTS.slate;
                        state.bgShade = 212;
                    }
                    return true;
                }
                state.bgColorId = COLOR_SLOTS[parsed.colorName];
                state.bgShade = parsed.shade;
                return true;
            }
        } else if (token.startsWith('text-')) {
            const parsed = parseColorToken(token, 5);
            if (parsed) {
                state.textColorId = COLOR_SLOTS[parsed.colorName];
                state.textShade = parsed.shade;
                return true;
            }
        }
        return false;
    }

    /**
     * R6 slot semantics: map a parametric color token to a single (slot, value)
     * hotpatch target inside register 0x2000. slot = (family << 5) | colorId.
     * @param {string} token
     * @returns {{ slot: number, value: number } | null}
     */
    static slotFor(token) {
        if (GRADIENT_DIRS[token] !== undefined) {
            return { slot: FAM_GRAD_DIR << 5, value: GRADIENT_DIRS[token] };
        }
        if (SEMANTIC_COLORS[token] !== undefined) {
            return { slot: (FAM_BG << 5) | SEMANTIC_COLORS[token], value: 128 };
        }
        if (!this.canHandle(token)) return null;

        let family = -1;
        let prefixLen = 0;
        if (token.startsWith('from-')) { family = FAM_FROM; prefixLen = 5; }
        else if (token.startsWith('to-')) { family = FAM_TO; prefixLen = 3; }
        else if (token.startsWith('via-')) { family = FAM_VIA; prefixLen = 4; }
        else if (token.startsWith('bg-')) { family = FAM_BG; prefixLen = 3; }
        else if (token.startsWith('text-')) { family = FAM_TEXT; prefixLen = 5; }
        else return null;

        const parsed = parseColorToken(token, prefixLen);
        if (!parsed) return null;
        return { slot: (family << 5) | COLOR_SLOTS[parsed.colorName], value: parsed.shade };
    }
}

module.exports = Bank00_Palette;
