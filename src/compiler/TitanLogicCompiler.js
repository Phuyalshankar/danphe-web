/**
 * TitanLogicCompiler.js
 * Danphe-Native / Danphe-Web Unified JS -> Register & Draw Bytecode Compiler.
 *
 * 100% Zero-Regex, Zero-JSON, Zero-Domain-Hardcode Compiler.
 * Compiles JS `logic(() => { ... })`, `onClick={() => { ... }}`, KPI math,
 * interlocks, and `<draw-vm>` draw expressions into integer bytecode for
 * `TitanLogicVM` (opcodes 1..29) and `NativeDrawBytecodeView` (DRAW_* 1..11).
 */

'use strict';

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
    SCALE:      26, // pop outMax, outMin, inMax, inMin, val -> push linear scaled
    TRIG_SIN:   27, // pop deg -> push round(sin(deg) * 1000)
    FMT_NUM:    28, // pop val; decimals, reg, slot, unitIdx -> format string to reg,slot & lastStr
    EMIT_TX:    29, // pop val; kind (0=tx,1=audio,2=nav), reg, slot
    ARR_NEW:    30, // reg, slot -> initialize empty array
    ARR_PUSH:   31, // pop val; reg, slot -> append val
    ARR_SET:    32, // pop val, idx; reg, slot -> array[idx] = val
    ARR_DEL:    33, // pop idx; reg, slot -> remove array[idx]
    ARR_CLEAR:  34  // reg, slot -> clear array
});

