'use strict';

/**
 * mcu/dls1.js
 * Self-contained DLS1 (`server.dolp`) binary bundle codec for the MCU pipeline.
 *
 * A single DLS1 bundle carries BOTH:
 *   - backend : REG_SCHEMA / RULES_VM / ROUTES / IO_BINDINGS / STORAGE /
 *               TABLES / SQL_SCHEMA / SQL_PLANS / PERMISSIONS ...
 *   - frontend: EMBEDDED_UI (`ui.dolp` + gzipped `boot.html.gz`)
 *
 * Wire-compatible with D:\danphe-dolp-server (`ServerDolpCompiler.js`,
 * `DolpServerSpec.js`, `ServerDolpDecoder.js`). Kept inside mcu/ so the MCU
 * pipeline has no runtime dependency on a sibling checkout.
 */

const fs   = require('fs');
const zlib = require('zlib');

const MAGIC = Buffer.from([0x44, 0x4C, 0x53, 0x31]); // "DLS1"
const VERSION_1_0 = 0x0100;

const SECTION = {
    REG_SCHEMA:    0x01,
    RULES_VM:      0x02,
    ROUTES:        0x03,
    IO_BINDINGS:   0x04,
    STORAGE:       0x05,
    EMBEDDED_UI:   0x06,
    META_INFO:     0x07,
    TABLES:        0x08,
    SOURCE_MAP:    0x09,
    ROUTE_CATALOG: 0x0A,
    SQL_SCHEMA:    0x0B,
    SQL_PLANS:     0x0C,
    SQL_PLANS_V2:  0x0D,
    PERMISSIONS:   0x0E,
    // Vendor extension (ignored by other DLS1 decoders): embedded default DB
    // bytes + engine metadata so one bundle carries frontend + backend + DB data.
    DATABASE_SEED: 0x0F
};

const SECTION_NAMES = {};
for (const [k, v] of Object.entries(SECTION)) SECTION_NAMES[v] = k;

const REG_TYPE = { INT32: 0x01, FLOAT32: 0x02, STRING: 0x03 };

const REG_FLAG = {
    NONE:      0x00,
    PERSIST:   0x01,
    BROADCAST: 0x02,
    READONLY:  0x04,
    HISTORIAN: 0x08
};

const TRIGGER = {
    ON_BOOT:       0x01,
    ON_REG_CHANGE: 0x02,
    ON_TIMER:      0x03,
    ON_ROUTE:      0x04,
    ON_IO_RX:      0x05
};

const OP = {
    HALT:          0x00,
    SET_INT:       0x01,
    SET_FLOAT:     0x02,
    SET_STR:       0x03,
    COPY_REG:      0x04,
    ADD_CONST:     0x05,
    MUL_REG:       0x06,
    ADD_REGS:      0x07,
    SUB_REGS:      0x08,
    CMP_GT_SKIP:   0x10,
    CMP_LT_SKIP:   0x11,
    CMP_EQ_SKIP:   0x12,
    CMP_NEQ_SKIP:  0x13,
    START_TIMER:   0x20,
    CANCEL_TIMER:  0x21,
    BROADCAST_REG: 0x30,
    IO_SEND_REG:   0x31,
    IO_SEND_STR:   0x32,
    LOG_SAMPLE:    0x40
};

const ROUTE_METHOD = { GET: 0x01, POST: 0x02, PUT: 0x03 };
const ROUTE_ACTION = {
    READ_REG:      0x01,
    WRITE_REG:     0x02,
    TRIGGER_RULE:  0x03,
    READ_SNAPSHOT: 0x04,
    EXPORT_CSV:    0x05,
    STREAM_UI:     0x06,
    HEALTH:        0x07
};

const IO_KIND = {
    UDP_IN:      0x01,
    UDP_OUT:     0x02,
    TCP_OUT:     0x03,
    BLE_GATT:    0x04,
    MODBUS_RTU:  0x05,
    MODBUS_TCP:  0x06,
    GPIO_PIN:    0x07,
    HTTP_HOOK:   0x08
};

// Standard IEEE 802.3 CRC32 (table-driven, zero deps).
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function verifyDls1Header(buf) {
    return Boolean(buf && buf.length >= 16 && buf.subarray(0, 4).equals(MAGIC));
}

class BinaryWriter {
    constructor(initialCapacity = 512) {
        this.buf = Buffer.allocUnsafe(initialCapacity);
        this.pos = 0;
    }

    ensure(bytes) {
        if (this.pos + bytes <= this.buf.length) return;
        let nextCap = this.buf.length * 2;
        while (nextCap < this.pos + bytes) nextCap *= 2;
        const next = Buffer.allocUnsafe(nextCap);
        this.buf.copy(next, 0, 0, this.pos);
        this.buf = next;
    }

    u8(v) {
        this.ensure(1);
        this.buf.writeUInt8((v >>> 0) & 0xFF, this.pos);
        this.pos += 1;
        return this;
    }

    u16(v) {
        this.ensure(2);
        this.buf.writeUInt16LE((v >>> 0) & 0xFFFF, this.pos);
        this.pos += 2;
        return this;
    }

    u32(v) {
        this.ensure(4);
        this.buf.writeUInt32LE(v >>> 0, this.pos);
        this.pos += 4;
        return this;
    }

