'use strict';

/**
 * mcu/model.js
 * Builds the MCU "live vocabulary" for a project, so the generated sketch knows
 * which live keys / register schema / actions exist — WITHOUT any hand-written sketch.
 *
 * Vocabulary sources (declared in `mcu.flash.json` -> `model`):
 *   model.module      + model.sharedModel / model.sessionModel / model.txKeyMap
 *                     -> require() the project module and read its exports
 *   model.sharedModel / model.sessionModel / model.txKeyMap
 *                     -> inline objects
 *   model.registers   -> `.dolphin` register files (register NAME = 0xADDR;)
 *   model.bus         -> { "0x2001": "solar::totalKw" }  bus-address -> live key
 *
 * Output:
 *   { keys: [{ key, section, field, type, init }], registers: [{ name, reg }],
 *     busMap: [{ reg, key }], actions: [name], sources }
 */

const fs   = require('fs');
const path = require('path');

const REGISTER_RE = /register\s+([A-Za-z0-9_]+)\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;/g;

/** Extract `register NAME = 0xADDR;` declarations from Titan DSL text. */
function parseDolphinRegisters(text) {
    const out = [];
    const seen = new Set();
    let m;
    REGISTER_RE.lastIndex = 0;
    while ((m = REGISTER_RE.exec(text)) !== null) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        out.push({
            name: m[1],
            reg: m[2].startsWith('0x') || m[2].startsWith('0X')
                ? parseInt(m[2].slice(2), 16)
                : parseInt(m[2], 10)
        });
    }
    return out;
}

function parseNumber(v) {
    if (typeof v === 'number') return v;
    const s = String(v == null ? '' : v).trim();
    if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s.slice(2), 16);
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    return NaN;
}

function inferType(v) {
    return typeof v === 'number' ? 'number' : 'string';
}

/** Flatten `{ section: { field: value } }` -> `{ 'section::field': value }`. */
function flattenModel(model) {
    const flat = {};
    if (!model || typeof model !== 'object') return flat;
    for (const [section, fields] of Object.entries(model)) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
        for (const [field, val] of Object.entries(fields)) {
            if (val !== null && typeof val === 'object') continue;
            flat[`${section}::${field}`] = val;
        }
    }
    return flat;
}

function resolveModule(moduleName, projectDir) {
    const abs = path.isAbsolute(moduleName) ? moduleName : path.join(projectDir, moduleName);
    return require(abs);
}

/**
 * @param {object} config    `mcu.flash.json` contents
 * @param {string} projectDir
 * @param {function} [log]
 */
