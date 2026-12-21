/**
 * DolphinComponentPresets.js
 * Danphe-Native Pro — Desktop DolphinCSS Component & Motion Token Map
 *
 * Maps Desktop DolphinCSS structural tokens (forms, inputs, nav, tables,
 * modals, drawers, toasts, loaders, motion & hover) onto the 16-bit
 * register state (Zero JSON, Zero Regex, strictly <= 250 lines).
 */

'use strict';

// Color IDs match Bank00_Palette: 0=transparent, 1=slate, 16=blue, 24=white
// Position codes: 0=static, 1=relative, 2=absolute, 3=fixed
// Anim types match Bank11_Effects ANIMATION_MAP:
// 1=spin, 2=pulse, 3=bounce, 8=slide-up, 11=fade-in, 12=shake, 13=wiggle, 14=scale-in
const COMPONENT_TOKEN_MAP = {
    // ── Cards ──
    'card-click':           { cursor: true, durationMs: 150 },

    // ── Inputs & Form Controls ──
    'input':                { padY: 10, padX: 14, fontSizeSp: 14, borderWidth: 2, radius: 8, width: 65535, bgId: 24, bgShade: 24, textId: 1, textShade: 220 },
    'input-sm':             { padY: 6,  padX: 10, fontSizeSp: 12, radius: 6 },
    'input-md':             { padY: 10, padX: 14, fontSizeSp: 14, radius: 8 },
    'input-lg':             { padY: 14, padX: 18, fontSizeSp: 16, radius: 10 },
    'floatinglabel':        { position: 'relative', posCode: 1, width: 65535 },
    'floatinglabel-input':  { padY: 10, padX: 14, borderWidth: 1, radius: 12, width: 65535, minHeight: 56, durationMs: 300 },
    'floatinglabel-label':  { position: 'absolute', posCode: 2, left: 12, fontSizeSp: 16, padY: 2, padX: 6, radius: 4, durationMs: 300 },
    'standardlabel':        { position: 'relative', posCode: 1, width: 65535 },
    'standardlabel-input':  { width: 65535, borderWidth: 2, radius: 0, minHeight: 44, bgId: 0, durationMs: 200 },
    'standardlabel-label':  { fontSizeSp: 14, fontWeight: 600, marginBottom: 6 },
    'input-icon-left':      { position: 'relative', posCode: 1 },
    'input-icon-right':     { position: 'relative', posCode: 1 },
    'input-icon-both':      { position: 'relative', posCode: 1 },

    // ── Badges ──
    'badge-corner':         { position: 'absolute', posCode: 2, top: 0, right: 0 },

    // ── Modals & Drawers ──
    'modal':                { position: 'fixed', posCode: 3, top: 0, right: 0, bottom: 0, left: 0, dir: 1, justify: 2, items: 2, zIndex: 50 },
    'modal-backdrop':       { position: 'fixed', posCode: 3, top: 0, right: 0, bottom: 0, left: 0, opacity: 0.5, fxModeSoft: 1 },
    'modal-box':            { bgId: 24, bgShade: 24, radius: 16, padAll: 24, maxWidth: 512, width: 65535, elevation: 24 },
    'drawer':               { position: 'fixed', posCode: 3, zIndex: 50, durationMs: 300 },
    'drawer-content':       { height: 65535, bgId: 24, bgShade: 24, elevation: 20 },

    // ── Navigation System ──
    'nav-container':        { width: 65535, dir: 1, items: 2, justify: 3, padY: 12, padX: 16, bgId: 24, bgShade: 24, elevation: 4 },
    'nav-brand':            { fontSizeSp: 18, fontWeight: 700 },
    'nav-ul':               { dir: 1, gap: 16, items: 2 },
    'nav-ul-left':          { flex: 1, dir: 1, items: 2, gap: 16 },
    'nav-ul-right':         { dir: 1, items: 2, gap: 16 },
    'nav-li':               { position: 'relative', posCode: 1, cursor: true, durationMs: 200 },
    'nav-dropdown':         { position: 'absolute', posCode: 2, left: 0, marginTop: 4, bgId: 24, bgShade: 24, elevation: 12, radius: 8, minWidth: 128, zIndex: 50 },
    'nav-toggle':           { isHidden: 1, cursor: true, padAll: 8 },
    'nav-mobile':           { isHidden: 1, dir: 0, gap: 8, width: 65535 },
    'nav-search-container': { position: 'relative', posCode: 1, dir: 1, items: 2, width: 65535, maxWidth: 320 },
    'nav-search-input':     { width: 65535, padTop: 8, padBottom: 8, padRight: 16, padLeft: 36, radius: 255, borderWidth: 1 },
    'nav-search-icon':      { position: 'absolute', posCode: 2, left: 12, width: 18, height: 18, opacity: 0.6 },

    // ── Table System ──
    'table':                { width: 65535, bgId: 24, bgShade: 24, radius: 12, overflowCode: 1, elevation: 4, marginTop: 16, marginBottom: 16 },
    'table-striped':        { bgId: 1, bgShade: 15 },
    'table-hover':          { cursor: true, durationMs: 150 },
    'table-bordered':       { borderWidth: 1 },
    'table-compact':        { padY: 6, padX: 10, fontSizeSp: 13 },
    'sortable':             { position: 'relative', posCode: 1, cursor: true, padRight: 24 },
    'sort-indicator':       { position: 'absolute', posCode: 2, right: 8, fontSizeSp: 11, opacity: 0.6 },

    // ── Toast & Alerts ──
    'toast':                { dir: 1, items: 2, padY: 12, padX: 18, radius: 10, elevation: 12, fontSizeSp: 14, gap: 10, bgId: 24, bgShade: 24 },
    'toast-container':      { position: 'fixed', posCode: 3, bottom: 24, right: 24, dir: 0, gap: 12, zIndex: 50 },
    'alert':                { dir: 1, items: 2, padY: 14, padX: 20, radius: 10, fontSizeSp: 14, gap: 12, borderWidth: 1 },

    // ── Skeletons & Loaders ──
    'skeleton':             { animType: 2, radius: 8, bgId: 1, bgShade: 40 },
    'skeleton-text':        { height: 16, width: 65535, marginTop: 8, marginBottom: 8, radius: 4, animType: 2 },
    'skeleton-circle':      { radius: 255, animType: 2 },
    'loader':               { width: 24, height: 24, borderWidth: 3, radius: 255, animType: 1, durationMs: 1000 },
    'loading-spinner':      { width: 20, height: 20, borderWidth: 2, radius: 255, animType: 1, durationMs: 800 },
    'progress-bar':         { width: 65535, height: 8, radius: 255, overflowCode: 1, bgId: 1, bgShade: 30 },

    // ── Motion & Hover Utilities ──
    'motion':               { durationMs: 300 },
    'motion-fast':          { durationMs: 150 },
    'motion-slow':          { durationMs: 600 },
    'bounce':               { animType: 3, durationMs: 1000 },
    'hover-pulse':          { animType: 2, durationMs: 800 },
    'hover-wave':           { animType: 13, durationMs: 700 },
    'hover-bounce':         { animType: 3, durationMs: 500 },
    'hover-shake':          { animType: 12, durationMs: 500 },
    'hover-jelly':          { animType: 14, durationMs: 800 },
    'hover-glow':           { fxModeSoft: 2, animType: 2, durationMs: 1500 }
};