    i32(v) {
        this.ensure(4);
        this.buf.writeInt32LE(v | 0, this.pos);
        this.pos += 4;
        return this;
    }

    f32(v) {
        this.ensure(4);
        this.buf.writeFloatLE(Number(v) || 0, this.pos);
        this.pos += 4;
        return this;
    }

    str16(s) {
        const raw = Buffer.from(String(s || ''), 'utf8');
        this.u16(raw.length);
        this.bytes(raw);
        return this;
    }

    bytes(b) {
        if (!b || b.length === 0) return this;
        this.ensure(b.length);
        b.copy(this.buf, this.pos);
        this.pos += b.length;
        return this;
    }

    toBuffer() {
        return Buffer.from(this.buf.subarray(0, this.pos));
    }
}

class BinaryReader {
    constructor(buffer, offset = 0, end = null) {
        this.buf = buffer;
        this.pos = offset;
        this.end = end === null ? buffer.length : end;
    }

    remaining() { return this.end - this.pos; }

    u8() { const v = this.buf.readUInt8(this.pos); this.pos += 1; return v; }
    u16() { const v = this.buf.readUInt16LE(this.pos); this.pos += 2; return v; }
    u32() { const v = this.buf.readUInt32LE(this.pos); this.pos += 4; return v; }
    i32() { const v = this.buf.readInt32LE(this.pos); this.pos += 4; return v; }
    f32() { const v = this.buf.readFloatLE(this.pos); this.pos += 4; return v; }

    str16() {
        const len = this.u16();
        const s = this.buf.toString('utf8', this.pos, this.pos + len);
        this.pos += len;
        return s;
    }

    slice(len) {
        const out = Buffer.from(this.buf.subarray(this.pos, this.pos + len));
        this.pos += len;
        return out;
    }
}

function parseType(t) {
    const k = String(t || 'int').toLowerCase();
    if (k === 'float' || k === 'f32' || k === 'number') return REG_TYPE.FLOAT32;
    if (k === 'str' || k === 'string' || k === 'text') return REG_TYPE.STRING;
    return REG_TYPE.INT32;
}

function parseFlags(r) {
    let f = REG_FLAG.NONE;
    if (r.persist) f |= REG_FLAG.PERSIST;
    if (r.broadcast !== false) f |= REG_FLAG.BROADCAST;
    if (r.readonly) f |= REG_FLAG.READONLY;
    if (r.historian) f |= REG_FLAG.HISTORIAN;
    return f;
}

function parseMethod(m) {
    const k = String(m || 'GET').toUpperCase();
    if (k === 'POST') return ROUTE_METHOD.POST;
    if (k === 'PUT') return ROUTE_METHOD.PUT;
    return ROUTE_METHOD.GET;
}

function parseRouteAction(a) {
    const k = String(a || 'READ_REG').toUpperCase();
    if (ROUTE_ACTION[k] !== undefined) return ROUTE_ACTION[k];
    throw new Error('Unknown route action: ' + a);
}

function parseIoKind(k) {
    const key = String(k || 'UDP_IN').toUpperCase();
    if (IO_KIND[key] !== undefined) return IO_KIND[key];
    throw new Error('Unknown IO kind: ' + k);
}

function resolveRef(ref, symMap, autoAlloc) {
    if (typeof ref === 'number') return { reg: ref & 0xFFFF, slot: 0 };
    if (ref && typeof ref === 'object') {
        return { reg: (ref.reg || 0) & 0xFFFF, slot: (ref.slot || 0) & 0xFF };
    }
    if (typeof ref === 'string') {
        const hit = symMap.get(ref);
        if (hit) return hit;
        const n = Number(ref);
        if (!Number.isNaN(n) && ref.trim() !== '') return { reg: n & 0xFFFF, slot: 0 };
        if (typeof autoAlloc === 'function') return autoAlloc(ref);
    }
    throw new Error('Unresolved register reference: ' + String(ref));
}

