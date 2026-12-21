/**
 * TitanLogicCompiler.js
 * Danphe-Native Pro
 *
 * 100% Zero-Regex, Zero-JSON Compiler-Level Register & Draw Bytecode Engine.
 * Compiles `logic(() => { ... })`, `onClick={() => { ... }}`, KPI math,
 * and `<draw-vm>` draw expressions into bytecode for `TitanLogicVM` (`1..29`)
 * and `NativeDrawBytecodeView` (`DRAW_* 1..11`).
 *
 * Strictly <= 650 lines.
 */

'use strict';

const { parseJsPropValue } = require('./PanelPropParser');

const OP = Object.freeze({
    PUSH_INT:   1,
    LOAD_REG:   2,
    STORE_REG:  3,
    ADD:        4,
    SUB:        5,
    MUL:        6,
    DIV:        7,
    MOD:        8,
    EQ:         9,
    NEQ:        10,
    LT:         11,
    LTE:        12,
    GT:         13,
    GTE:        14,
    AND:        15,
    OR:         16,
    NOT:        17,
    JZ:         18,
    JMP:        19,
    PUSH_FIXED: 20, // val * 1000
    LOAD_STR:   21, // reg, slot -> push len / populate lastStr
    STORE_STR:  22, // reg, slot, strIdx (-1 = lastStr)
    ARR_LEN:    23, // reg, slot -> push array length
    ARR_GET:    24, // pop idx; reg, slot -> push array[idx]
    CLAMP:      25, // pop max, min, val -> push clamp(val, min, max)
    SCALE:      26, // pop outMax, outMin, inMax, inMin, val -> linear scaled
    TRIG_SIN:   27, // pop deg -> push round(sin(deg) * 1000)
    FMT_NUM:    28, // pop val; decimals, reg, slot, unitIdx -> format to reg,slot & lastStr
    EMIT_TX:    29, // pop val; kind (0=tx,1=audio,2=nav), reg, slot
    ARR_NEW:    30, // reg, slot -> initialize empty array
    ARR_PUSH:   31, // pop val; reg, slot -> append val
    ARR_SET:    32, // pop val, idx; reg, slot -> array[idx] = val
    ARR_DEL:    33, // pop idx; reg, slot -> remove array[idx]
    ARR_CLEAR:  34  // reg, slot -> clear array
});

const DRAW_OP = Object.freeze({
    COLOR:      1,
    STROKE:     2,
    LINE:       3,
    RECT:       4,
    CIRCLE:     5,
    ARC:        6,
    PATH_BEGIN: 7,
    PATH_PT:    8,
    PATH_END:   9,
    TEXT:       10,
    BIND_REG:   11
});

const PANEL_OP = Object.freeze({
    GAUGE:         0x58,
    CHART:         0x59,
    DATA_TABLE:    0x5A,
    FLOW_GRAPH:    0x5B,
    METRIC_MATRIX: 0x5C,
    SCHEMA_FORM:   0x5D,
    DRAW_VM:       0x5E
});

function isIdentStart(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
}

function isIdentChar(c) {
    return isIdentStart(c) || (c >= '0' && c <= '9') || c === '.';
}

function isDigit(c) {
    return c >= '0' && c <= '9';
}

