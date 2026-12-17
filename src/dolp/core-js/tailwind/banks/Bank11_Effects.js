/**
 * Bank11_Effects.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Register 0x200B: REG_CSS_EFFECTS (Opacity, Shadow & Transforms)
 * Governs opacity-*, shadow-*, scale-*, rotate-*, duration-*.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const DolphinCssRegistry = require('../DolphinCssRegistry');

const BANK_ADDRESS = 0x200B;
const BANK_NAME = 'REG_CSS_EFFECTS';

const OPACITY_MAP = {
    'opacity-0':   { slot: 0, alpha: 0.0 },
    'opacity-10':  { slot: 1, alpha: 0.1 },
    'opacity-20':  { slot: 1, alpha: 0.2 },
    'opacity-25':  { slot: 2, alpha: 0.25 },
    'opacity-30':  { slot: 2, alpha: 0.3 },
    'opacity-40':  { slot: 3, alpha: 0.4 },
    'opacity-50':  { slot: 3, alpha: 0.5 },
    'opacity-60':  { slot: 4, alpha: 0.6 },
    'opacity-70':  { slot: 4, alpha: 0.7 },
    'opacity-75':  { slot: 4, alpha: 0.75 },
    'opacity-80':  { slot: 5, alpha: 0.8 },
    'opacity-90':  { slot: 5, alpha: 0.9 },
    'opacity-100': { slot: 5, alpha: 1.0 }
};

const SHADOW_MAP = {
    'shadow-none': { slot: 8, elevation: 0 },
    'shadow-sm':   { slot: 9, elevation: 2 },
    'shadow':      { slot: 10, elevation: 4 },
    'shadow-md':   { slot: 11, elevation: 8 },
    'shadow-lg':   { slot: 12, elevation: 16 },
    'shadow-xl':   { slot: 12, elevation: 20 },
    'shadow-2xl':  { slot: 13, elevation: 24 }
};

const TRANSITION_MAP = {
    'duration-75':  { slot: 16, ms: 75 },
    'duration-100': { slot: 16, ms: 100 },
    'duration-150': { slot: 17, ms: 150 },
    'duration-200': { slot: 17, ms: 200 },
    'duration-300': { slot: 18, ms: 300 },
    'duration-500': { slot: 19, ms: 500 },
    'duration-700': { slot: 20, ms: 700 },
    'duration-1000':{ slot: 21, ms: 1000 }
};

const TRANSFORM_MAP = {
    'scale-90':  { slot: 24, scale: 0.90 },
    'scale-95':  { slot: 24, scale: 0.95 },
    'scale-100': { slot: 25, scale: 1.00 },
    'scale-105': { slot: 26, scale: 1.05 },
    'scale-110': { slot: 26, scale: 1.10 },
    'rotate-45': { slot: 28, rotate: 45 },
    'rotate-90': { slot: 29, rotate: 90 },
    'rotate-180':{ slot: 30, rotate: 180 }
};

const ANIMATION_MAP = {
    'animate-none':        { slot: 32, type: 0 },
    'animate-spin':        { slot: 33, type: 1 },
    'animate-pulse':       { slot: 34, type: 2 },
    'animate-bounce':      { slot: 35, type: 3 },
    'animate-ping':        { slot: 36, type: 4 },
    'animate-ring':        { slot: 37, type: 5 },
    'animate-heartbeat':   { slot: 38, type: 6 },
    'animate-slide-right': { slot: 39, type: 7 },
    'animate-slide-up':    { slot: 40, type: 8 },
    'animate-slide-down':  { slot: 41, type: 9 },
    'animate-slide-left':  { slot: 42, type: 10 },
    'animate-fade-in':     { slot: 43, type: 11 },
    'animate-shake':       { slot: 44, type: 12 },
    'animate-wiggle':      { slot: 45, type: 13 },
    'animate-scale-in':    { slot: 46, type: 14 },
    'animate-scale-out':   { slot: 47, type: 15 },
    'animate-fade-out':    { slot: 55, type: 16 }
};

const Z_INDEX_MAP = {
    'z-0':    { slot: 48, z: 0 },
    'z-10':   { slot: 49, z: 10 },
    'z-20':   { slot: 50, z: 20 },
    'z-30':   { slot: 51, z: 30 },
    'z-40':   { slot: 52, z: 40 },
    'z-50':   { slot: 53, z: 50 },
    'z-auto': { slot: 54, z: 0 }
};

// DolphinCSS component variants (filled/outlined/sizes) + cursor/card/badge presets.
// Mapped onto existing 24-byte header fields; later utility tokens override.
const VARIANT_MAP = {
    'cursor-pointer': { cursor: true },
    'filled':         { borderWidth: 0, defaultPadY: 8, defaultPadX: 14, defaultRadius: 12 },
    'outlined':       { borderWidth: 1, defaultPadY: 8, defaultPadX: 14, defaultRadius: 12 },
    'xs':             { fontSizeSp: 11, padY: 4, padX: 8 },
    'sm':             { fontSizeSp: 13, padY: 6, padX: 10 },
    'md':             { fontSizeSp: 14, padY: 8, padX: 14 },
    'lg':             { fontSizeSp: 16, padY: 10, padX: 18 },
    'xl':             { fontSizeSp: 18, padY: 12, padX: 22 },
    'card':           { padAll: 16, radius: 12, borderWidth: 1 },
    'badge':          { padY: 2, padX: 8, radius: 255 }
};

// DolphinCSS visual effects: FX_MAP is delegated to DolphinCssRegistry for fxMode (0..14)
// and glow/glass/elevation parity, keeping backward compatibility when Bank11 is called standalone.
const FX_MAP = {
    'glass':     { elevation: 4, borderWidth: 1 },
    'glow':      { elevation: 16 },
    'fx-aqua':   { elevation: 10 },
    'fx-aurora': { elevation: 12 },
    'fx-crystal': { elevation: 10 },
    'fx-flare':  { elevation: 16 },
    'fx-glass':  { elevation: 4, borderWidth: 1 },
    'fx-holo':   { elevation: 12 },
    'fx-metal':  { elevation: 8, borderWidth: 1 },
    'fx-neon':   { elevation: 18 }
};

class Bank11_Effects {
    static get address() { return BANK_ADDRESS; }
    static get name() { return BANK_NAME; }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        return OPACITY_MAP[token] !== undefined ||
               SHADOW_MAP[token] !== undefined ||
               TRANSITION_MAP[token] !== undefined ||
               TRANSFORM_MAP[token] !== undefined ||
               ANIMATION_MAP[token] !== undefined ||
               Z_INDEX_MAP[token] !== undefined ||
               (token.startsWith('z-[') && token.endsWith(']')) ||
               VARIANT_MAP[token] !== undefined ||
               FX_MAP[token] !== undefined || token.startsWith('fx-') ||
               DolphinCssRegistry.getFxPreset(token) !== null;
    }

    static apply(token, state) {
        if (Z_INDEX_MAP[token]) {
            state.zIndex = Z_INDEX_MAP[token].z;
            state.zIndexSlot = Z_INDEX_MAP[token].slot;
            return true;
        }
        if (token.startsWith('z-[') && token.endsWith(']')) {
            const inner = token.substring(3, token.length - 1);
            const val = parseInt(inner, 10);
            if (!isNaN(val)) {
                state.zIndex = val;
                return true;
            }
        }
        if (ANIMATION_MAP[token]) {
            state.animType = ANIMATION_MAP[token].type;
            state.animSlot = ANIMATION_MAP[token].slot;
            return true;
        }
        if (OPACITY_MAP[token]) {
            state.opacity = OPACITY_MAP[token].alpha;
            state.opacitySlot = OPACITY_MAP[token].slot;
            return true;
        }
        if (SHADOW_MAP[token]) {
            state.elevation = SHADOW_MAP[token].elevation;
            state.shadowSlot = SHADOW_MAP[token].slot;
            return true;
        }
        if (TRANSITION_MAP[token]) {
            state.durationMs = TRANSITION_MAP[token].ms;
            state.durationSlot = TRANSITION_MAP[token].slot;
            return true;
        }
        if (TRANSFORM_MAP[token]) {
            if (TRANSFORM_MAP[token].scale !== undefined) {
                state.scale = TRANSFORM_MAP[token].scale;
            }
            if (TRANSFORM_MAP[token].rotate !== undefined) {
                state.rotate = TRANSFORM_MAP[token].rotate;
            }
            state.transformSlot = TRANSFORM_MAP[token].slot;
            return true;
        }
        if (FX_MAP[token] !== undefined || token.startsWith('fx-') || DolphinCssRegistry.getFxPreset(token)) {
            if (DolphinCssRegistry.apply(token, state)) return true;
            const fx = FX_MAP[token] || { elevation: 8 };
            if (fx.elevation !== undefined) state.elevation = fx.elevation;
            if (fx.borderWidth !== undefined) state.borderWidth = fx.borderWidth;
            return true;
        }
        if (VARIANT_MAP[token] !== undefined) {
            const v = VARIANT_MAP[token];
            if (v.padAll !== undefined) {
                state.paddingTop = v.padAll; state.paddingRight = v.padAll;
                state.paddingBottom = v.padAll; state.paddingLeft = v.padAll;
            }
            if (v.padX !== undefined) { state.paddingLeft = v.padX; state.paddingRight = v.padX; }
            if (v.padY !== undefined) { state.paddingTop = v.padY; state.paddingBottom = v.padY; }
            if (v.defaultPadX !== undefined && state.paddingLeft === 0 && state.paddingRight === 0) {
                state.paddingLeft = v.defaultPadX; state.paddingRight = v.defaultPadX;
            }
            if (v.defaultPadY !== undefined && state.paddingTop === 0 && state.paddingBottom === 0) {
                state.paddingTop = v.defaultPadY; state.paddingBottom = v.defaultPadY;
            }
            if (v.fontSizeSp !== undefined) state.fontSizeSp = v.fontSizeSp;
            if (v.borderWidth !== undefined) state.borderWidth = v.borderWidth;
            if (v.radius !== undefined) state.radius = v.radius;
            if (v.defaultRadius !== undefined && !state.radius) state.radius = v.defaultRadius;
            if (v.cursor !== undefined) state.cursorPointer = true;
            return true;
        }
        return false;
    }
}

module.exports = Bank11_Effects;