function encodeOp(w, step, symMap, ioMap, autoAlloc) {
    const opName = String(step.op || 'HALT').toUpperCase();
    const code = OP[opName];
    if (code === undefined) throw new Error('Unknown VM opcode: ' + opName);
    w.u8(code);
    switch (code) {
        case OP.HALT:
            break;
        case OP.SET_INT: {
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(r.reg).u8(r.slot).i32(step.value | 0);
            break;
        }
        case OP.SET_FLOAT: {
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(r.reg).u8(r.slot).f32(Number(step.value) || 0);
            break;
        }
        case OP.SET_STR: {
            const r = resolveRef(step.target, symMap, (name) => autoAlloc(name, 'str'));
            w.u16(r.reg).u8(r.slot).str16(step.value || '');
            break;
        }
        case OP.COPY_REG: {
            const d = resolveRef(step.dst, symMap, autoAlloc);
            const s = resolveRef(step.src, symMap, autoAlloc);
            w.u16(d.reg).u8(d.slot).u16(s.reg).u8(s.slot);
            break;
        }
        case OP.ADD_CONST: {
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(r.reg).u8(r.slot).f32(Number(step.delta) || 0);
            break;
        }
        case OP.MUL_REG: {
            const d = resolveRef(step.dst, symMap, autoAlloc);
            const s = resolveRef(step.src, symMap, autoAlloc);
            w.u16(d.reg).u8(d.slot).u16(s.reg).u8(s.slot).f32(Number(step.factor) || 0);
            break;
        }
        case OP.ADD_REGS:
        case OP.SUB_REGS: {
            const d = resolveRef(step.dst, symMap, autoAlloc);
            const a = resolveRef(step.a, symMap, autoAlloc);
            const b = resolveRef(step.b, symMap, autoAlloc);
            w.u16(d.reg).u8(d.slot).u16(a.reg).u8(a.slot).u16(b.reg).u8(b.slot);
            break;
        }
        case OP.CMP_GT_SKIP:
        case OP.CMP_LT_SKIP:
        case OP.CMP_EQ_SKIP:
        case OP.CMP_NEQ_SKIP: {
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(r.reg).u8(r.slot).f32(Number(step.value) || 0).u8(step.skip || 1);
            break;
        }
        case OP.START_TIMER:
            w.u16(step.timerId || 0).u32(step.delayMs || 1000).u8(step.repeat ? 1 : 0);
            break;
        case OP.CANCEL_TIMER:
            w.u16(step.timerId || 0);
            break;
        case OP.BROADCAST_REG:
        case OP.LOG_SAMPLE: {
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(r.reg).u8(r.slot);
            break;
        }
        case OP.IO_SEND_REG: {
            const bid = typeof step.io === 'string' ? (ioMap.get(step.io) || 0) : (step.io || 0);
            const r = resolveRef(step.target, symMap, autoAlloc);
            w.u16(bid).u16(r.reg).u8(r.slot);
            break;
        }
        case OP.IO_SEND_STR: {
            const bid = typeof step.io === 'string' ? (ioMap.get(step.io) || 0) : (step.io || 0);
            w.u16(bid).str16(step.value || '');
            break;
        }
        default:
            throw new Error('Unhandled opcode: ' + code);
    }
}

function assembleDls1(sections, flags) {
    const body = new BinaryWriter(1024);
    for (const s of sections) {
        const payload = s.data || s.payload || Buffer.alloc(0);
        body.u8(s.type).u32(payload.length).bytes(payload);
    }
    const bodyBuf = body.toBuffer();
    const checksum = crc32(bodyBuf);
    return new BinaryWriter(16 + bodyBuf.length)
        .bytes(MAGIC)
        .u16(VERSION_1_0)
        .u16(flags)
        .u16(sections.length)
        .u16(0)
        .u32(checksum)
        .bytes(bodyBuf)
        .toBuffer();
}

/**
 * Compile a blueprint object into one DLS1 bundle (backend + optional embedded UI).
 * Mirrors danphe-dolp-server ServerDolpCompiler.compileWithSymbols().
 */