function isHexDigit(c) {
    return isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

function stripComments(src) {
    let out = '';
    let i = 0;
    const n = src.length;
    while (i < n) {
        const ch = src[i];
        if (ch === '"' || ch === "'") {
            const q = ch;
            out += src[i++];
            while (i < n) {
                if (src[i] === '\\' && i + 1 < n) {
                    out += src[i++];
                    out += src[i++];
                    continue;
                }
                const c2 = src[i++];
                out += c2;
                if (c2 === q) break;
            }
        } else if (ch === '/' && src[i + 1] === '/') {
            while (i < n && src[i] !== '\n') i++;
        } else if (ch === '/' && src[i + 1] === '*') {
            i += 2;
            while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i += 2;
        } else {
            out += src[i++];
        }
    }
    return out;
}

function tokenize(src) {
    const tokens = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
        const c = src[i];
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
        if (c === '/' && src[i + 1] === '/') {
            while (i < n && src[i] !== '\n') i++;
            continue;
        }
        if (c === '"' || c === "'") {
            const quote = c;
            i++;
            let s = '';
            while (i < n) {
                if (src[i] === '\\' && i + 1 < n) {
                    const esc = src[i + 1];
                    s += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
                    i += 2;
                    continue;
                }
                if (src[i] === quote) { i++; break; }
                s += src[i++];
            }
            tokens.push({ t: 'str', v: s });
            continue;
        }
        const three = src.slice(i, i + 3);
        if (three === '===' || three === '!==') {
            tokens.push({ t: 'op', v: three === '===' ? '==' : '!=' });
            i += 3;
            continue;
        }
        const two = src.slice(i, i + 2);
        if (two === '==' || two === '!=' || two === '<=' || two === '>=' ||
            two === '&&' || two === '||' || two === '+=' || two === '-=' ||
            two === '++' || two === '--') {
            tokens.push({ t: 'op', v: two });
            i += 2;
            continue;
        }
        if ('+-*/%<>=!(){};,?:'.includes(c)) {
            tokens.push({ t: 'op', v: c });
            i++;
            continue;
        }
        if (isDigit(c)) {
            const start = i;
            if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
                i += 2;
                while (i < n && isHexDigit(src[i])) i++;
                tokens.push({ t: 'num', v: parseInt(src.slice(start, i), 16) | 0, fixed: false });
            } else {
                while (i < n && isDigit(src[i])) i++;
                if (src[i] === '.' && isDigit(src[i + 1])) {
                    i++;
                    while (i < n && isDigit(src[i])) i++;
                    tokens.push({ t: 'num', v: Math.round(parseFloat(src.slice(start, i)) * 1000) | 0, fixed: true });
                } else {
                    tokens.push({ t: 'num', v: parseInt(src.slice(start, i), 10) | 0, fixed: false });
                }
            }
            continue;
        }
        if (isIdentStart(c)) {
            const start = i;
            while (i < n && isIdentChar(src[i])) i++;
            const word = src.slice(start, i);
            if (word === 'if' || word === 'else' || word === 'return') tokens.push({ t: 'kw', v: word });
            else if (word === 'true') tokens.push({ t: 'num', v: 1, fixed: false });
            else if (word === 'false') tokens.push({ t: 'num', v: 0, fixed: false });
            else if (word === 'const' || word === 'let' || word === 'var') tokens.push({ t: 'kw', v: 'decl' });
            else tokens.push({ t: 'id', v: word });
            continue;
        }
        i++;
    }
    return tokens;
}

class LogicParser {
    constructor(tokens, resolveSymbolFn) {
        this.tokens = tokens;
        this.pos = 0;
        this.ops = [];
        this.deps = [];
        this.depSet = new Set();
        this.writtenSet = new Set();
        this.strings = [];
        this.strIndexMap = new Map();
        this.locals = Object.create(null);
        this.localNext = 0;
        this.resolveSymbol = resolveSymbolFn || (() => null);
    }

    peek(offset = 0) { return this.tokens[this.pos + offset] || null; }
    next() { return this.tokens[this.pos++] || null; }
    match(type, val) {
        const tok = this.peek();
        if (tok && tok.t === type && (val === undefined || tok.v === val)) {
            this.pos++;
            return true;
        }
        return false;
    }

    internString(s) {
        const clean = String(s === undefined || s === null ? '' : s);
        if (this.strIndexMap.has(clean)) return this.strIndexMap.get(clean);
        const idx = this.strings.length;
        this.strings.push(clean);
        this.strIndexMap.set(clean, idx);
        return idx;
    }

    resolveRegRef(ident) {
        if (this.locals[ident]) return this.locals[ident];
        const sym = this.resolveSymbol(ident);
        if (!sym || !sym.reg) throw new Error(`TitanLogicCompiler: unknown register symbol "${ident}"`);
        return { reg: sym.reg | 0, slot: (sym.slot || 0) | 0 };
    }

    allocLocal(name) {
        if (!this.locals[name]) {
            this.locals[name] = { reg: 0xFE00, slot: this.localNext++, isLocal: true };
        }
        return this.locals[name];
    }

