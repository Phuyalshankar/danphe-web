/**
 * PanelPropParser.js
 * Danphe-Native Pro
 *
 * 100% Zero-Regex, Zero-JSON recursive literal parser for JSX array/object props
 * (`nodes={[...]}`, `edges={[...]}`, `items={[...]}`, `columns={[...]}`, `data={[[...]]}`, etc.).
 * Converts raw JSX expression strings returned by TitanHtmlParser into JS arrays/objects/primitives
 * cleanly so TitanLogicCompiler.encodePanelMeta always emits canonical wire strings.
 * Strictly <= 250 lines.
 */

'use strict';

function skipWs(s, pos) {
    while (pos < s.length) {
        const c = s.charCodeAt(pos);
        if (c === 32 || c === 9 || c === 10 || c === 13) pos++;
        else break;
    }
    return pos;
}

function readString(s, pos) {
    const q = s.charCodeAt(pos);
    pos++;
    let out = '';
    while (pos < s.length) {
        const c = s.charCodeAt(pos);
        if (c === 92 && pos + 1 < s.length) { // '\'
            const esc = s[pos + 1];
            out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
            pos += 2;
            continue;
        }
        if (c === q) {
            pos++;
            break;
        }
        out += s[pos++];
    }
    return { val: out, pos };
}

function readIdent(s, pos) {
    const start = pos;
    while (pos < s.length) {
        const c = s.charCodeAt(pos);
        const ok = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) ||
            (c >= 48 && c <= 57) || c === 95 || c === 46 || c === 36;
        if (!ok) break;
        pos++;
    }
    return { val: s.slice(start, pos), pos };
}

function readNumber(s, pos) {
    const start = pos;
    if (s[pos] === '-') pos++;
    while (pos < s.length) {
        const c = s.charCodeAt(pos);
        if ((c >= 48 && c <= 57) || c === 46) pos++;
        else break;
    }
    const raw = s.slice(start, pos);
    const num = parseFloat(raw);
    return { val: isNaN(num) ? raw : num, pos };
}

function parseValue(s, pos, resolveSymbolFn) {
    pos = skipWs(s, pos);
    if (pos >= s.length) return { val: undefined, pos };
    const ch = s[pos];

    if (ch === '[') {
        pos++;
        const arr = [];
        while (pos < s.length) {
            pos = skipWs(s, pos);
            if (pos >= s.length || s[pos] === ']') {
                if (s[pos] === ']') pos++;
                break;
            }
            if (s[pos] === ',') { pos++; continue; }
            const r = parseValue(s, pos, resolveSymbolFn);
            arr.push(r.val);
            pos = skipWs(s, r.pos);
            if (s[pos] === ',') pos++;
        }
        return { val: arr, pos };
    }

    if (ch === '{') {
        pos++;
        const obj = {};
        while (pos < s.length) {
            pos = skipWs(s, pos);
            if (pos >= s.length || s[pos] === '}') {
                if (s[pos] === '}') pos++;
                break;
            }
            if (s[pos] === ',') { pos++; continue; }
            let key;
            if (s[pos] === '"' || s[pos] === "'") {
                const kr = readString(s, pos);
                key = kr.val;
                pos = kr.pos;
            } else {
                const kr = readIdent(s, pos);
                key = kr.val;
                pos = kr.pos;
            }
            pos = skipWs(s, pos);
            if (s[pos] === ':') {
                pos++;
                const vr = parseValue(s, pos, resolveSymbolFn);
                obj[key] = vr.val;
                pos = vr.pos;
            } else {
                // Shorthand `{ key }`
                obj[key] = resolveSymbolFn ? (resolveSymbolFn(key) || key) : key;
            }
            pos = skipWs(s, pos);
            if (s[pos] === ',') pos++;
        }
        return { val: obj, pos };
    }

    if (ch === '"' || ch === "'") {
        return readString(s, pos);
    }

    if ((ch >= '0' && ch <= '9') || (ch === '-' && pos + 1 < s.length && s[pos + 1] >= '0' && s[pos + 1] <= '9')) {
        return readNumber(s, pos);
    }

    const ir = readIdent(s, pos);
    if (ir.val === 'true') return { val: true, pos: ir.pos };
    if (ir.val === 'false') return { val: false, pos: ir.pos };
    if (ir.val === 'null') return { val: null, pos: ir.pos };
    if (ir.val === 'undefined') return { val: undefined, pos: ir.pos };
    if (resolveSymbolFn && ir.val) {
        const sym = resolveSymbolFn(ir.val);
        if (sym && sym.reg !== undefined) {
            return { val: `${sym.reg}:${sym.slot || 0}`, pos: ir.pos };
        }
    }
    return ir;
}

function parseJsPropValue(raw, resolveSymbolFn) {
    if (raw === undefined || raw === null || typeof raw !== 'string') return raw;
    const trimmed = raw.trim();
    if (trimmed.length === 0) return '';
    const first = trimmed[0];
    if (first === '[' || first === '{') {
        const res = parseValue(trimmed, 0, resolveSymbolFn);
        if (res && res.val !== undefined) return res.val;
    }
    if ((first === "'" || first === '"') && trimmed[trimmed.length - 1] === first && trimmed.length >= 2) {
        const res = readString(trimmed, 0);
        if (res.pos === trimmed.length) return res.val;
    }
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    return raw;
}

module.exports = { parseJsPropValue };