function compileServerDolp(blueprint) {
    if (!blueprint || typeof blueprint !== 'object') {
        throw new Error('Server blueprint object is required');
    }
    const sections = [];
    let flags = 0;

    const symMap = new Map();
    const ioMap = new Map();
    const usedRegs = new Set();
    const resolvedRegs = [];
    let nextAutoReg = 0x1000;

    const rawRegs = Array.isArray(blueprint.registers) ? blueprint.registers : [];
    for (const item of rawRegs) {
        if (item && typeof item === 'object' && item.reg !== undefined) {
            usedRegs.add(item.reg & 0xFFFF);
        }
    }
    const allocFreeReg = () => {
        while (usedRegs.has(nextAutoReg & 0xFFFF)) nextAutoReg++;
        const id = nextAutoReg & 0xFFFF;
        usedRegs.add(id);
        nextAutoReg++;
        return id;
    };
    const autoAlloc = (name, typeHint = 'float') => {
        if (symMap.has(name)) return symMap.get(name);
        const regId = allocFreeReg();
        const entry = { reg: regId, slot: 0, type: parseType(typeHint), flags: REG_FLAG.BROADCAST, name, default: typeHint === 'str' ? '' : 0 };
        resolvedRegs.push(entry);
        symMap.set(name, { reg: regId, slot: 0 });
        return { reg: regId, slot: 0 };
    };

    // 0. META_INFO
    {
        const w = new BinaryWriter(128);
        w.str16(blueprint.name || 'danphe-server');
        w.str16(blueprint.version || '1.0.0');
        w.u16(blueprint.port !== undefined ? blueprint.port : 8080);
        w.u16(blueprint.wsPort || 0);
        sections.push({ type: SECTION.META_INFO, data: w.toBuffer() });
    }

    // 1. Declared registers
    for (let i = 0; i < rawRegs.length; i++) {
        const raw = rawRegs[i];
        const r = (typeof raw === 'string') ? { name: raw, type: 'float' } : (raw || {});
        const regId = (r.reg !== undefined ? (r.reg & 0xFFFF) : allocFreeReg());
        const slot = (r.slot || 0) & 0xFF;
        const type = parseType(r.type);
        const rFlags = parseFlags(r);
        if (rFlags & REG_FLAG.PERSIST) flags |= 0x02;
        if (r.name) symMap.set(r.name, { reg: regId, slot });
        resolvedRegs.push({ reg: regId, slot, type, flags: rFlags, name: r.name || '', default: r.default });
    }

    // 2. IO_BINDINGS (before rules so ioMap is populated)
    const ios = Array.isArray(blueprint.io) ? blueprint.io : [];
    if (ios.length > 0) {
        flags |= 0x04;
        const w = new BinaryWriter(256);
        w.u16(ios.length);
        for (let i = 0; i < ios.length; i++) {
            const b = ios[i];
            const id = (b.id !== undefined ? b.id : (i + 1)) & 0xFFFF;
            if (b.name) ioMap.set(b.name, id);
            const target = b.target !== undefined ? resolveRef(b.target, symMap, autoAlloc) : { reg: 0, slot: 0 };
            w.u16(id)
                .u8(parseIoKind(b.kind))
                .u16(target.reg)
                .u8(target.slot)
                .u16(b.port || 0)
                .str16(b.name || '')
                .str16(b.endpoint || '');
        }
        sections.push({ type: SECTION.IO_BINDINGS, data: w.toBuffer() });
    }

    // 3. RULES_VM
    const rules = Array.isArray(blueprint.rules) ? blueprint.rules : [];
    if (rules.length > 0) {
        const w = new BinaryWriter(512);
        w.u16(rules.length);
        for (let i = 0; i < rules.length; i++) {
            const rule = rules[i];
            const ruleId = (rule.id !== undefined ? rule.id : (i + 1)) & 0xFFFF;
            const trigKey = String(rule.on || 'ON_BOOT').toUpperCase();
            const trig = TRIGGER[trigKey];
            if (trig === undefined) throw new Error('Unknown rule trigger: ' + trigKey);
            let argA = 0;
            let argB = 0;
            if (trig === TRIGGER.ON_REG_CHANGE) {
                const ref = resolveRef(rule.watch, symMap, autoAlloc);
                argA = ref.reg;
                argB = ref.slot;
            } else if (trig === TRIGGER.ON_TIMER) {
                argA = (rule.timerId || ruleId) & 0xFFFF;
                argB = rule.intervalMs || 0;
            } else if (trig === TRIGGER.ON_ROUTE) {
                argA = (rule.routeId || 0) & 0xFFFF;
            } else if (trig === TRIGGER.ON_IO_RX) {
                argA = typeof rule.io === 'string' ? (ioMap.get(rule.io) || 0) : (rule.io || 0);
            }

            const ops = Array.isArray(rule.do) ? rule.do : [];
            const body = new BinaryWriter(128);
            body.u16(ops.length);
            for (const step of ops) encodeOp(body, step, symMap, ioMap, autoAlloc);
            const bodyBuf = body.toBuffer();

            w.u16(ruleId).u8(trig).u16(argA).u32(argB).u16(bodyBuf.length).bytes(bodyBuf);
        }
        sections.push({ type: SECTION.RULES_VM, data: w.toBuffer() });
    }

    // 4. ROUTES
    const routes = Array.isArray(blueprint.routes) ? blueprint.routes : [];
    if (routes.length > 0) {
        const w = new BinaryWriter(512);
        w.u16(routes.length);
        for (let i = 0; i < routes.length; i++) {
            const rt = routes[i];
            const routeId = (rt.id !== undefined ? rt.id : (i + 1)) & 0xFFFF;
            const target = rt.target !== undefined ? resolveRef(rt.target, symMap, autoAlloc) : { reg: 0, slot: 0 };
            w.u16(routeId)
                .u8(parseMethod(rt.method))
                .u8(parseRouteAction(rt.action))
                .u16(target.reg)
                .u8(target.slot)
                .u16(rt.ruleId || 0)
                .str16(rt.path || '/');
        }
        sections.push({ type: SECTION.ROUTES, data: w.toBuffer() });
    }

    // 5. STORAGE
    if (blueprint.storage) {
        const st = blueprint.storage;
        const w = new BinaryWriter(128);
        w.u32(st.historianIntervalMs || 0);
        w.u16(st.maxSamples || 256);
        w.str16(st.journalFile || 'state.sjournal');
        const cols = Array.isArray(st.csvColumns) ? st.csvColumns : [];
        w.u16(cols.length);
        for (const c of cols) {
            const ref = resolveRef(c.target || c, symMap, autoAlloc);
            w.u16(ref.reg).u8(ref.slot).str16(c.label || String(c.target || c));
        }
        sections.push({ type: SECTION.STORAGE, data: w.toBuffer() });
    }

    // Emit REG_SCHEMA after all sections so dynamically auto-allocated names are included.
    {
        const w = new BinaryWriter(512);
        w.u16(resolvedRegs.length);
        for (const r of resolvedRegs) {
            w.u16(r.reg).u8(r.slot).u8(r.type).u8(r.flags).str16(r.name);
            if (r.type === REG_TYPE.INT32) w.i32(r.default | 0);
            else if (r.type === REG_TYPE.FLOAT32) w.f32(Number(r.default) || 0);
            else w.str16(r.default !== undefined ? String(r.default) : '');
        }
        sections.splice(1, 0, { type: SECTION.REG_SCHEMA, data: w.toBuffer() });
    }

    // 6. EMBEDDED_UI (ui.dolp + gzipped boot.html)
    if (blueprint.ui) {
        const uiPayload = buildEmbeddedUiPayload(blueprint.ui);
        if (uiPayload) {
            flags |= 0x01;
            sections.push({ type: SECTION.EMBEDDED_UI, data: uiPayload });
        }
    }

    // 7. TABLES
    const tables = Array.isArray(blueprint.tables) ? blueprint.tables : [];
    if (tables.length > 0) {
        const w = new BinaryWriter(256);
        w.u16(tables.length);
        for (const tb of tables) {
            const cols = Array.isArray(tb.columns) ? tb.columns : [];
            w.str16(tb.name || 'records').u16(tb.maxRows || 1000).u8(cols.length & 0xFF);
            for (const col of cols) w.str16(typeof col === 'string' ? col : (col.name || 'col'));
        }
        sections.push({ type: SECTION.TABLES, data: w.toBuffer() });
    }

    // 8. SOURCE_MAP
    const srcMap = Array.isArray(blueprint.sourceMap) ? blueprint.sourceMap : [];
    if (srcMap.length > 0) {
        const w = new BinaryWriter(256);
        w.u16(srcMap.length);
        for (const entry of srcMap) {
            w.u16(entry.id || 0).u8(entry.kind || 1).u16(entry.line || 0)
                .str16(entry.file || 'blueprint.js').str16(entry.label || '');
        }
        sections.push({ type: SECTION.SOURCE_MAP, data: w.toBuffer() });
    }

    // 9. ROUTE_CATALOG
    const catalog = Array.isArray(blueprint.routeCatalog) ? blueprint.routeCatalog : [];
    if (catalog.length > 0) {
        const w = new BinaryWriter(512);
        w.u16(catalog.length);
        for (const item of catalog) {
            w.str16(item.method || 'GET').str16(item.path || '/')
                .str16(item.permission || '').str16(item.table || '')
                .str16(item.file || '').u16(item.line || 0);
        }
        sections.push({ type: SECTION.ROUTE_CATALOG, data: w.toBuffer() });
    }

    // 10. SQL_SCHEMA
    const sqlSchema = Array.isArray(blueprint.sqlSchema) ? blueprint.sqlSchema : [];
    if (sqlSchema.length > 0) {
        const w = new BinaryWriter(2048);
        w.u16(sqlSchema.length);
        for (const ddl of sqlSchema) w.str16(String(ddl || ''));
        sections.push({ type: SECTION.SQL_SCHEMA, data: w.toBuffer() });
    }

    // 11. SQL_PLANS
    const sqlPlans = Array.isArray(blueprint.sqlPlans) ? blueprint.sqlPlans : [];
    if (sqlPlans.length > 0) {
        const w = new BinaryWriter(2048);
        w.u16(sqlPlans.length);
        for (const sp of sqlPlans) {
            w.str16(String(sp.method || 'GET').toUpperCase())
                .str16(sp.path || '/')
                .str16(sp.permission || '')
                .str16(sp.sql || '')
                .u8(Number(sp.writeKind || 0) & 0xFF)
                .str16(Array.isArray(sp.params) ? sp.params.join(',') : (sp.paramsSpec || ''));
        }
        sections.push({ type: SECTION.SQL_PLANS, data: w.toBuffer() });
    }

    // 12. SQL_PLANS_V2
    const sqlPlansV2 = Array.isArray(blueprint.sqlPlansV2) ? blueprint.sqlPlansV2 : [];
    if (sqlPlansV2.length > 0) {
        const w = new BinaryWriter(8192);
        w.u16(sqlPlansV2.length);
        for (const plan of sqlPlansV2) {
            const steps = Array.isArray(plan.steps) ? plan.steps : [];
            w.str16(String(plan.method || 'GET').toUpperCase())
                .str16(plan.path || '/')
                .str16(plan.permission || '')
                .u8(plan.tx ? 1 : 0)
                .str16(Array.isArray(plan.required) ? plan.required.join(',') : (plan.requiredCsv || ''))
                .str16(plan.loopField || '')
                .u8(Number(plan.loopKind || 0) & 0xFF)
                .u8(Number(plan.responseKind || plan.response || 0) & 0xFF)
                .str16(plan.template || '')
                .u16(steps.length);
            for (const step of steps) {
                w.str16(step.sql || '')
                    .u8(Number(step.writeKind || 0) & 0xFF)
                    .str16(Array.isArray(step.params) ? step.params.join(',') : (step.paramsSpec || ''))
                    .u8(step.loop ? 1 : 0)
                    .u8(step.requireRows ? 1 : 0)
                    .u8(Number(step.abortIf || 0) & 0xFF)
                    .u16(Number(step.abortStatus || 0) & 0xFFFF)
                    .str16(step.saveAs || '')
                    .u8(step.returnFlag ? 1 : 0)
                    .u8(step.skipIfNotFound ? 1 : 0)
                    .str16(step.failMessage || '');
            }
        }
        sections.push({ type: SECTION.SQL_PLANS_V2, data: w.toBuffer() });
    }

    // 13. PERMISSIONS
    const permissions = Array.isArray(blueprint.permissions)
        ? blueprint.permissions
        : Object.entries(blueprint.permissions || {}).map(([role, caps]) => ({ role, caps }));
    if (permissions.length > 0) {
        const w = new BinaryWriter(1024);
        w.u16(permissions.length);
        for (const perm of permissions) {
            const capsCsv = Array.isArray(perm.caps) ? perm.caps.join(',') : (perm.capsCsv || '');
            w.str16(String(perm.role || '')).str16(capsCsv);
        }
        sections.push({ type: SECTION.PERMISSIONS, data: w.toBuffer() });
    }

    return assembleDls1(sections, flags);
}