    parseRegArg() {
        const tok = this.peek();
        if (!tok) return { reg: 0, slot: 0 };
        if (tok.t === 'id') { this.next(); return this.resolveRegRef(tok.v); }
        if (tok.t === 'num') {
            this.next();
            let slot = 0;
            if (this.match('op', ',')) {
                const slotTok = this.peek();
                if (slotTok && slotTok.t === 'num') { this.next(); slot = slotTok.v | 0; }
            }
            return { reg: tok.v | 0, slot };
        }
        return { reg: 0, slot: 0 };
    }

    recordRead(ref) {
        if (ref.isLocal || ref.reg === 0xFE00) return;
        const key = `${ref.reg}.${ref.slot}`;
        if (!this.writtenSet.has(key) && !this.depSet.has(key)) {
            this.depSet.add(key);
            this.deps.push(key);
        }
    }

    parseProgram() { while (this.peek()) this.parseStmt(); }
    parseBlock() {
        if (this.match('op', '{')) {
            while (this.peek() && !(this.peek().t === 'op' && this.peek().v === '}')) this.parseStmt();
            this.match('op', '}');
        } else {
            this.parseStmt();
        }
    }

    parseStmt() {
        if (this.match('op', ';')) return;
        if (this.match('kw', 'decl')) {
            const nameTok = this.peek();
            if (nameTok && nameTok.t === 'id') {
                this.next();
                const ref = this.allocLocal(nameTok.v);
                if (this.match('op', '=')) {
                    this.parseTernary();
                    this.ops.push(OP.STORE_REG, ref.reg, ref.slot);
                }
            }
            this.match('op', ';');
            return;
        }
        if (this.match('kw', 'return')) { this.parseTernary(); this.match('op', ';'); return; }
        if (this.match('kw', 'if')) {
            this.match('op', '('); this.parseTernary(); this.match('op', ')');
            this.ops.push(OP.JZ, 0);
            const jzIdx = this.ops.length - 1;
            this.parseBlock();
            if (this.match('kw', 'else')) {
                this.ops.push(OP.JMP, 0);
                const jmpIdx = this.ops.length - 1;
                this.ops[jzIdx] = this.ops.length;
                this.parseBlock();
                this.ops[jmpIdx] = this.ops.length;
            } else {
                this.ops[jzIdx] = this.ops.length;
            }
            return;
        }
        const tok = this.peek();
        if (tok && tok.t === 'id') {
            if (this.peek(1) && this.peek(1).t === 'op' && this.peek(1).v === '(') {
                this.parseBuiltinCall();
                this.match('op', ';');
                return;
            }
            this.next();
            const ref = this.resolveRegRef(tok.v);
            const refKey = `${ref.reg}.${ref.slot}`;
            if (this.match('op', '=')) {
                const st = this.peek();
                if (st && st.t === 'str') {
                    this.next();
                    this.ops.push(OP.STORE_STR, ref.reg, ref.slot, this.internString(st.v));
                    this.writtenSet.add(refKey);
                } else {
                    this.parseTernary();
                    this.ops.push(OP.STORE_REG, ref.reg, ref.slot);
                    this.writtenSet.add(refKey);
                }
            } else if (this.match('op', '+=')) {
                this.recordRead(ref); this.ops.push(OP.LOAD_REG, ref.reg, ref.slot); this.parseTernary();
                this.ops.push(OP.ADD, OP.STORE_REG, ref.reg, ref.slot); this.writtenSet.add(refKey);
            } else if (this.match('op', '-=')) {
                this.recordRead(ref); this.ops.push(OP.LOAD_REG, ref.reg, ref.slot); this.parseTernary();
                this.ops.push(OP.SUB, OP.STORE_REG, ref.reg, ref.slot); this.writtenSet.add(refKey);
            } else if (this.match('op', '++')) {
                this.recordRead(ref); this.ops.push(OP.LOAD_REG, ref.reg, ref.slot, OP.PUSH_INT, 1, OP.ADD, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            } else if (this.match('op', '--')) {
                this.recordRead(ref); this.ops.push(OP.LOAD_REG, ref.reg, ref.slot, OP.PUSH_INT, 1, OP.SUB, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            }
            this.match('op', ';');
            return;
        }
        this.next();
    }

    parseBuiltinCall() {
        const fnName = (this.next() || {}).v || '';
        this.match('op', '(');
        if (fnName === 'clamp') {
            this.parseTernary(); this.match('op', ','); this.parseTernary(); this.match('op', ','); this.parseTernary(); this.match('op', ')');
            this.ops.push(OP.CLAMP); return;
        }
        if (fnName === 'scale') {
            for (let k = 0; k < 5; k++) { if (k > 0) this.match('op', ','); this.parseTernary(); }
            this.match('op', ')'); this.ops.push(OP.SCALE); return;
        }
        if (fnName === 'sin' || fnName === 'sinDeg' || fnName === 'Math.sin') {
            this.parseTernary(); this.match('op', ')'); this.ops.push(OP.TRIG_SIN); return;
        }
        if (fnName === 'arrLen') {
            const ref = this.parseRegArg(); this.match('op', ')');
            this.recordRead(ref); this.ops.push(OP.ARR_LEN, ref.reg, ref.slot); return;
        }
        if (fnName === 'arrGet') {
            const ref = this.parseRegArg(); this.match('op', ','); this.parseTernary(); this.match('op', ')');
            this.recordRead(ref); this.ops.push(OP.ARR_GET, ref.reg, ref.slot); return;
        }
        if (fnName === 'loadStr') {
            const ref = this.parseRegArg(); this.match('op', ')');
            this.recordRead(ref); this.ops.push(OP.LOAD_STR, ref.reg, ref.slot); return;
        }
        if (fnName === 'storeStr') {
            const ref = this.parseRegArg(); this.match('op', ',');
            let sIdx = -1; const st = this.peek();
            if (st && st.t === 'str') { this.next(); sIdx = this.internString(st.v); }
            this.match('op', ')'); this.ops.push(OP.STORE_STR, ref.reg, ref.slot, sIdx);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`); return;
        }
        if (fnName === 'fmtNum') {
            const ref = this.parseRegArg(); this.match('op', ','); this.parseTernary();
            let dec = 0; let uIdx = -1;
            if (this.match('op', ',') && this.peek() && this.peek().t === 'num') dec = this.next().v | 0;
            if (this.match('op', ',') && this.peek() && this.peek().t === 'str') uIdx = this.internString(this.next().v);
            this.match('op', ')'); this.ops.push(OP.FMT_NUM, dec, ref.reg, ref.slot, uIdx);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`); return;
        }
        if (fnName === 'emitTx' || fnName === 'emitAudio' || fnName === 'emitNav') {
            const kind = fnName === 'emitAudio' ? 1 : (fnName === 'emitNav' ? 2 : 0);
            const ref = this.parseRegArg();
            if (this.match('op', ',')) {
                const st = this.peek();
                if (st && st.t === 'str') {
                    this.next();
                    const sIdx = this.internString(st.v);
                    this.ops.push(OP.STORE_STR, ref.reg, ref.slot, sIdx, OP.PUSH_INT, sIdx);
                } else {
                    this.parseTernary();
                }
            } else { this.ops.push(OP.PUSH_INT, 1); }
            this.match('op', ')'); this.ops.push(OP.EMIT_TX, kind, ref.reg, ref.slot);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`); return;
        }
        while (this.peek() && !(this.peek().t === 'op' && this.peek().v === ')')) this.next();
        this.match('op', ')');
    }

    parseTernary() {
        this.parseOr();
        if (this.match('op', '?')) {
            this.ops.push(OP.JZ, 0); const jzIdx = this.ops.length - 1;
            this.parseTernary(); this.match('op', ':');
            this.ops.push(OP.JMP, 0); const jmpIdx = this.ops.length - 1;
            this.ops[jzIdx] = this.ops.length;
            this.parseTernary();
            this.ops[jmpIdx] = this.ops.length;
        }
    }
    parseOr() { this.parseAnd(); while (this.match('op', '||')) { this.parseAnd(); this.ops.push(OP.OR); } }
    parseAnd() { this.parseEquality(); while (this.match('op', '&&')) { this.parseEquality(); this.ops.push(OP.AND); } }
    parseEquality() {
        this.parseCompare();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '==' || this.peek().v === '!=')) {
            const op = this.next().v; this.parseCompare(); this.ops.push(op === '==' ? OP.EQ : OP.NEQ);
        }
    }
    parseCompare() {
        this.parseAddSub();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '<' || this.peek().v === '<=' || this.peek().v === '>' || this.peek().v === '>=')) {
            const op = this.next().v; this.parseAddSub();
            this.ops.push(op === '<' ? OP.LT : op === '<=' ? OP.LTE : op === '>' ? OP.GT : OP.GTE);
        }
    }
    parseAddSub() {
        this.parseMulDiv();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '+' || this.peek().v === '-')) {
            const op = this.next().v; this.parseMulDiv(); this.ops.push(op === '+' ? OP.ADD : OP.SUB);
        }
    }
    parseMulDiv() {
        this.parseUnary();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '*' || this.peek().v === '/' || this.peek().v === '%')) {
            const op = this.next().v; this.parseUnary(); this.ops.push(op === '*' ? OP.MUL : op === '/' ? OP.DIV : OP.MOD);
        }
    }
    parseUnary() {
        if (this.match('op', '!')) { this.parseUnary(); this.ops.push(OP.NOT); return; }
        if (this.match('op', '-')) { this.ops.push(OP.PUSH_INT, 0); this.parseUnary(); this.ops.push(OP.SUB); return; }
        this.parsePrimary();
    }
    parsePrimary() {
        if (this.match('op', '(')) { this.parseTernary(); this.match('op', ')'); return; }
        const tok = this.peek();
        if (!tok) return;
        if (tok.t === 'num') { this.next(); this.ops.push(tok.fixed ? OP.PUSH_FIXED : OP.PUSH_INT, tok.v); return; }
        if (tok.t === 'id') {
            if (this.peek(1) && this.peek(1).t === 'op' && this.peek(1).v === '(') { this.parseBuiltinCall(); return; }
            this.next();
            const ref = this.resolveRegRef(tok.v);
            this.recordRead(ref);
            this.ops.push(OP.LOAD_REG, ref.reg, ref.slot);
        }
    }
}

function encodeStringTable(strings) {
    if (!strings || strings.length === 0) return '';
    return strings.map((s) => String(s).split('\x1f').join(' ').split('|').join('\\x7c')).join('\x1f');
}

function compileBody(bodySrc, resolveSymbolFn) {
    const tokens = tokenize(stripComments(String(bodySrc || '')));
    const parser = new LogicParser(tokens, resolveSymbolFn);
    parser.parseProgram();
    const opsStr = parser.ops.join(',');
    const depsStr = parser.deps.join(',');
    const strTail = parser.strings.length > 0 ? `|strs:${encodeStringTable(parser.strings)}` : '';
    return {
        deps: parser.deps,
        ops: parser.ops,
        strings: parser.strings,
        logicAction: `logic:${depsStr}|${opsStr}${strTail}`,
        calcAction: `calc:${opsStr}${strTail}`
    };
}

function compileDrawBody(drawSrc, resolveSymbolFn, viewBox = '1000x400') {
    const ops = [];
    const strings = [];
    const deps = [];
    const depSet = new Set();
    const addStr = (s) => {
        const c = String(s === undefined || s === null ? '' : s);
        const idx = strings.indexOf(c);
        if (idx >= 0) return idx;
        strings.push(c);
        return strings.length - 1;
    };
    const tokens = tokenize(stripComments(String(drawSrc || '')));
    let pos = 0;
    const peek = () => tokens[pos] || null;
    const next = () => tokens[pos++] || null;
    const parseNumArg = () => {
        if (peek() && peek().t === 'op' && peek().v === '-') { next(); const t = next(); return t ? -t.v : 0; }
        const t = next(); return t ? t.v : 0;
    };
    const parseCallArgs = () => {
        const args = [];
        if (peek() && peek().t === 'op' && peek().v === '(') next();
        while (peek() && !(peek().t === 'op' && peek().v === ')')) {
            const t = peek();
            if (t.t === 'op' && t.v === ',') { next(); continue; }
            if (t.t === 'str') { next(); args.push({ t: 'str', v: t.v }); }
            else if (t.t === 'id' && resolveSymbolFn && resolveSymbolFn(t.v)) { next(); args.push({ t: 'sym', v: resolveSymbolFn(t.v) }); }
            else args.push({ t: 'num', v: parseNumArg() });
        }
        if (peek() && peek().t === 'op' && peek().v === ')') next();
        return args;
    };
    const numAt = (args, idx, def = 0) => (args[idx] && args[idx].t === 'num') ? args[idx].v : def;
    while (pos < tokens.length) {
        const t = next();
        if (!t || t.t !== 'id' || !(peek() && peek().t === 'op' && peek().v === '(')) continue;
        const fn = t.v.toLowerCase();
        const a = parseCallArgs();
        if (fn === 'color') ops.push(DRAW_OP.COLOR, numAt(a, 0, -1));
        else if (fn === 'stroke') ops.push(DRAW_OP.STROKE, (numAt(a, 0, 2) * 10), numAt(a, 1, 1));
        else if (fn === 'line') ops.push(DRAW_OP.LINE, numAt(a, 0), numAt(a, 1), numAt(a, 2), numAt(a, 3));
        else if (fn === 'rect') ops.push(DRAW_OP.RECT, numAt(a, 0), numAt(a, 1), numAt(a, 2), numAt(a, 3), numAt(a, 4, 0));
        else if (fn === 'circle') ops.push(DRAW_OP.CIRCLE, numAt(a, 0), numAt(a, 1), numAt(a, 2, 10));
        else if (fn === 'arc') ops.push(DRAW_OP.ARC, numAt(a, 0), numAt(a, 1), numAt(a, 2), numAt(a, 3), numAt(a, 4), numAt(a, 5, 180), numAt(a, 6, 0));
        else if (fn === 'pathbegin' || fn === 'beginpath') ops.push(DRAW_OP.PATH_BEGIN);
        else if (fn === 'moveto') ops.push(DRAW_OP.PATH_PT, 0, numAt(a, 0), numAt(a, 1));
        else if (fn === 'lineto') ops.push(DRAW_OP.PATH_PT, 1, numAt(a, 0), numAt(a, 1));
        else if (fn === 'pathpt') ops.push(DRAW_OP.PATH_PT, numAt(a, 0), numAt(a, 1), numAt(a, 2));
        else if (fn === 'pathend' || fn === 'closepath') ops.push(DRAW_OP.PATH_END, fn === 'closepath' ? 1 : numAt(a, 0, 0));
        else if (fn === 'text') ops.push(DRAW_OP.TEXT, numAt(a, 0), numAt(a, 1), numAt(a, 2, 14), numAt(a, 3, 0), (a[4] && a[4].t === 'str') ? addStr(a[4].v) : numAt(a, 4, 0));
        else if (fn === 'bindreg') {
            const isSym = a[0] && a[0].t === 'sym';
            const reg = isSym ? (a[0].v.reg | 0) : numAt(a, 0);
            const slot = isSym ? ((a[0].v.slot || 0) | 0) : numAt(a, 1);
            const off = isSym ? 1 : 2;
            ops.push(DRAW_OP.BIND_REG, reg, slot, numAt(a, off, 1), numAt(a, off + 1, 0), numAt(a, off + 2, 100), numAt(a, off + 3, 0), numAt(a, off + 4, 180));
            const k = `${reg}.${slot}`;
            if (!depSet.has(k)) { depSet.add(k); deps.push(k); }
        }
    }
    const strTail = strings.length > 0 ? `|strs:${encodeStringTable(strings)}` : '';
    return { viewBox: String(viewBox || '1000x400'), deps, ops, strings, spec: `draw:${viewBox}|${ops.join(',')}${strTail}` };
}

function escapeMetaVal(v) {
    return String(v === undefined || v === null ? '' : v).split('%').join('%25').split(';').join('%3B').split('=').join('%3D');
}
function unescapeMetaVal(v) {
    return String(v === undefined || v === null ? '' : v).split('%3D').join('=').split('%3B').join(';').split('%25').join('%');
}
function encodeSpecKv(entries) {
    const out = [];
    for (const [k, v] of entries) if (v !== undefined && v !== null && String(v) !== '') out.push(`${k}=${escapeMetaVal(v)}`);
    return out.join(';');
}
function decodeMetaSpec(spec) {
    const out = {};
    if (!spec || typeof spec !== 'string') return out;
    for (const part of spec.split(';')) {
        const eq = part.indexOf('=');
        if (eq > 0) out[part.slice(0, eq)] = unescapeMetaVal(part.slice(eq + 1));
    }
    return out;
}
function serializeListProp(val, keys, resolveSymbolFn) {
    val = parseJsPropValue(val, resolveSymbolFn);
    if (typeof val === 'string') return val;
    if (!Array.isArray(val)) return '';
    return val.map((item) => typeof item !== 'object' || !item ? String(item || '') :
        keys.map((k) => {
            let v = item[k];
            if (v !== undefined && v !== null && typeof v === 'string' && (k === 'rx' || k === 'tx') && resolveSymbolFn) {
                const sym = resolveSymbolFn(v);
                if (sym && sym.reg !== undefined) return `${sym.reg}:${sym.slot || 0}`;
            }
            return v === undefined || v === null ? '' : String(v).split('|').join('/').split(',').join(' ');
        }).join(':')
    ).join(',');
}

function encodePanelMeta(opcode, props = {}, resolveSymbolFn) {
    const p = props || {};
    const parsedTh = parseJsPropValue(p.thresholds, resolveSymbolFn);
    const parsedLim = parseJsPropValue(p.limits, resolveSymbolFn);
    const parsedXl = parseJsPropValue(p.xLabels, resolveSymbolFn);
    const parsedModes = parseJsPropValue(p.modes, resolveSymbolFn);
    const parsedData = parseJsPropValue(p.data, resolveSymbolFn);
    switch (opcode) {
        case PANEL_OP.GAUGE:
            return encodeSpecKv([['v', p.variant || 'semi'], ['min', p.min !== undefined ? p.min : 0], ['max', p.max !== undefined ? p.max : 100], ['tgt', p.target], ['u', p.unit || ''], ['th', typeof parsedTh === 'string' ? parsedTh : serializeListProp(parsedTh, ['value', 'color', 'label'], resolveSymbolFn)], ['lbl', p.label || p.title || ''], ['sub', p.subtitle || p.caption || ''], ['val', p.value !== undefined ? p.value : 0]]);
        case PANEL_OP.CHART:
            return encodeSpecKv([['type', p.type || 'line'], ['u', p.unit || ''], ['minY', p.min], ['maxY', p.max], ['lim', typeof parsedLim === 'string' ? parsedLim : serializeListProp(parsedLim, ['value', 'label', 'color'], resolveSymbolFn)], ['ch', serializeListProp(p.channels, ['key', 'label', 'color', 'rx', 'slot', 'value'], resolveSymbolFn)], ['xl', Array.isArray(parsedXl) ? parsedXl.join(',') : (parsedXl || '')], ['modes', Array.isArray(parsedModes) ? parsedModes.join(',') : (parsedModes || '')], ['lbl', p.label || p.title || ''], ['data', Array.isArray(parsedData) ? (Array.isArray(parsedData[0]) ? parsedData.map(a => Array.isArray(a) ? a.join(',') : String(a)).join('|') : parsedData.join(',')) : (parsedData || '')]]);
        case PANEL_OP.DATA_TABLE: {
            let parsedCols = parseJsPropValue(p.columns, resolveSymbolFn);
            const parsedRows = parseJsPropValue(p.rows, resolveSymbolFn);
            if ((!parsedCols || (Array.isArray(parsedCols) && parsedCols.length === 0)) && Array.isArray(parsedRows) && parsedRows.length > 0 && parsedRows[0] && typeof parsedRows[0] === 'object') {
                parsedCols = Object.keys(parsedRows[0]).map((k) => ({ key: k, label: k.charAt(0).toUpperCase() + k.slice(1), align: 'left' }));
            }
            return encodeSpecKv([['var', p.variant || ''], ['srch', p.searchable === false || p.searchable === 'false' ? '0' : '1'], ['sort', p.defaultSort || ''], ['dir', p.defaultDir || 'asc'], ['flt', serializeListProp(p.filters, ['key', 'label'], resolveSymbolFn)], ['cols', serializeListProp(parsedCols, ['key', 'label', 'align', 'pill'], resolveSymbolFn)], ['rows', typeof parsedRows === 'string' ? parsedRows : serializeListProp(parsedRows, Array.isArray(parsedCols) ? parsedCols.map(c => c.key || c) : ['a', 'b', 'c'], resolveSymbolFn)], ['lbl', p.label || p.title || ''], ['url', p.fetch || p.url || ''], ['ent', p.entity || p.collection || ''], ['crud', (p.editable || p.deletable || p.crud) ? '1' : '']]);
        }
        case PANEL_OP.FLOW_GRAPH:
            return encodeSpecKv([['nodes', serializeListProp(p.nodes, ['id', 'label', 'icon', 'rx', 'slot', 'x', 'y', 'value', 'color'], resolveSymbolFn)], ['edges', serializeListProp(p.edges, ['from', 'to', 'rx', 'slot', 'color', 'label'], resolveSymbolFn)], ['lbl', p.label || p.title || '']]);
        case PANEL_OP.METRIC_MATRIX:
            return encodeSpecKv([['cols', p.cols || 2], ['min', p.min !== undefined ? p.min : 0], ['max', p.max !== undefined ? p.max : 100], ['u', p.unit || ''], ['th', typeof parsedTh === 'string' ? parsedTh : (parsedTh ? `${parsedTh.warn || ''}:${parsedTh.crit || ''}` : '')], ['items', serializeListProp(p.items, ['label', 'rx', 'slot', 'value', 'status'], resolveSymbolFn)], ['lbl', p.label || p.title || '']]);
        case PANEL_OP.SCHEMA_FORM: {
            let nextRegOut = '';
            if (p.nextReg !== undefined && p.nextReg !== null && p.nextReg !== '') {
                const nrSym = (typeof p.nextReg === 'object' && p.nextReg.reg !== undefined)
                    ? p.nextReg
                    : (resolveSymbolFn ? resolveSymbolFn(String(p.nextReg)) : null);
                if (nrSym && nrSym.reg !== undefined) {
                    nextRegOut = String(nrSym.reg);
                } else {
                    const rawNr = String(p.nextReg).trim();
                    const parsedNr = parseInt(rawNr, 10);
                    if (Number.isFinite(parsedNr) && String(parsedNr) === rawNr) nextRegOut = rawNr;
                }
            }
            return encodeSpecKv([['act', p.action || ''], ['valsRx', p.valuesRx || ''], ['fields', serializeListProp(p.fields, ['name', 'type', 'label', 'def', 'options', 'rx'], resolveSymbolFn)], ['lbl', p.label || p.title || ''], ['submit', p.submit || ''], ['next', p.next || ''], ['nextReg', nextRegOut], ['ent', p.entity || p.collection || ''], ['tgt', p.target || '']]);
        }
        case PANEL_OP.DRAW_VM:
            if (typeof p.ops === 'string' && p.ops.startsWith('draw:')) return p.ops;
            return compileDrawBody(p.ops || p.draw || p.children || '', resolveSymbolFn, p.viewBox || '1000x400').spec;
        default:
            return '';
    }
}

function extractLogicBlocks(rawSource) {
    const source = stripComments(String(rawSource || ''));
    const blocks = [];
    let pos = 0;
    while (pos < source.length) {
        const idx = source.indexOf('logic(', pos);
        if (idx === -1) break;
        const prev = idx > 0 ? source[idx - 1] : ' ';
        if (isIdentChar(prev)) { pos = idx + 6; continue; }
        const arrowIdx = source.indexOf('=>', idx + 6);
        if (arrowIdx === -1) { pos = idx + 6; continue; }
        const braceStart = source.indexOf('{', arrowIdx + 2);
        if (braceStart === -1) { pos = idx + 6; continue; }
        let depth = 1;
        let i = braceStart + 1;
        while (i < source.length && depth > 0) {
            if (source[i] === '{') depth++;
            else if (source[i] === '}') depth--;
            i++;
        }
        if (depth === 0) { blocks.push(source.slice(braceStart + 1, i - 1)); pos = i; }
        else break;
    }
    return blocks;
}

module.exports = {
    OP,
    DRAW_OP,
    PANEL_OP,
    compileBody,
    compileDrawBody,
    encodePanelMeta,
    decodeMetaSpec,
    extractLogicBlocks
};