function buildModel(config, projectDir, log = () => {}) {
    const cfg = (config && config.model) || {};
    const sources = [];
    const warnings = [];

    // ── 1. Read the project's model exports ─────────────────────────────────
    let sharedModel  = null;
    let sessionModel = null;
    let txKeyMap     = null;
    let appLogic     = null;

    const moduleName = cfg.module || config.modelModule;
    if (moduleName) {
        try {
            const mod = resolveModule(moduleName, projectDir);
            sharedModel  = mod[cfg.sharedModel  || 'sharedModel']  || mod.SOLAR_SHARED_MODEL  || null;
            sessionModel = mod[cfg.sessionModel || 'sessionModel'] || mod.SOLAR_SESSION_MODEL || null;
            txKeyMap     = mod[cfg.txKeyMap     || 'txKeyMap']     || mod.TX_KEY_MAP          || null;
            appLogic     = mod[cfg.actions               ]         || mod.appLogic           || null;
            sources.push(`module:${moduleName}`);
        } catch (e) {
            warnings.push(`model.module '${moduleName}' could not be loaded: ${e.message}`);
        }
    }
    if (cfg.sharedModel  && typeof cfg.sharedModel  === 'object') { sharedModel  = cfg.sharedModel;  sources.push('sharedModel'); }
    if (cfg.sessionModel && typeof cfg.sessionModel === 'object') { sessionModel = cfg.sessionModel; sources.push('sessionModel'); }
    if (cfg.txKeyMap     && typeof cfg.txKeyMap     === 'object') { txKeyMap     = cfg.txKeyMap;     sources.push('txKeyMap'); }

    const defaults = Object.assign({}, flattenModel(sharedModel), flattenModel(sessionModel));

    // ── 2. Collect live keys ────────────────────────────────────────────────
    const keys = new Map();
    const addKey = (key, type, init) => {
        const k = String(key || '').trim();
        if (!k) return;
        const parts = k.split('::');
        const entry = {
            key: k,
            section: parts.length > 1 ? parts[0] : '',
            field: parts[parts.length - 1],
            type: type || 'string',
            init: init === undefined || init === null ? '' : String(init)
        };
        if (keys.has(k)) {
            if (entry.init !== '') keys.get(k).init = entry.init;
            if (entry.type) keys.get(k).type = entry.type;
            return;
        }
        keys.set(k, entry);
    };

    if (txKeyMap && typeof txKeyMap === 'object') {
        for (const [key, def] of Object.entries(txKeyMap)) {
            const type = Array.isArray(def)
                ? (String(def[2]).toLowerCase() === 'number' ? 'number' : 'string')
                : inferType(def);
            const init = defaults[key] !== undefined ? defaults[key] : '';
            addKey(key, type, init);
        }
    }
    for (const [key, val] of Object.entries(defaults)) {
        addKey(key, inferType(val), val);
    }

    // ── 3. Register schema (Titan DSL files) ────────────────────────────────
    const registers = [];
    const regSeen = new Set();
    const regFiles = []
        .concat(cfg.registers || [])
        .concat(config.registers || []);
    for (const rel of regFiles) {
        const abs = path.isAbsolute(rel) ? rel : path.join(projectDir, rel);
        if (!fs.existsSync(abs)) {
            warnings.push(`register file not found: ${abs}`);
            continue;
        }
        for (const r of parseDolphinRegisters(fs.readFileSync(abs, 'utf8'))) {
            if (regSeen.has(r.reg)) continue;
            regSeen.add(r.reg);
            registers.push(r);
        }
        sources.push(`registers:${path.basename(abs)}`);
    }

    // ── 4. Bus map (hardware address -> live key) ───────────────────────────
    const busMap = [];
    for (const [addr, key] of Object.entries(cfg.bus || {})) {
        const reg = parseNumber(addr);
        if (!Number.isFinite(reg)) { warnings.push(`model.bus bad address '${addr}'`); continue; }
        if (!keys.has(String(key))) { warnings.push(`model.bus key '${key}' is not in the model vocabulary`); continue; }
        busMap.push({ reg, key: String(key) });
    }
    if (busMap.length) sources.push('bus');

    // ── 5. Actions ──────────────────────────────────────────────────────────
    let actions = [];
    if (Array.isArray(cfg.actions)) actions = cfg.actions.map(String);
    else if (appLogic && typeof appLogic === 'object') actions = Object.keys(appLogic);
    // Actions that directly set a live key are always available.
    for (const k of keys.keys()) actions.push(k);
    actions = Array.from(new Set(actions)).filter(Boolean);

    const model = {
        keys: Array.from(keys.values()),
        registers,
        busMap,
        actions,
        sources,
        warnings
    };

    for (const w of warnings) log(`WARN: ${w}`, 'err');
    log(`Model  : ${model.keys.length} live key(s), ${registers.length} register(s), ${busMap.length} bus binding(s), ${actions.length} action(s)`);
    if (sources.length) log(`Sources: ${sources.join(', ')}`);

    return model;
}

/** Empty model — used when the project declares no vocabulary. */
function emptyModel() {
    return { keys: [], registers: [], busMap: [], actions: [], sources: [], warnings: [] };
}

module.exports = { buildModel, emptyModel, parseDolphinRegisters, flattenModel, inferType };
