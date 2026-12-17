/**
 * InlineStyleMapper.js
 * Maps static CSS inline style props (background, backgroundColor, padding, fontSize)
 * to binary-encodable Tailwind tokens without hardcoding domain names or regexes.
 */

'use strict';

const PanelPropParser = require('./PanelPropParser');

const STYLE_HEX_TO_TW = {
    '#dc2626': 'bg-red-600', '#ef4444': 'bg-red-500', '#b91c1c': 'bg-red-700',
    '#ea580c': 'bg-orange-600', '#f97316': 'bg-orange-500',
    '#d97706': 'bg-amber-600', '#f59e0b': 'bg-amber-500',
    '#10b981': 'bg-emerald-500', '#059669': 'bg-emerald-600', '#047857': 'bg-emerald-700',
    '#22c55e': 'bg-green-500', '#16a34a': 'bg-green-600',
    '#38bdf8': 'bg-sky-400', '#0ea5e9': 'bg-sky-500', '#0284c7': 'bg-sky-600',
    '#06b6d4': 'bg-cyan-500', '#0e7490': 'bg-cyan-700', '#164e63': 'bg-cyan-900',
    '#3b82f6': 'bg-blue-500', '#2563eb': 'bg-blue-600',
    '#6366f1': 'bg-indigo-500', '#a855f7': 'bg-purple-500',
    '#64748b': 'bg-slate-500', '#475569': 'bg-slate-600', '#334155': 'bg-slate-700',
    '#1e293b': 'bg-slate-800', '#0f172a': 'bg-slate-900',
    '#000000': 'bg-black', '#ffffff': 'bg-white'
};

function resolveStyleHexBg(hexStr) {
    if (!hexStr || typeof hexStr !== 'string') return '';
    const clean = hexStr.trim().toLowerCase();
    if (STYLE_HEX_TO_TW[clean]) return STYLE_HEX_TO_TW[clean];
    if (clean.charAt(0) !== '#' || (clean.length !== 7 && clean.length !== 4)) return '';
    const full = clean.length === 4
        ? `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`
        : clean;
    const r = parseInt(full.slice(1, 3), 16);
    const g = parseInt(full.slice(3, 5), 16);
    const b = parseInt(full.slice(5, 7), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return '';
    let bestClass = '';
    let bestDist = Infinity;
    for (const [k, tw] of Object.entries(STYLE_HEX_TO_TW)) {
        const kr = parseInt(k.slice(1, 3), 16);
        const kg = parseInt(k.slice(3, 5), 16);
        const kb = parseInt(k.slice(5, 7), 16);
        const d = (r - kr) * (r - kr) + (g - kg) * (g - kg) + (b - kb) * (b - kb);
        if (d < bestDist) { bestDist = d; bestClass = tw; }
    }
    return bestClass;
}

function parsePxNumber(val) {
    if (typeof val === 'number' && !isNaN(val)) return Math.round(val);
    if (typeof val !== 'string') return null;
    const t = val.trim().toLowerCase();
    if (!t.endsWith('px')) {
        const n = parseFloat(t);
        return !isNaN(n) && String(n) === t ? Math.round(n) : null;
    }
    const n = parseFloat(t.slice(0, -2));
    return isNaN(n) ? null : Math.round(n);
}

function parseStyleObject(styleProp) {
    if (!styleProp) return null;
    if (typeof styleProp === 'object') return styleProp;
    if (typeof styleProp !== 'string') return null;
    const trimmed = styleProp.trim();
    if (trimmed.charAt(0) === '{') {
        try {
            const parsed = PanelPropParser.parseJsPropValue(trimmed);
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (_) {}
    }
    return null;
}

function extractInlineStyleTokens(styleProp) {
    const out = { bgToken: '', tokens: [], fontSizeToken: '' };
    const st = parseStyleObject(styleProp);
    if (!st) return out;

    const bg = resolveStyleHexBg(st.background || st.backgroundColor);
    if (bg) out.bgToken = bg;

    if (st.padding !== undefined) {
        const parts = String(st.padding).trim().split(' ').filter(Boolean);
        if (parts.length === 1) {
            const p = parsePxNumber(parts[0]);
            if (p !== null && p >= 0) out.tokens.push(`p-[${p}px]`);
        } else if (parts.length === 2) {
            const py = parsePxNumber(parts[0]);
            const px = parsePxNumber(parts[1]);
            if (py !== null && py >= 0) out.tokens.push(`py-[${py}px]`);
            if (px !== null && px >= 0) out.tokens.push(`px-[${px}px]`);
        } else if (parts.length === 4) {
            const pt = parsePxNumber(parts[0]);
            const pr = parsePxNumber(parts[1]);
            const pb = parsePxNumber(parts[2]);
            const pl = parsePxNumber(parts[3]);
            if (pt !== null) out.tokens.push(`pt-[${pt}px]`);
            if (pr !== null) out.tokens.push(`pr-[${pr}px]`);
            if (pb !== null) out.tokens.push(`pb-[${pb}px]`);
            if (pl !== null) out.tokens.push(`pl-[${pl}px]`);
        }
    }

    if (st.display !== undefined && String(st.display).trim().toLowerCase() === 'none') {
        out.tokens.push('hidden');
    }
    if (st.flexDirection !== undefined) {
        const fd = String(st.flexDirection).trim().toLowerCase();
        if (fd === 'row') out.tokens.push('flex-row');
        else if (fd === 'column' || fd === 'col') out.tokens.push('flex-col');
    }
    if (st.flexWrap !== undefined) {
        const fw = String(st.flexWrap).trim().toLowerCase();
        if (fw === 'wrap') out.tokens.push('flex-wrap');
        else if (fw === 'nowrap') out.tokens.push('flex-nowrap');
    }

    if (st.fontSize !== undefined) {
        const fs = parsePxNumber(st.fontSize);
        if (fs !== null && fs > 0) {
            out.fontSizeToken = `text-[${fs}px]`;
            out.tokens.push(out.fontSizeToken);
        }
    }

    return out;
}

module.exports = {
    resolveStyleHexBg,
    extractInlineStyleTokens
};
