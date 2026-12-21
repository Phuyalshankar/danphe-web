/**
 * DolphinCssRegistry.js
 * Danphe-Native Pro — Authentic DolphinCSS 2.0 Native Compiler Module
 *
 * Ports DolphinCSS layout shorthands, component variants, OKLCH/palette tokens,
 * Nepali Himalayan heritage themes, 0-255 parametric scales, and FX surfaces
 * (glass, glow, fx-neon..fx-aurora) directly onto the binary register state.
 *
 * Zero JSON, 100% Regex-Free, Product-Neutral. Kept strictly <= 400 lines.
 */

'use strict';

const Bank00_Palette = require('./banks/Bank00_Palette');
const DolphinComponentPresets = require('./DolphinComponentPresets');

// Encoded in upper nibble of meta tail byte 13: (fxMode << 4) | (gradDir & 0x0F)
const FX_MODE = {
    NONE:       0,
    GLASS:      1,
    GLOW:       2,
    FX_NEON:    3,
    FX_FLARE:   4,
    FX_AQUA:    5,
    FX_CRYSTAL: 6,
    FX_AURORA:  7,
    FX_HOLO:    8,
    FX_METAL:   9,
    FX_CYBER:   10,
    FX_NEBULA:  11,
    FX_RAINBOW: 12,
    FX_FLOAT:   13,
    KPI_CARD:   14
};