const DRAW_OP = Object.freeze({
    COLOR:      1, // argb (32-bit int)
    STROKE:     2, // widthX10, style (0=fill,1=stroke,2=fill+stroke)
    LINE:       3, // x1, y1, x2, y2
    RECT:       4, // l, t, r, b, rx
    CIRCLE:     5, // cx, cy, r
    ARC:        6, // l, t, r, b, startDeg, sweepDeg, useCenter
    PATH_BEGIN: 7, // -
    PATH_PT:    8, // cmd (0=move,1=line), x, y
    PATH_END:   9, // closeFlag (0/1)
    TEXT:       10, // x, y, sizePx, align (0=L,1=C,2=R), strIdx (-1=bound)
    BIND_REG:   11  // reg, slot, fieldIdx, inMin, inMax, outMin, outMax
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
                    const num = parseFloat(src.slice(start, i));
                    tokens.push({ t: 'num', v: Math.round(num * 1000) | 0, fixed: true });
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
            if (word === 'if' || word === 'else' || word === 'return') {
                tokens.push({ t: 'kw', v: word });
            } else if (word === 'true') {
                tokens.push({ t: 'num', v: 1, fixed: false });
            } else if (word === 'false') {
                tokens.push({ t: 'num', v: 0, fixed: false });
            } else if (word === 'const' || word === 'let' || word === 'var') {
                tokens.push({ t: 'kw', v: 'decl' });
            } else {
                tokens.push({ t: 'id', v: word });
            }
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
        if (typeof ident === 'number') return { reg: ident | 0, slot: 0 };
        if (this.locals[ident]) return this.locals[ident];
        const sym = this.resolveSymbol(ident);
        if (!sym || sym.reg === undefined || sym.reg === null) {
            throw new Error(`TitanLogicCompiler: unknown register symbol "${ident}"`);
        }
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
        if (tok.t === 'id') {
            this.next();
            return this.resolveRegRef(tok.v);
        }
        if (tok.t === 'num') {
            this.next();
            let slot = 0;
            if (this.match('op', ',')) {
                const slotTok = this.peek();
                if (slotTok && slotTok.t === 'num') {
                    this.next();
                    slot = slotTok.v | 0;
                }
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

    parseProgram() {
        while (this.peek()) {
            this.parseStmt();
        }
    }

    parseBlock() {
        if (this.match('op', '{')) {
            while (this.peek() && !(this.peek().t === 'op' && this.peek().v === '}')) {
                this.parseStmt();
            }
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
        if (this.match('kw', 'return')) {
            this.parseTernary();
            this.match('op', ';');
            return;
        }
        if (this.match('kw', 'if')) {
            this.match('op', '(');
            this.parseTernary();
            this.match('op', ')');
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
            // Builtin statement calls
            if (this.peek(1) && this.peek(1).t === 'op' && this.peek(1).v === '(') {
                this.parseBuiltinCall();
                this.match('op', ';');
                return;
            }
            this.next();
            const ref = this.resolveRegRef(tok.v);
            const refKey = `${ref.reg}.${ref.slot}`;
            if (this.match('op', '=')) {
                const strTok = this.peek();
                if (strTok && strTok.t === 'str') {
                    this.next();
                    const sIdx = this.internString(strTok.v);
                    this.ops.push(OP.STORE_STR, ref.reg, ref.slot, sIdx);
                    this.writtenSet.add(refKey);
                } else {
                    this.parseTernary();
                    this.ops.push(OP.STORE_REG, ref.reg, ref.slot);
                    this.writtenSet.add(refKey);
                }
            } else if (this.match('op', '+=')) {
                this.recordRead(ref);
                this.ops.push(OP.LOAD_REG, ref.reg, ref.slot);
                this.parseTernary();
                this.ops.push(OP.ADD, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            } else if (this.match('op', '-=')) {
                this.recordRead(ref);
                this.ops.push(OP.LOAD_REG, ref.reg, ref.slot);
                this.parseTernary();
                this.ops.push(OP.SUB, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            } else if (this.match('op', '++')) {
                this.recordRead(ref);
                this.ops.push(OP.LOAD_REG, ref.reg, ref.slot, OP.PUSH_INT, 1, OP.ADD, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            } else if (this.match('op', '--')) {
                this.recordRead(ref);
                this.ops.push(OP.LOAD_REG, ref.reg, ref.slot, OP.PUSH_INT, 1, OP.SUB, OP.STORE_REG, ref.reg, ref.slot);
                this.writtenSet.add(refKey);
            }
            this.match('op', ';');
            return;
        }
        this.next();
    }

    parseBuiltinCall() {
        const idTok = this.next();
        const fnName = idTok ? idTok.v : '';
        this.match('op', '(');
        if (fnName === 'clamp') {
            this.parseTernary();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ')');
            this.ops.push(OP.CLAMP);
            return;
        }
        if (fnName === 'scale') {
            for (let k = 0; k < 5; k++) {
                if (k > 0) this.match('op', ',');
                this.parseTernary();
            }
            this.match('op', ')');
            this.ops.push(OP.SCALE);
            return;
        }
        if (fnName === 'sin' || fnName === 'sinDeg' || fnName === 'Math.sin') {
            this.parseTernary();
            this.match('op', ')');
            this.ops.push(OP.TRIG_SIN);
            return;
        }
        if (fnName === 'arrLen') {
            const ref = this.parseRegArg();
            this.match('op', ')');
            this.recordRead(ref);
            this.ops.push(OP.ARR_LEN, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrGet') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ')');
            this.recordRead(ref);
            this.ops.push(OP.ARR_GET, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrNew') {
            const ref = this.parseRegArg();
            this.match('op', ')');
            this.ops.push(OP.ARR_NEW, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrPush') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ')');
            this.ops.push(OP.ARR_PUSH, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrSet') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ')');
            this.ops.push(OP.ARR_SET, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrDel') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            this.parseTernary();
            this.match('op', ')');
            this.ops.push(OP.ARR_DEL, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'arrClear') {
            const ref = this.parseRegArg();
            this.match('op', ')');
            this.ops.push(OP.ARR_CLEAR, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'loadStr') {
            const ref = this.parseRegArg();
            this.match('op', ')');
            this.recordRead(ref);
            this.ops.push(OP.LOAD_STR, ref.reg, ref.slot);
            return;
        }
        if (fnName === 'storeStr') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            let strIdx = -1;
            const st = this.peek();
            if (st && st.t === 'str') {
                this.next();
                strIdx = this.internString(st.v);
            }
            this.match('op', ')');
            this.ops.push(OP.STORE_STR, ref.reg, ref.slot, strIdx);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`);
            return;
        }
        if (fnName === 'fmtNum') {
            const ref = this.parseRegArg();
            this.match('op', ',');
            this.parseTernary();
            let decimals = 0;
            let unitIdx = -1;
            if (this.match('op', ',')) {
                const decTok = this.peek();
                if (decTok && decTok.t === 'num') {
                    this.next();
                    decimals = decTok.v | 0;
                }
            }
            if (this.match('op', ',')) {
                const unitTok = this.peek();
                if (unitTok && unitTok.t === 'str') {
                    this.next();
                    unitIdx = this.internString(unitTok.v);
                }
            }
            this.match('op', ')');
            this.ops.push(OP.FMT_NUM, decimals, ref.reg, ref.slot, unitIdx);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`);
            return;
        }
        if (fnName === 'emitTx' || fnName === 'emitAudio' || fnName === 'emitNav') {
            const kind = fnName === 'emitAudio' ? 1 : (fnName === 'emitNav' ? 2 : 0);
            const ref = this.parseRegArg();
            if (this.match('op', ',')) {
                const st = this.peek();
                if (st && st.t === 'str') {
                    this.next();
                    const sIdx = this.internString(st.v);
                    this.ops.push(OP.STORE_STR, ref.reg, ref.slot, sIdx);
                    this.ops.push(OP.PUSH_INT, sIdx);
                } else {
                    this.parseTernary();
                }
            } else {
                this.ops.push(OP.PUSH_INT, 1);
            }
            this.match('op', ')');
            this.ops.push(OP.EMIT_TX, kind, ref.reg, ref.slot);
            this.writtenSet.add(`${ref.reg}.${ref.slot}`);
            return;
        }
        // Fallback: evaluate args safely
        while (this.peek() && !(this.peek().t === 'op' && this.peek().v === ')')) {
            this.next();
        }
        this.match('op', ')');
    }

    parseTernary() {
        this.parseOr();
        if (this.match('op', '?')) {
            this.ops.push(OP.JZ, 0);
            const jzIdx = this.ops.length - 1;
            this.parseTernary();
            this.match('op', ':');
            this.ops.push(OP.JMP, 0);
            const jmpIdx = this.ops.length - 1;
            this.ops[jzIdx] = this.ops.length;
            this.parseTernary();
            this.ops[jmpIdx] = this.ops.length;
        }
    }

    parseOr() {
        this.parseAnd();
        while (this.match('op', '||')) {
            this.parseAnd();
            this.ops.push(OP.OR);
        }
    }

    parseAnd() {
        this.parseEquality();
        while (this.match('op', '&&')) {
            this.parseEquality();
            this.ops.push(OP.AND);
        }
    }

    parseEquality() {
        this.parseCompare();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '==' || this.peek().v === '!=')) {
            const op = this.next().v;
            this.parseCompare();
            this.ops.push(op === '==' ? OP.EQ : OP.NEQ);
        }
    }

    parseCompare() {
        this.parseAddSub();
        while (this.peek() && this.peek().t === 'op' &&
               (this.peek().v === '<' || this.peek().v === '<=' || this.peek().v === '>' || this.peek().v === '>=')) {
            const op = this.next().v;
            this.parseAddSub();
            this.ops.push(op === '<' ? OP.LT : op === '<=' ? OP.LTE : op === '>' ? OP.GT : OP.GTE);
        }
    }

    parseAddSub() {
        this.parseMulDiv();
        while (this.peek() && this.peek().t === 'op' && (this.peek().v === '+' || this.peek().v === '-')) {
            const op = this.next().v;
            this.parseMulDiv();
            this.ops.push(op === '+' ? OP.ADD : OP.SUB);
        }
    }

    parseMulDiv() {
        this.parseUnary();
        while (this.peek() && this.peek().t === 'op' &&
               (this.peek().v === '*' || this.peek().v === '/' || this.peek().v === '%')) {
            const op = this.next().v;
            this.parseUnary();
            this.ops.push(op === '*' ? OP.MUL : op === '/' ? OP.DIV : OP.MOD);
        }
    }

    parseUnary() {
        if (this.match('op', '!')) {
            this.parseUnary();
            this.ops.push(OP.NOT);
            return;
        }
        if (this.match('op', '-')) {
            this.ops.push(OP.PUSH_INT, 0);
            this.parseUnary();
            this.ops.push(OP.SUB);
            return;
        }
        this.parsePrimary();
    }

    parsePrimary() {
        if (this.match('op', '(')) {
            this.parseTernary();
            this.match('op', ')');
            return;
        }
        const tok = this.peek();
        if (!tok) return;
        if (tok.t === 'num') {
            this.next();
            this.ops.push(tok.fixed ? OP.PUSH_FIXED : OP.PUSH_INT, tok.v);
            return;
        }
        if (tok.t === 'id') {
            if (this.peek(1) && this.peek(1).t === 'op' && this.peek(1).v === '(') {
                this.parseBuiltinCall();
                return;
            }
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

/**
 * Compile a JS function/expression body into `{ deps, ops, strings, logicAction, calcAction }`.
 */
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

/**
 * Compile `<draw-vm>` JS draw calls or command list into Draw Micro-VM bytecode (`DRAW_OP 1..11`).
 */
function compileDrawBody(drawSrc, resolveSymbolFn, viewBox = '1000x400') {
    const ops = [];
    const strings = [];
    const deps = [];
    const depSet = new Set();

    function addStr(s) {
        const clean = String(s === undefined || s === null ? '' : s);
        const idx = strings.indexOf(clean);
        if (idx >= 0) return idx;
        strings.push(clean);
        return strings.length - 1;
    }

    function readNum(tok) {
        if (!tok) return 0;
        if (tok.t === 'num') return tok.fixed ? tok.v : tok.v;
        if (tok.t === 'id' && resolveSymbolFn) {
            const sym = resolveSymbolFn(tok.v);
            if (sym && sym.reg !== undefined) return sym.reg | 0;
        }
        return 0;
    }

    if (Array.isArray(drawSrc)) {
        for (const cmd of drawSrc) {
            if (!cmd || !cmd.op) continue;
            const code = DRAW_OP[String(cmd.op).toUpperCase()] || cmd.op;
            ops.push(code | 0);
            if (Array.isArray(cmd.args)) {
                for (const a of cmd.args) {
                    if (typeof a === 'string') ops.push(addStr(a));
                    else ops.push(a | 0);
                }
            }
            if (code === DRAW_OP.BIND_REG && cmd.args && cmd.args.length >= 2) {
                const k = `${cmd.args[0] | 0}.${cmd.args[1] | 0}`;
                if (!depSet.has(k)) { depSet.add(k); deps.push(k); }
            }
        }
    } else {
        const tokens = tokenize(stripComments(String(drawSrc || '')));
        let pos = 0;
        const peek = () => tokens[pos] || null;
        const next = () => tokens[pos++] || null;
        const parseNumArg = () => {
            if (peek() && peek().t === 'op' && peek().v === '-') {
                next();
                return -(readNum(next()));
            }
            return readNum(next());
        };
        const parseCallArgs = () => {
            const args = [];
            if (peek() && peek().t === 'op' && peek().v === '(') next();
            while (peek() && !(peek().t === 'op' && peek().v === ')')) {
                const t = peek();
                if (t.t === 'op' && t.v === ',') { next(); continue; }
                if (t.t === 'str') {
                    next();
                    args.push({ t: 'str', v: t.v });
                } else if (t.t === 'id' && resolveSymbolFn && resolveSymbolFn(t.v)) {
                    next();
                    args.push({ t: 'sym', v: resolveSymbolFn(t.v) });
                } else {
                    args.push({ t: 'num', v: parseNumArg() });
                }
            }
            if (peek() && peek().t === 'op' && peek().v === ')') next();
            return args;
        };
        const numAt = (args, idx, def = 0) => (args[idx] && args[idx].t === 'num') ? args[idx].v : def;

        while (pos < tokens.length) {
            const t = next();
            if (!t || t.t !== 'id') continue;
            const fn = t.v.toLowerCase();
            if (!(peek() && peek().t === 'op' && peek().v === '(')) continue;
            const args = parseCallArgs();
            if (fn === 'color') {
                ops.push(DRAW_OP.COLOR, numAt(args, 0, -1));
            } else if (fn === 'stroke') {
                const w = args[0] && args[0].t === 'num' ? args[0].v : 2;
                const wX10 = w > 500 ? Math.round(w / 100) : (w * 10);
                ops.push(DRAW_OP.STROKE, wX10, numAt(args, 1, 1));
            } else if (fn === 'line') {
                ops.push(DRAW_OP.LINE, numAt(args, 0), numAt(args, 1), numAt(args, 2), numAt(args, 3));
            } else if (fn === 'rect') {
                ops.push(DRAW_OP.RECT, numAt(args, 0), numAt(args, 1), numAt(args, 2), numAt(args, 3), numAt(args, 4, 0));
            } else if (fn === 'circle') {
                ops.push(DRAW_OP.CIRCLE, numAt(args, 0), numAt(args, 1), numAt(args, 2, 10));
            } else if (fn === 'arc') {
                ops.push(DRAW_OP.ARC, numAt(args, 0), numAt(args, 1), numAt(args, 2), numAt(args, 3), numAt(args, 4), numAt(args, 5, 180), numAt(args, 6, 0));
            } else if (fn === 'pathbegin' || fn === 'beginpath') {
                ops.push(DRAW_OP.PATH_BEGIN);
            } else if (fn === 'pathpt' || fn === 'moveto' || fn === 'lineto') {
                if (fn === 'moveto') ops.push(DRAW_OP.PATH_PT, 0, numAt(args, 0), numAt(args, 1));
                else if (fn === 'lineto') ops.push(DRAW_OP.PATH_PT, 1, numAt(args, 0), numAt(args, 1));
                else ops.push(DRAW_OP.PATH_PT, numAt(args, 0), numAt(args, 1), numAt(args, 2));
            } else if (fn === 'pathend' || fn === 'closepath') {
                ops.push(DRAW_OP.PATH_END, fn === 'closepath' ? 1 : numAt(args, 0, 0));
            } else if (fn === 'text') {
                const sIdx = (args[4] && args[4].t === 'str') ? addStr(args[4].v) : numAt(args, 4, 0);
                ops.push(DRAW_OP.TEXT, numAt(args, 0), numAt(args, 1), numAt(args, 2, 14), numAt(args, 3, 0), sIdx);
            } else if (fn === 'bindreg') {
                let reg = 0; let slot = 0; let argOff = 1;
                if (args[0] && args[0].t === 'sym') {
                    reg = args[0].v.reg | 0;
                    slot = (args[0].v.slot || 0) | 0;
                    argOff = 1;
                } else {
                    reg = numAt(args, 0);
                    slot = numAt(args, 1);
                    argOff = 2;
                }
                const fieldIdx = numAt(args, argOff, 1);
                const inMin = numAt(args, argOff + 1, 0);
                const inMax = numAt(args, argOff + 2, 100);
                const outMin = numAt(args, argOff + 3, 0);
                const outMax = numAt(args, argOff + 4, 180);
                ops.push(DRAW_OP.BIND_REG, reg, slot, fieldIdx, inMin, inMax, outMin, outMax);
                const k = `${reg}.${slot}`;
                if (!depSet.has(k)) { depSet.add(k); deps.push(k); }
            }
        }
    }

    const strTail = strings.length > 0 ? `|strs:${encodeStringTable(strings)}` : '';
    return {
        viewBox: String(viewBox || '1000x400'),
        deps,
        ops,
        strings,
        spec: `draw:${viewBox}|${ops.join(',')}${strTail}`
    };
}

function escapeMetaVal(v) {
    return String(v === undefined || v === null ? '' : v)
        .split('%').join('%25')
        .split(';').join('%3B')
        .split('=').join('%3D');
}

function unescapeMetaVal(v) {
    return String(v === undefined || v === null ? '' : v)
        .split('%3D').join('=')
        .split('%3B').join(';')
        .split('%25').join('%');
}

function encodeSpecKv(entries) {
    const out = [];
    for (let i = 0; i < entries.length; i++) {
        const k = entries[i][0];
        const v = entries[i][1];
        if (v !== undefined && v !== null && String(v) !== '') {
            out.push(`${k}=${escapeMetaVal(v)}`);
        }
    }
    return out.join(';');
}

function decodeMetaSpec(spec) {
    const out = {};
    if (!spec || typeof spec !== 'string') return out;
    const parts = spec.split(';');
    for (let i = 0; i < parts.length; i++) {
        const eq = parts[i].indexOf('=');
        if (eq > 0) {
            out[parts[i].slice(0, eq)] = unescapeMetaVal(parts[i].slice(eq + 1));
        }
    }
    return out;
}

function serializeListProp(val, keys) {
    if (typeof val === 'string') return val;
    if (!Array.isArray(val)) return '';
    return val.map((item) => {
        if (typeof item === 'string' || typeof item === 'number') return String(item);
        if (!item || typeof item !== 'object') return '';
        return keys.map((k) => {
            const v = item[k];
            return v === undefined || v === null ? '' : String(v).split('|').join('/').split(',').join(' ');
        }).join(':');
    }).join(',');
}

/**
 * Serialize generic SCADA / Industrial Panel properties (0x58..0x5E) without JSON.
 */
function encodePanelMeta(opcode, props = {}, resolveSymbolFn) {
    const p = props || {};
    switch (opcode) {
        case PANEL_OP.GAUGE: {
            const th = typeof p.thresholds === 'string' ? p.thresholds : serializeListProp(p.thresholds, ['value', 'color', 'label']);
            return encodeSpecKv([
                ['v', p.variant || 'semi'],
                ['min', p.min !== undefined ? p.min : 0],
                ['max', p.max !== undefined ? p.max : 100],
                ['tgt', p.target],
                ['u', p.unit || ''],
                ['th', th],
                ['lbl', p.label || p.title || ''],
                ['sub', p.subtitle || p.caption || ''],
                ['val', p.value !== undefined ? p.value : 0]
            ]);
        }
        case PANEL_OP.CHART: {
            const ch = typeof p.channels === 'string' ? p.channels : serializeListProp(p.channels, ['key', 'label', 'color', 'rx', 'slot', 'value']);
            const lim = typeof p.limits === 'string' ? p.limits : serializeListProp(p.limits, ['value', 'label', 'color']);
            const inline = Array.isArray(p.data)
                ? (Array.isArray(p.data[0]) ? p.data.map(arr => Array.isArray(arr) ? arr.join(',') : String(arr)).join('|') : p.data.join(','))
                : (p.data || '');
            const xl = Array.isArray(p.xLabels) ? p.xLabels.join(',') : (p.xLabels || '');
            const modes = Array.isArray(p.modes) ? p.modes.join(',') : (p.modes || '');
            return encodeSpecKv([
                ['type', p.type || 'line'],
                ['u', p.unit || ''],
                ['minY', p.min],
                ['maxY', p.max],
                ['lim', lim],
                ['ch', ch],
                ['xl', xl],
                ['modes', modes],
                ['lbl', p.label || p.title || ''],
                ['data', inline]
            ]);
        }
        case PANEL_OP.DATA_TABLE: {
            let colList = p.columns;
            if ((!colList || (Array.isArray(colList) && colList.length === 0)) && Array.isArray(p.rows) && p.rows.length > 0 && p.rows[0] && typeof p.rows[0] === 'object') {
                colList = Object.keys(p.rows[0]).map((k) => ({ key: k, label: k.charAt(0).toUpperCase() + k.slice(1), align: 'left' }));
            }
            const cols = typeof colList === 'string' ? colList : serializeListProp(colList, ['key', 'label', 'align', 'pill']);
            const flt = typeof p.filters === 'string' ? p.filters : serializeListProp(p.filters, ['key', 'label']);
            const rows = typeof p.rows === 'string' ? p.rows : serializeListProp(p.rows, Array.isArray(colList) ? colList.map(c => c.key || c) : ['a', 'b', 'c']);
            return encodeSpecKv([
                ['var', p.variant || ''],
                ['srch', p.searchable === false || p.searchable === 'false' ? '0' : '1'],
                ['sort', p.defaultSort || ''],
                ['dir', p.defaultDir || 'asc'],
                ['flt', flt],
                ['cols', cols],
                ['rows', rows],
                ['lbl', p.label || p.title || ''],
                ['ent', p.entity || p.collection || ''],
                ['crud', (p.editable || p.deletable || p.crud) ? '1' : '']
            ]);
        }
        case PANEL_OP.FLOW_GRAPH: {
            const nodes = typeof p.nodes === 'string' ? p.nodes : serializeListProp(p.nodes, ['id', 'label', 'icon', 'rx', 'slot', 'x', 'y', 'value', 'color']);
            const edges = typeof p.edges === 'string' ? p.edges : serializeListProp(p.edges, ['from', 'to', 'rx', 'slot', 'color', 'label']);
            return encodeSpecKv([
                ['nodes', nodes],
                ['edges', edges],
                ['lbl', p.label || p.title || '']
            ]);
        }
        case PANEL_OP.METRIC_MATRIX: {
            const items = typeof p.items === 'string' ? p.items : serializeListProp(p.items, ['label', 'rx', 'slot', 'value', 'status']);
            return encodeSpecKv([
                ['cols', p.cols || 2],
                ['min', p.min !== undefined ? p.min : 0],
                ['max', p.max !== undefined ? p.max : 100],
                ['u', p.unit || ''],
                ['th', typeof p.thresholds === 'string' ? p.thresholds : (p.thresholds ? `${p.thresholds.warn || ''}:${p.thresholds.crit || ''}` : '')],
                ['items', items],
                ['lbl', p.label || p.title || '']
            ]);
        }
        case PANEL_OP.SCHEMA_FORM: {
            const fields = typeof p.fields === 'string' ? p.fields : serializeListProp(p.fields, ['name', 'type', 'label', 'def', 'options', 'rx']);
            return encodeSpecKv([
                ['act', p.action || ''],
                ['valsRx', p.valuesRx || ''],
                ['fields', fields],
                ['lbl', p.label || p.title || ''],
                ['ent', p.entity || p.collection || ''],
                ['tgt', p.target || '']
            ]);
        }
        case PANEL_OP.DRAW_VM: {
            if (typeof p.ops === 'string' && p.ops.startsWith('draw:')) return p.ops;
            return compileDrawBody(p.ops || p.draw || p.children || '', resolveSymbolFn, p.viewBox || '1000x400').spec;
        }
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
        if (depth === 0) {
            blocks.push(source.slice(braceStart + 1, i - 1));
            pos = i;
        } else {
            break;
        }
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