/**
 * Encode an EMBEDDED_UI section payload:
 *   u32 uiDolpLen | uiDolp bytes | u32 bootHtmlGzLen | gzipped boot HTML bytes
 */
function buildEmbeddedUiPayload(ui) {
    if (!ui || typeof ui !== 'object') return null;
    let uiDolp = Buffer.alloc(0);
    if (ui.dolpBuffer && Buffer.isBuffer(ui.dolpBuffer) && ui.dolpBuffer.length > 0) {
        uiDolp = ui.dolpBuffer;
    } else if (ui.dolpPath && fs.existsSync(ui.dolpPath)) {
        uiDolp = fs.readFileSync(ui.dolpPath);
    } else if (typeof ui.dolp === 'string' && fs.existsSync(ui.dolp)) {
        uiDolp = fs.readFileSync(ui.dolp);
    }

    let bootGz = Buffer.alloc(0);
    if (ui.bootHtml) {
        bootGz = zlib.gzipSync(Buffer.isBuffer(ui.bootHtml) ? ui.bootHtml : Buffer.from(String(ui.bootHtml), 'utf8'), { level: 9 });
    } else if (ui.bootHtmlPath && fs.existsSync(ui.bootHtmlPath)) {
        bootGz = zlib.gzipSync(fs.readFileSync(ui.bootHtmlPath), { level: 9 });
    } else if (typeof ui.html === 'string' && fs.existsSync(ui.html)) {
        bootGz = zlib.gzipSync(fs.readFileSync(ui.html), { level: 9 });
    }

    if (uiDolp.length === 0 && bootGz.length === 0) return null;
    const w = new BinaryWriter(uiDolp.length + bootGz.length + 16);
    w.u32(uiDolp.length).bytes(uiDolp);
    w.u32(bootGz.length).bytes(bootGz);
    return w.toBuffer();
}