function applyPresetFields(p, state) {
    if (p.padAll !== undefined) {
        state.paddingTop = p.padAll; state.paddingRight = p.padAll;
        state.paddingBottom = p.padAll; state.paddingLeft = p.padAll;
    }
    if (p.padX !== undefined) { state.paddingLeft = p.padX; state.paddingRight = p.padX; }
    if (p.padY !== undefined) { state.paddingTop = p.padY; state.paddingBottom = p.padY; }
    if (p.padTop !== undefined) state.paddingTop = p.padTop;
    if (p.padRight !== undefined) state.paddingRight = p.padRight;
    if (p.padBottom !== undefined) state.paddingBottom = p.padBottom;
    if (p.padLeft !== undefined) state.paddingLeft = p.padLeft;
    if (p.marginTop !== undefined) state.marginTop = p.marginTop;
    if (p.marginBottom !== undefined) state.marginBottom = p.marginBottom;
    if (p.fontSizeSp !== undefined) state.fontSizeSp = p.fontSizeSp;
    if (p.fontWeight !== undefined) state.fontWeight = p.fontWeight;
    if (p.radius !== undefined && !state.radius) state.radius = p.radius;
    if (p.borderWidth !== undefined) state.borderWidth = p.borderWidth;
    if (p.width !== undefined) state.width = p.width;
    if (p.height !== undefined) state.height = p.height;
    if (p.minWidth !== undefined) state.minWidth = p.minWidth;
    if (p.maxWidth !== undefined) state.maxWidth = p.maxWidth;
    if (p.minHeight !== undefined) state.minHeight = p.minHeight;
    if (p.dir !== undefined) state.dir = p.dir;
    if (p.flex !== undefined) state.flex = p.flex;
    if (p.justify !== undefined) state.justify = p.justify;
    if (p.items !== undefined) state.items = p.items;
    if (p.gap !== undefined) { state.gap = p.gap; state.gapX = p.gap; state.gapY = p.gap; }
    if (p.elevation !== undefined) state.elevation = Math.max(state.elevation || 0, p.elevation);
    if (p.opacity !== undefined) state.opacity = p.opacity;
    if (p.overflowCode !== undefined) { state.overflowCode = p.overflowCode; state.overflow = 'hidden'; }
    if (p.bgId !== undefined) { state.bgColorId = p.bgId; if (p.bgShade !== undefined) state.bgShade = p.bgShade; }
    if (p.textId !== undefined) { state.textColorId = p.textId; if (p.textShade !== undefined) state.textShade = p.textShade; }
    if (p.position !== undefined) state.position = p.position;
    if (p.posCode !== undefined) state.posCode = p.posCode;
    if (p.top !== undefined) state.top = p.top;
    if (p.right !== undefined) state.right = p.right;
    if (p.bottom !== undefined) state.bottom = p.bottom;
    if (p.left !== undefined) state.left = p.left;
    if (p.zIndex !== undefined) state.zIndex = p.zIndex;
    if (p.isHidden !== undefined) state.isHidden = p.isHidden;
    if (p.cursor !== undefined) state.cursor = p.cursor;
    if (p.animType !== undefined) state.animType = p.animType;
    if (p.durationMs !== undefined) state.durationMs = p.durationMs;
    if (p.fxModeSoft !== undefined && !state.fxMode) state.fxMode = p.fxModeSoft;
}

module.exports = {
    COMPONENT_TOKEN_MAP,
    has(token) { return COMPONENT_TOKEN_MAP[token] !== undefined; },
    apply(token, state) {
        const p = COMPONENT_TOKEN_MAP[token];
        if (!p) return false;
        applyPresetFields(p, state);
        return true;
    }
};