const FX_PRESETS = {
    'glass':           { fxMode: FX_MODE.GLASS,      elevation: 4,  borderWidth: 1, defaultRadius: 12 },
    'fx-glass':        { fxMode: FX_MODE.GLASS,      elevation: 4,  borderWidth: 1, defaultRadius: 12 },
    'glass-wave':      { fxMode: FX_MODE.GLASS,      elevation: 4,  borderWidth: 1, defaultRadius: 12 },
    'card-glass':      { fxMode: FX_MODE.GLASS,      elevation: 6,  borderWidth: 1, defaultRadius: 16, padAll: 16 },
    'glow':            { fxMode: FX_MODE.GLOW,       elevation: 16, isGlowMod: true },
    'btn-glow':        { fxMode: FX_MODE.GLOW,       elevation: 16, isGlowMod: true, padY: 8, padX: 14, defaultRadius: 12 },
    'card-glow':       { fxMode: FX_MODE.GLOW,       elevation: 16, borderWidth: 1, defaultRadius: 16, padAll: 16, isGlowMod: true },
    'glow-strong':     { fxMode: FX_MODE.GLOW,       elevation: 20, isGlowMod: true },
    'glow-subtle':     { fxMode: FX_MODE.GLOW,       elevation: 12, isGlowMod: true },
    'glow-pulse':      { fxMode: FX_MODE.GLOW,       elevation: 16, isGlowMod: true, animType: 2 },
    'glow-wave':       { fxMode: FX_MODE.GLOW,       elevation: 16, isGlowMod: true, animType: 2 },
    'fx-neon':         { fxMode: FX_MODE.FX_NEON,    elevation: 18, borderWidth: 1, defaultRadius: 12 },
    'neon-flow':       { fxMode: FX_MODE.FX_NEON,    elevation: 18, borderWidth: 1, defaultRadius: 12 },
    'fx-flare':        { fxMode: FX_MODE.FX_FLARE,   elevation: 16, borderWidth: 1, defaultRadius: 12 },
    'solar-flare':     { fxMode: FX_MODE.FX_FLARE,   elevation: 16, borderWidth: 1, defaultRadius: 12 },
    'fx-aqua':         { fxMode: FX_MODE.FX_AQUA,    elevation: 10, borderWidth: 1, defaultRadius: 12 },
    'aqua-depth':      { fxMode: FX_MODE.FX_AQUA,    elevation: 10, borderWidth: 1, defaultRadius: 12 },
    'fx-crystal':      { fxMode: FX_MODE.FX_CRYSTAL, elevation: 10, borderWidth: 1, defaultRadius: 12 },
    'crystal-glass':   { fxMode: FX_MODE.FX_CRYSTAL, elevation: 10, borderWidth: 1, defaultRadius: 12 },
    'fx-aurora':       { fxMode: FX_MODE.FX_AURORA,  elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'frosted-aurora':  { fxMode: FX_MODE.FX_AURORA,  elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'fx-holo':         { fxMode: FX_MODE.FX_HOLO,    elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'holo-matrix':     { fxMode: FX_MODE.FX_HOLO,    elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'fx-metal':        { fxMode: FX_MODE.FX_METAL,   elevation: 8,  borderWidth: 1, defaultRadius: 12 },
    'liquid-mercury':  { fxMode: FX_MODE.FX_METAL,   elevation: 8,  borderWidth: 1, defaultRadius: 12 },
    'fx-cyber':        { fxMode: FX_MODE.FX_CYBER,   elevation: 18, borderWidth: 1, defaultRadius: 12 },
    'cyber-neon':      { fxMode: FX_MODE.FX_CYBER,   elevation: 18, borderWidth: 1, defaultRadius: 12 },
    'fx-nebula':       { fxMode: FX_MODE.FX_NEBULA,  elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'galactic-nebula': { fxMode: FX_MODE.FX_NEBULA,  elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'fx-rainbow':      { fxMode: FX_MODE.FX_RAINBOW, elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'psychedelic-dream': { fxMode: FX_MODE.FX_RAINBOW, elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'fx-float':        { fxMode: FX_MODE.FX_FLOAT,   elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'quantum-float':   { fxMode: FX_MODE.FX_FLOAT,   elevation: 12, borderWidth: 1, defaultRadius: 12 },
    'card-hover':      { fxMode: FX_MODE.FX_FLOAT,   elevation: 8,  borderWidth: 1, defaultRadius: 16, padAll: 16 },
    'kpi-card':        { fxMode: FX_MODE.KPI_CARD,   elevation: 8,  borderWidth: 1, defaultRadius: 14, padAll: 16 }
};

// Himalayan & DolphinCSS heritage gradient themes (MainCss/premium-bg.css & titan-opcodes.js)
// Color IDs match Bank00_Palette COLOR_SLOTS & ProViewFactory.resolvePaletteColor
const HERITAGE_THEMES = {
    'bg-danphe':              { gradDir: 7, fromId: 12, fromShade: 128, toId: 19, toShade: 128, textId: 24, textShade: 24, fxMode: FX_MODE.FX_RAINBOW },
    'bg-danphe-glass':        { gradDir: 7, fromId: 12, fromShade: 128, toId: 19, toShade: 128, textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-laligurans':          { gradDir: 5, fromId: 22, fromShade: 175, toId: 21, toShade: 80,  textId: 24, textShade: 24 },
    'bg-laligurans-glass':    { gradDir: 5, fromId: 22, fromShade: 175, toId: 21, toShade: 80,  textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-sagarmatha':          { gradDir: 5, fromId: 1,  fromShade: 225, toId: 15, toShade: 120, textId: 24, textShade: 24 },
    'bg-sagarmatha-glass':    { gradDir: 5, fromId: 1,  fromShade: 225, toId: 15, toShade: 120, textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-tilicho':             { gradDir: 5, fromId: 13, fromShade: 210, toId: 13, toShade: 90,  textId: 24, textShade: 24 },
    'bg-tilicho-glass':       { gradDir: 5, fromId: 13, fromShade: 210, toId: 13, toShade: 90,  textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-munal':               { gradDir: 5, fromId: 19, fromShade: 215, toId: 8,  toShade: 128, textId: 24, textShade: 24 },
    'bg-munal-glass':         { gradDir: 5, fromId: 19, fromShade: 215, toId: 8,  toShade: 128, textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-mustang':             { gradDir: 5, fromId: 8,  fromShade: 220, toId: 7,  toShade: 135, textId: 24, textShade: 24 },
    'bg-mustang-glass':       { gradDir: 5, fromId: 8,  fromShade: 220, toId: 7,  toShade: 135, textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-machhapuchhre':       { gradDir: 5, fromId: 1,  fromShade: 235, toId: 1,  toShade: 70,  textId: 24, textShade: 24 },
    'bg-machhapuchhre-glass': { gradDir: 5, fromId: 1,  fromShade: 235, toId: 1,  toShade: 70,  textId: 24, textShade: 24, fxMode: FX_MODE.GLASS },
    'bg-lumbini':             { gradDir: 5, fromId: 9,  fromShade: 45,  toId: 24, toShade: 128, textId: 1,  textShade: 230 },
    'bg-lumbini-glass':       { gradDir: 5, fromId: 9,  fromShade: 45,  toId: 24, toShade: 128, textId: 1,  textShade: 230, fxMode: FX_MODE.GLASS },
    'bg-everest':             { gradDir: 3, fromId: 1,  fromShade: 235, toId: 15, toShade: 205, textId: 24, textShade: 24 },
    'bg-sagarmatha-photo':    { gradDir: 3, fromId: 1,  fromShade: 235, toId: 15, toShade: 205, textId: 24, textShade: 24 },
    'bg-light':               { gradDir: 5, fromId: 16, fromShade: 30,  toId: 1,  toShade: 24,  textId: 1,  textShade: 230 },
    'theme-light':            { gradDir: 5, fromId: 16, fromShade: 30,  toId: 1,  toShade: 24,  textId: 1,  textShade: 230 },
    'danphe-sunset':          { gradDir: 5, fromId: 7,  fromShade: 130, toId: 19, toShade: 185, textId: 24, textShade: 24 },
    'danphe-forest':          { gradDir: 5, fromId: 12, fromShade: 185, toId: 13, toShade: 120, textId: 24, textShade: 24 }
};

// Flex & Grid shorthands from DolphinCSS (src/ub.js & titan-opcodes.js)
const FLEX_COMBOS = {
    'flex-center':     { dir: 1, justify: 2, items: 2, gravity: 3 },
    'center':          { dir: 1, justify: 2, items: 2, gravity: 3 },
    'row-center':      { dir: 1, justify: 2, items: 2, gravity: 3 },
    'flex-row-center': { dir: 1, justify: 2, items: 2, gravity: 3 },
    'col-center':      { dir: 0, justify: 2, items: 2, gravity: 3 },
    'flex-left':       { dir: 1, justify: 0, items: 2, gravity: 2 },
    'left':            { dir: 1, justify: 0, items: 2, gravity: 2 },
    'flex-right':      { dir: 1, justify: 1, items: 2, gravity: 5 },
    'right':           { dir: 1, justify: 1, items: 2, gravity: 5 },
    'flex-between':    { dir: 1, justify: 3, items: 2, gravity: 9 },
    'flex-around':     { dir: 1, justify: 4, items: 2, gravity: 10 },
    'flex-evenly':     { dir: 1, justify: 5, items: 2, gravity: 11 },
    'flex-start':      { dir: 1, justify: 0, items: 0, gravity: 0 },
    'flex-end':        { dir: 1, justify: 1, items: 1, gravity: 5 },
    'flex-stretch':    { dir: 1, justify: 2, items: 3, gravity: 1 },
    'flexcol-center':  { dir: 0, justify: 2, items: 2, gravity: 3 },
    'flex-col-center': { dir: 0, justify: 2, items: 2, gravity: 3 },
    'flexcol-left':    { dir: 0, justify: 0, items: 0, gravity: 0 },
    'flex-col-left':   { dir: 0, justify: 0, items: 0, gravity: 0 },
    'flexcol-right':   { dir: 0, justify: 0, items: 1, gravity: 4 },
    'flex-col-right':  { dir: 0, justify: 0, items: 1, gravity: 4 },
    'flexcol-between': { dir: 0, justify: 3, items: 2, gravity: 6 },
    'flex-col-between':{ dir: 0, justify: 3, items: 2, gravity: 6 },
    'flexcol-start':   { dir: 0, justify: 0, items: 0, gravity: 0 },
    'flexcol-end':     { dir: 0, justify: 1, items: 1, gravity: 5 },
    'grid-center':     { dir: 1, justify: 2, items: 2, gravity: 3 },
    'grid-col-1':      { gridCols: 1, isGrid: true },
    'grid-col-2':      { gridCols: 2, isGrid: true },
    'grid-col-3':      { gridCols: 3, isGrid: true },
    'grid-col-4':      { gridCols: 4, isGrid: true }
};

// Component variant & motion presets from DolphinCSS (card.css, badge.css, motion.css, varient.css)
const COMPONENT_PRESETS = {
    'btn':           { padY: 8,  padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12 },
    'btn-sm':        { padY: 6,  padX: 12, fontSizeSp: 13, fontWeight: 700, radius: 10 },
    'btn-md':        { padY: 8,  padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12 },
    'btn-lg':        { padY: 12, padX: 22, fontSizeSp: 16, fontWeight: 700, radius: 14 },
    'btn-circle':    { padAll: 10, radius: 255 },
    'btn-primary':   { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 16, bgShade: 128, textId: 24, textShade: 24 },
    'btn-secondary': { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 1,  bgShade: 155, textId: 24, textShade: 24 },
    'btn-success':   { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 12, bgShade: 128, textId: 24, textShade: 24 },
    'btn-danger':    { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 6,  bgShade: 128, textId: 24, textShade: 24 },
    'btn-warning':   { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 8,  bgShade: 128, textId: 23, textShade: 230 },
    'btn-info':      { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, bgId: 15, bgShade: 128, textId: 24, textShade: 24 },
    'btn-outline':   { padY: 8, padX: 16, fontSizeSp: 14, fontWeight: 700, radius: 12, borderWidth: 1, bgId: 0 },
    'btn-ghost':     { padY: 8, padX: 14, fontSizeSp: 14, fontWeight: 600, radius: 12, borderWidth: 0, bgId: 0 },
    'card-outlined': { padAll: 16, radius: 16, borderWidth: 1, bgId: 0 },
    'circle':        { radius: 255 },
    'plain':         { borderWidth: 0 },
    'badge-sm':      { padY: 2, padX: 8,  fontSizeSp: 12, radius: 255 },
    'badge-md':      { padY: 4, padX: 12, fontSizeSp: 14, radius: 255 },
    'badge-lg':      { padY: 6, padX: 16, fontSizeSp: 16, radius: 255 },
    'float':         { animType: 3 },
    'pulse':         { animType: 2 },
    'shimmer':       { animType: 2 },
    'fade-in':            { animType: 11 },
    'animate-fade-in':    { animType: 11 },
    'slide-up':           { animType: 8 },
    'animate-slide-up':   { animType: 8 },
    'slide-down':         { animType: 9 },
    'animate-slide-down': { animType: 9 },
    'zoom-in':            { animType: 14 },
    'animate-zoom-in':    { animType: 14 },
    'neon-flicker':  { fxMode: FX_MODE.FX_NEON, animType: 2 },
    'spin-slow':     { animType: 1, durationMs: 2500 },
    // Valid web utility tokens acknowledged silently (zero 0xE001 noise)
    'transition':        { durationMs: 200 },
    'transition-all':    { durationMs: 300 },
    'transition-colors': { durationMs: 200 },
    'ease-out':          {},
    'ease-in-out':       {},
    'select-none':       {},
    'backdrop-blur-sm':  { fxModeSoft: FX_MODE.GLASS },
    'backdrop-blur-md':  { fxModeSoft: FX_MODE.GLASS },
    'backdrop-blur-lg':  { fxModeSoft: FX_MODE.GLASS },
    'backdrop-blur-xl':  { fxModeSoft: FX_MODE.GLASS }
};

// Parse `fn(number)` without regex, returns { name, val } or null
function parseFnCallToken(token) {
    const open = token.indexOf('(');
    if (open <= 0 || token.charCodeAt(token.length - 1) !== 41) return null; // ')'
    const name = token.substring(0, open);
    const numStr = token.substring(open + 1, token.length - 1).trim();
    const val = parseFloat(numStr);
    if (isNaN(val)) return null;
    return { name, val };
}

function parseAutoGridToken(token) {
    // e.g. `auto-grid-100-2` -> 2 cols, or `grid-4x4-2` -> 4 cols
    if (token.startsWith('auto-grid-')) {
        const parts = token.split('-');
        const cols = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(cols) && cols >= 1 && cols <= 12) return cols;
    }
    if (token.startsWith('grid-') && token.indexOf('x') !== -1) {
        const rest = token.substring(5);
        const xIdx = rest.indexOf('x');
        const cols = parseInt(rest.substring(0, xIdx), 10);
        if (!isNaN(cols) && cols >= 1 && cols <= 12) return cols;
    }
    return 0;
}

class DolphinCssRegistry {
    static get FX_MODE() { return FX_MODE; }

    static getFxPreset(token) {
        return FX_PRESETS[token] || null;
    }

    static getHeritageTheme(token) {
        return HERITAGE_THEMES[token] || null;
    }

    static canHandle(token) {
        if (!token || typeof token !== 'string') return false;
        if (FX_PRESETS[token] !== undefined) return true;
        if (HERITAGE_THEMES[token] !== undefined) return true;
        if (FLEX_COMBOS[token] !== undefined) return true;
        if (COMPONENT_PRESETS[token] !== undefined) return true;
        if (DolphinComponentPresets.has(token)) return true;
        if (token.startsWith('space-y-') || token.startsWith('space-x-')) return true;
        if (parseAutoGridToken(token) > 0) return true;
        const fn = parseFnCallToken(token);
        if (fn) {
            if (fn.name === 'p' || fn.name === 'px' || fn.name === 'py' || fn.name === 'pt' || fn.name === 'pb' || fn.name === 'pl' || fn.name === 'pr') return true;
            if (fn.name === 'm' || fn.name === 'mx' || fn.name === 'my' || fn.name === 'mt' || fn.name === 'mb' || fn.name === 'ml' || fn.name === 'mr') return true;
            if (fn.name === 'gap' || fn.name === 'rounded' || fn.name === 'border') return true;
            if (Bank00_Palette.colors[fn.name] !== undefined) return true;
        }
        return false;
    }

    static apply(token, state) {
        if (!token || typeof token !== 'string') return false;

        // 1. DolphinCSS FX Presets (glass, glow, fx-neon..fx-rainbow, kpi-card)
        const fx = FX_PRESETS[token];
        if (fx) {
            if (fx.isGlowMod) {
                if (!state.fxMode || state.fxMode === FX_MODE.NONE) {
                    state.fxMode = FX_MODE.GLOW;
                }
                state.elevation = Math.max(state.elevation || 0, fx.elevation || 16);
            } else {
                state.fxMode = fx.fxMode;
                if (fx.elevation !== undefined) state.elevation = Math.max(state.elevation || 0, fx.elevation);
            }
            if (fx.borderWidth !== undefined && !state.borderWidth) state.borderWidth = fx.borderWidth;
            if (fx.defaultRadius !== undefined && !state.radius) state.radius = fx.defaultRadius;
            if (fx.padAll !== undefined && state.paddingTop === 0 && state.paddingLeft === 0) {
                state.paddingTop = fx.padAll; state.paddingRight = fx.padAll;
                state.paddingBottom = fx.padAll; state.paddingLeft = fx.padAll;
            }
            if (fx.padX !== undefined && state.paddingLeft === 0) {
                state.paddingLeft = fx.padX; state.paddingRight = fx.padX;
            }
            if (fx.padY !== undefined && state.paddingTop === 0) {
                state.paddingTop = fx.padY; state.paddingBottom = fx.padY;
            }
            if (fx.animType !== undefined && !state.animType) state.animType = fx.animType;
            return true;
        }

        // 2. Himalayan & Heritage Themes (bg-danphe, bg-laligurans, bg-sagarmatha, etc.)
        const theme = HERITAGE_THEMES[token];
        if (theme) {
            state.gradDir = theme.gradDir;
            state.gradFromColorId = theme.fromId;
            state.gradFromShade = theme.fromShade;
            state.gradToColorId = theme.toId;
            state.gradToShade = theme.toShade;
            state.bgColorId = theme.fromId;
            state.bgShade = theme.fromShade;
            if (!state.textColorId) {
                state.textColorId = theme.textId;
                state.textShade = theme.textShade;
            }
            if (theme.fxMode && !state.fxMode) state.fxMode = theme.fxMode;
            return true;
        }

        // 3. Flex & Grid Combos
        const combo = FLEX_COMBOS[token];
        if (combo) {
            if (combo.dir !== undefined) state.dir = combo.dir;
            if (combo.justify !== undefined) state.justify = combo.justify;
            if (combo.items !== undefined) state.items = combo.items;
            if (combo.gravity !== undefined) state.gravity = combo.gravity;
            if (combo.gridCols !== undefined) state.gridCols = combo.gridCols;
            if (combo.isGrid) state.isGrid = true;
            return true;
        }

        // 4. Component & Motion Presets
        const preset = COMPONENT_PRESETS[token];
        if (preset) {
            if (preset.padAll !== undefined) {
                state.paddingTop = preset.padAll; state.paddingRight = preset.padAll;
                state.paddingBottom = preset.padAll; state.paddingLeft = preset.padAll;
            }
            if (preset.padX !== undefined) { state.paddingLeft = preset.padX; state.paddingRight = preset.padX; }
            if (preset.padY !== undefined) { state.paddingTop = preset.padY; state.paddingBottom = preset.padY; }
            if (preset.fontSizeSp !== undefined) state.fontSizeSp = preset.fontSizeSp;
            if (preset.fontWeight !== undefined) state.fontWeight = preset.fontWeight;
            if (preset.radius !== undefined && !state.radius) state.radius = preset.radius;
            if (preset.borderWidth !== undefined) state.borderWidth = preset.borderWidth;
            if (preset.bgId !== undefined) {
                state.bgColorId = preset.bgId;
                if (preset.bgShade !== undefined) state.bgShade = preset.bgShade;
            }
            if (preset.textId !== undefined) {
                state.textColorId = preset.textId;
                state.textShade = preset.textShade || 128;
            }
            if (preset.animType !== undefined) state.animType = preset.animType;
            if (preset.durationMs !== undefined && !state.durationMs) state.durationMs = preset.durationMs;
            if (preset.fxMode !== undefined && !state.fxMode) state.fxMode = preset.fxMode;
            if (preset.fxModeSoft !== undefined && !state.fxMode) state.fxMode = preset.fxModeSoft;
            return true;
        }

        // 4b. Desktop DolphinCSS Component & Motion Presets (forms, nav, table, modal, toast, loader)
        if (DolphinComponentPresets.apply(token, state)) return true;

        // 5. space-y-* / space-x-* child spacing mapped into gapY / gapX / gap
        if (token.startsWith('space-y-')) {
            const val = parseFloat(token.substring(8));
            if (!isNaN(val)) {
                const dpVal = Math.min(127, Math.max(0, Math.round(val * 4)));
                state.gapY = dpVal;
                if (state.dir === 0 && !state.gap) state.gap = dpVal;
                return true;
            }
        }
        if (token.startsWith('space-x-')) {
            const val = parseFloat(token.substring(8));
            if (!isNaN(val)) {
                const dpVal = Math.min(127, Math.max(0, Math.round(val * 4)));
                state.gapX = dpVal;
                if (state.dir === 1 && !state.gap) state.gap = dpVal;
                return true;
            }
        }

        // 6. Auto Grid (`auto-grid-100-2`, `grid-4x4-2`)
        const autoCols = parseAutoGridToken(token);
        if (autoCols > 0) {
            state.gridCols = autoCols;
            state.isGrid = true;
            return true;
        }

        // 7. Parametric `p(n)`, `gap(n)`, `rounded(n)`, `border(n)`, `blue(142)` (0-255 scale)
        const fn = parseFnCallToken(token);
        if (fn) {
            const pxVal = Math.min(255, Math.max(0, Math.round(fn.val * 4)));
            if (fn.name === 'p') {
                state.paddingTop = pxVal; state.paddingRight = pxVal;
                state.paddingBottom = pxVal; state.paddingLeft = pxVal;
                return true;
            }
            if (fn.name === 'px') { state.paddingLeft = pxVal; state.paddingRight = pxVal; return true; }
            if (fn.name === 'py') { state.paddingTop = pxVal; state.paddingBottom = pxVal; return true; }
            if (fn.name === 'pt') { state.paddingTop = pxVal; return true; }
            if (fn.name === 'pb') { state.paddingBottom = pxVal; return true; }
            if (fn.name === 'pl') { state.paddingLeft = pxVal; return true; }
            if (fn.name === 'pr') { state.paddingRight = pxVal; return true; }
            if (fn.name === 'm') {
                state.marginTop = pxVal; state.marginRight = pxVal;
                state.marginBottom = pxVal; state.marginLeft = pxVal;
                return true;
            }
            if (fn.name === 'mx') { state.marginLeft = pxVal; state.marginRight = pxVal; return true; }
            if (fn.name === 'my') { state.marginTop = pxVal; state.marginBottom = pxVal; return true; }
            if (fn.name === 'mt') { state.marginTop = pxVal; return true; }
            if (fn.name === 'mb') { state.marginBottom = pxVal; return true; }
            if (fn.name === 'ml') { state.marginLeft = pxVal; return true; }
            if (fn.name === 'mr') { state.marginRight = pxVal; return true; }
            if (fn.name === 'gap') {
                const g = Math.min(127, pxVal);
                state.gap = g; state.gapX = g; state.gapY = g;
                return true;
            }
            if (fn.name === 'rounded') { state.radius = pxVal; return true; }
            if (fn.name === 'border') { state.borderWidth = Math.min(8, Math.max(0, Math.round(fn.val))); return true; }
            if (Bank00_Palette.colors[fn.name] !== undefined) {
                state.bgColorId = Bank00_Palette.colors[fn.name];
                state.bgShade = Math.min(255, Math.max(0, Math.round(fn.val)));
                return true;
            }
        }

        return false;
    }
}

module.exports = DolphinCssRegistry;