/**
 * Parse the DLS1 envelope into raw `{ type, payload }` sections.
 * Verifies magic + CRC32 by default.
 */
function decodeSectionEnvelope(buffer, opts = {}) {
    const verify = opts.verify !== false;
    if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
        throw new Error('Invalid DLS1 bundle: too short');
    }
    if (!buffer.subarray(0, 4).equals(MAGIC)) {
        throw new Error('Invalid DLS1 bundle: bad magic (expected DLS1)');
    }
    const version = buffer.readUInt16LE(4);
    const flags = buffer.readUInt16LE(6);
    const count = buffer.readUInt16LE(8);
    const reserved = buffer.readUInt16LE(10);
    const expectedCrc = buffer.readUInt32LE(12);
    if (verify) {
        const actualCrc = crc32(buffer.subarray(16));
        if (actualCrc !== expectedCrc) {
            throw new Error('Corrupt DLS1 bundle: CRC32 mismatch');
        }
    }
    const sections = [];
    let off = 16;
    for (let i = 0; i < count; i++) {
        if (off + 5 > buffer.length) throw new Error('Truncated DLS1 bundle: section header');
        const type = buffer.readUInt8(off);
        const len = buffer.readUInt32LE(off + 1);
        if (off + 5 + len > buffer.length) throw new Error('Truncated DLS1 bundle: section payload');
        const payload = Buffer.from(buffer.subarray(off + 5, off + 5 + len));
        sections.push({ type, payload });
        off += 5 + len;
    }
    return { version, flags, reserved, expectedCrc, sections, consumedBytes: off };
}

/**
 * Decode the full DLS1 bundle into a lightweight runtime program object.
 * (Mirrors ServerDolpDecoder.decode() for the sections consumers need here.)
 */
function decodeDls1(buffer) {
    const env = decodeSectionEnvelope(buffer);
    const program = {
        version: env.version,
        flags: env.flags,
        byteLength: buffer.length,
        meta: { name: 'danphe-server', version: '1.0.0', port: 8080, wsPort: 0 },
        registers: [],
        rules: [],
        routes: [],
        io: [],
        tables: [],
        sourceMap: [],
        routeCatalog: [],
        sqlSchema: [],
        sqlPlans: [],
        sqlPlansV2: [],
        permissions: [],
        storage: null,
        database: null,
        ui: { dolp: Buffer.alloc(0), bootHtmlGz: Buffer.alloc(0) },
        sections: []
    };

    const decodeOp = (r) => {
        const code = r.u8();
        switch (code) {
            case OP.HALT: return { code };
            case OP.SET_INT: return { code, reg: r.u16(), slot: r.u8(), value: r.i32() };
            case OP.SET_FLOAT: return { code, reg: r.u16(), slot: r.u8(), value: r.f32() };
            case OP.SET_STR: return { code, reg: r.u16(), slot: r.u8(), value: r.str16() };
            case OP.COPY_REG: return { code, dstReg: r.u16(), dstSlot: r.u8(), srcReg: r.u16(), srcSlot: r.u8() };
            case OP.ADD_CONST: return { code, reg: r.u16(), slot: r.u8(), delta: r.f32() };
            case OP.MUL_REG: return { code, dstReg: r.u16(), dstSlot: r.u8(), srcReg: r.u16(), srcSlot: r.u8(), factor: r.f32() };
            case OP.ADD_REGS:
            case OP.SUB_REGS: return {
                code, dstReg: r.u16(), dstSlot: r.u8(),
                aReg: r.u16(), aSlot: r.u8(), bReg: r.u16(), bSlot: r.u8()
            };
            case OP.CMP_GT_SKIP:
            case OP.CMP_LT_SKIP:
            case OP.CMP_EQ_SKIP:
            case OP.CMP_NEQ_SKIP: return { code, reg: r.u16(), slot: r.u8(), value: r.f32(), skip: r.u8() };
            case OP.START_TIMER: return { code, timerId: r.u16(), delayMs: r.u32(), repeat: r.u8() !== 0 };
            case OP.CANCEL_TIMER: return { code, timerId: r.u16() };
            case OP.BROADCAST_REG:
            case OP.LOG_SAMPLE: return { code, reg: r.u16(), slot: r.u8() };
            case OP.IO_SEND_REG: return { code, bindingId: r.u16(), reg: r.u16(), slot: r.u8() };
            case OP.IO_SEND_STR: return { code, bindingId: r.u16(), value: r.str16() };
            default: throw new Error('Unknown bytecode op in DLS1: 0x' + code.toString(16));
        }
    };

    for (const { type, payload } of env.sections) {
        program.sections.push({
            type,
            name: SECTION_NAMES[type] || ('0x' + type.toString(16)),
            bytes: payload.length
        });
        const r = new BinaryReader(payload, 0, payload.length);
        try {
            if (type === SECTION.META_INFO) {
                program.meta = { name: r.str16(), version: r.str16(), port: r.u16(), wsPort: r.u16() };
            } else if (type === SECTION.REG_SCHEMA) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    const reg = r.u16();
                    const slot = r.u8();
                    const rType = r.u8();
                    const rFlags = r.u8();
                    const name = r.str16();
                    let defVal;
                    if (rType === REG_TYPE.INT32) defVal = r.i32();
                    else if (rType === REG_TYPE.FLOAT32) defVal = r.f32();
                    else defVal = r.str16();
                    program.registers.push({ reg, slot, type: rType, flags: rFlags, name, default: defVal });
                }
            } else if (type === SECTION.RULES_VM) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    const id = r.u16();
                    const trigger = r.u8();
                    const argA = r.u16();
                    const argB = r.u32();
                    const bodyLen = r.u16();
                    const br = new BinaryReader(payload, r.pos, r.pos + bodyLen);
                    r.pos += bodyLen;
                    const opCount = br.u16();
                    const ops = [];
                    for (let k = 0; k < opCount; k++) ops.push(decodeOp(br));
                    program.rules.push({ id, trigger, argA, argB, ops });
                }
            } else if (type === SECTION.ROUTES) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    program.routes.push({
                        id: r.u16(), method: r.u8(), action: r.u8(),
                        reg: r.u16(), slot: r.u8(), ruleId: r.u16(), path: r.str16()
                    });
                }
            } else if (type === SECTION.IO_BINDINGS) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    program.io.push({
                        id: r.u16(), kind: r.u8(), reg: r.u16(), slot: r.u8(),
                        port: r.u16(), name: r.str16(), endpoint: r.str16()
                    });
                }
            } else if (type === SECTION.STORAGE) {
                const historianIntervalMs = r.u32();
                const maxSamples = r.u16();
                const journalFile = r.str16();
                const colCount = r.u16();
                const csvColumns = [];
                for (let i = 0; i < colCount; i++) {
                    csvColumns.push({ reg: r.u16(), slot: r.u8(), label: r.str16() });
                }
                program.storage = { historianIntervalMs, maxSamples, journalFile, csvColumns };
            } else if (type === SECTION.EMBEDDED_UI) {
                const dolpLen = r.u32();
                const dolp = r.slice(dolpLen);
                const bootLen = r.u32();
                const bootHtmlGz = r.slice(bootLen);
                program.ui = { dolp, bootHtmlGz };
            } else if (type === SECTION.TABLES) {
                const tCount = r.u16();
                for (let i = 0; i < tCount; i++) {
                    const name = r.str16();
                    const maxRows = r.u16();
                    const cCount = r.u8();
                    const columns = [];
                    for (let c = 0; c < cCount; c++) columns.push(r.str16());
                    program.tables.push({ name, maxRows, columns });
                }
            } else if (type === SECTION.SOURCE_MAP) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    program.sourceMap.push({
                        id: r.u16(), kind: r.u8(), line: r.u16(),
                        file: r.str16(), label: r.str16()
                    });
                }
            } else if (type === SECTION.ROUTE_CATALOG) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    program.routeCatalog.push({
                        method: r.str16(), path: r.str16(), permission: r.str16(),
                        table: r.str16(), file: r.str16(), line: r.u16()
                    });
                }
            } else if (type === SECTION.SQL_SCHEMA) {
                const count = r.u16();
                for (let i = 0; i < count; i++) program.sqlSchema.push(r.str16());
            } else if (type === SECTION.SQL_PLANS) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    program.sqlPlans.push({
                        method: r.str16(), path: r.str16(), permission: r.str16(),
                        sql: r.str16(), writeKind: r.u8(), paramsSpec: r.str16()
                    });
                }
            } else if (type === SECTION.SQL_PLANS_V2) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    const plan = {
                        method: r.str16(), path: r.str16(), permission: r.str16(),
                        tx: r.u8() !== 0, required: r.str16().split(',').filter(Boolean),
                        loopField: r.str16(), loopKind: r.u8(), responseKind: r.u8(),
                        template: r.str16(), steps: []
                    };
                    const stepCount = r.u16();
                    for (let k = 0; k < stepCount; k++) {
                        plan.steps.push({
                            sql: r.str16(), writeKind: r.u8(), paramsSpec: r.str16(),
                            loop: r.u8() !== 0, requireRows: r.u8() !== 0,
                            abortIf: r.u8(), abortStatus: r.u16(), saveAs: r.str16(),
                            returnFlag: r.u8() !== 0, skipIfNotFound: r.u8() !== 0,
                            failMessage: r.str16()
                        });
                    }
                    program.sqlPlansV2.push(plan);
                }
            } else if (type === SECTION.PERMISSIONS) {
                const count = r.u16();
                for (let i = 0; i < count; i++) {
                    const role = r.str16();
                    const capsCsv = r.str16();
                    program.permissions.push({ role, capsCsv, caps: capsCsv.split(',').filter(Boolean) });
                }
            } else if (type === SECTION.DATABASE_SEED) {
                const engine = r.str16();
                const targetPath = r.str16();
                const route = r.str16();
                const seed = r.u8() !== 0;
                const dataLen = r.u32();
                const data = r.slice(dataLen);
                program.database = { engine, targetPath, route, seed, bytes: data.length, data };
            }
        } catch (err) {
            // Unknown/additive future sections stay in `program.sections` raw;
            // don't fail the whole inspection for a section this decoder doesn't know.
            if (type <= 0x0E) throw err;
        }
    }
    return program;
}

/**
 * Merge a backend-only DLS1 binary with an embedded frontend (ui.dolp + boot HTML),
 * producing ONE single DLS1 bundle. Existing EMBEDDED_UI is replaced.
 */
function mergeBackendWithUi(backendDolp, uiOpts = {}) {
    const env = decodeSectionEnvelope(backendDolp);
    const uiPayload = buildEmbeddedUiPayload({
        dolpBuffer: uiOpts.uiDolp,
        bootHtml: uiOpts.bootHtml
    });
    const sections = env.sections.filter(s => s.type !== SECTION.EMBEDDED_UI);
    let flags = env.flags;
    if (uiPayload) {
        sections.push({ type: SECTION.EMBEDDED_UI, data: uiPayload });
        flags |= 0x01;
    } else {
        flags &= ~0x01;
    }
    return assembleDls1(sections, flags);
}

/**
 * Encode the DATABASE_SEED payload:
 *   str16 engine | str16 targetPath | str16 route | u8 seed | u32 dataLen | data
 */
function buildDatabaseSeedPayload(db) {
    if (!db || !Buffer.isBuffer(db.data) || db.data.length === 0) return null;
    const w = new BinaryWriter(db.data.length + 128);
    w.str16(db.engine || 'titan')
        .str16(db.targetPath || '')
        .str16(db.route || '')
        .u8(db.seed === false ? 0 : 1)
        .u32(db.data.length)
        .bytes(db.data);
    return w.toBuffer();
}

/**
 * Embed (or replace) the DATABASE_SEED section inside an existing DLS1 bundle.
 */
function embedDatabaseInBundle(bundle, db) {
    const env = decodeSectionEnvelope(bundle);
    const payload = buildDatabaseSeedPayload(db);
    const sections = env.sections.filter(s => s.type !== SECTION.DATABASE_SEED);
    if (payload) sections.push({ type: SECTION.DATABASE_SEED, data: payload });
    return assembleDls1(sections, env.flags);
}

/**
 * Human-friendly summary of a bundle (used in logs + DevServer done payload).
 */
function inspectDls1(buffer) {
    const program = decodeDls1(buffer);
    return {
        valid: true,
        bytes: buffer.length,
        version: program.version,
        flags: program.flags,
        sectionCount: program.sections.length,
        sections: program.sections,
        meta: program.meta,
        registers: program.registers.length,
        rules: program.rules.length,
        routes: program.routes.length,
        tables: program.tables.length,
        sqlSchema: program.sqlSchema.length,
        storage: program.storage ? program.storage.journalFile : null,
        database: program.database ? {
            engine: program.database.engine,
            targetPath: program.database.targetPath,
            route: program.database.route,
            seed: program.database.seed,
            bytes: program.database.bytes
        } : null,
        ui: {
            dolpBytes: program.ui.dolp.length,
            bootHtmlGzBytes: program.ui.bootHtmlGz.length
        }
    };
}

module.exports = {
    MAGIC,
    VERSION_1_0,
    SECTION,
    SECTION_NAMES,
    REG_TYPE,
    REG_FLAG,
    TRIGGER,
    OP,
    ROUTE_METHOD,
    ROUTE_ACTION,
    IO_KIND,
    BinaryWriter,
    BinaryReader,
    crc32,
    verifyDls1Header,
    assembleDls1,
    compileServerDolp,
    buildEmbeddedUiPayload,
    decodeSectionEnvelope,
    decodeDls1,
    mergeBackendWithUi,
    buildDatabaseSeedPayload,
    embedDatabaseInBundle,
    inspectDls1
};
