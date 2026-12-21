'use strict';

/**
 * mcu/bundle.js
 * Builds ONE single DLS1 `.dolp` bundle per MCU firmware:
 *
 *   server.dolp (DLS1)
 *   ├─ META_INFO / REG_SCHEMA / RULES_VM / ROUTES / IO_BINDINGS / STORAGE /
 *   │  TABLES / SQL_SCHEMA / SQL_PLANS / PERMISSIONS   (backend)
 *   └─ EMBEDDED_UI = ui.dolp + gzipped boot.html.gz    (frontend)
 *
 * Two ways to describe the bundle in `mcu.flash.json`:
 *
 * 1. `bundle` block (preferred):
 *    "bundle": {
 *      "name": "solar", "version": "1.0.0", "port": 80,
 *      "blueprint": "path/to/app.blueprint.js",
 *      "registers": [...], "rules": [...], "routes": [...],
 *      "tables": [...], "storage": { ... },
 *      "ui": { "dolp": "dist/app.dolp", "html": "captured/index.html", "css": "captured/dolphincss.css" }
 *    }
 *
 * 2. Legacy `assets` list (solar style): the HTML is taken as bootHtml, CSS is
 *    inlined into it, the `DOLP` asset becomes ui.dolp, and the DLS1
 *    `*.server.dolp` asset supplies the backend sections. They are fused into
 *    one DLS1 bundle instead of being served as separate files.
 */

const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const {
    verifyDls1Header,
    compileServerDolp,
    mergeBackendWithUi,
    embedDatabaseInBundle,
    inspectDls1
} = require('./dls1');
const { buildModel } = require('./model');

const DEFAULT_MAX_DB_BYTES = 1024 * 1024;
const DB_AUTO_FILES = ['titan_data.wal'];

const BACKEND_FIELDS = [
    'registers', 'rules', 'routes', 'io', 'storage', 'tables',
    'sourceMap', 'routeCatalog', 'sqlSchema', 'sqlPlans', 'sqlPlansV2', 'permissions'
];

const noop = () => {};

function verifyTitanWal(buf) {
    return Boolean(buf && buf.length >= 2 && buf[0] === 0xBD && buf[1] === 0xAA);
}

function verifySqliteHeader(buf) {
    if (!buf || buf.length < 16) return false;
    return buf.toString('latin1', 0, 16) === 'SQLite format 3\u0000';
}

function verifyDbHeader(buf, engine) {
    if (engine === 'titan') return verifyTitanWal(buf);
    if (engine === 'sqlite') return verifySqliteHeader(buf);
    return true;
}

/** Resolve the DB to embed: `config.database` or auto-detected titan_data.wal. */
function resolveDatabase(config, projectDir, baseDir) {
    const cfg = config && config.database;
    if (cfg === false) return null;
    if (typeof cfg === 'string') return { engine: 'titan', file: cfg };
    if (cfg && typeof cfg === 'object') {
        if (cfg.enabled === false) return null;
        return Object.assign({ engine: 'titan' }, cfg);
    }
    const dirs = [projectDir, baseDir].filter(Boolean);
    for (const name of DB_AUTO_FILES) {
        for (const dir of dirs) {
            const p = path.join(dir, name);
            if (fs.existsSync(p)) return { engine: 'titan', file: p };
        }
    }
    return null;
}

function resolveDatabaseFile(dbCfg, baseDir) {
    if (!dbCfg || !dbCfg.file) return null;
    const abs = resolvePath(dbCfg.file, baseDir);
    return fs.existsSync(abs) ? abs : null;
}

/** Read + validate one database file for embedding in the DLS1 bundle. */
function readDatabase(dbCfg, baseDir, log = noop) {
    const abs = resolveDatabaseFile(dbCfg, baseDir);
    if (!abs) throw new Error(`Database file not found: ${dbCfg.file}`);
    const data = fs.readFileSync(abs);
    const engine = String(dbCfg.engine || 'titan').toLowerCase();
    const maxBytes = Number(dbCfg.maxBytes) > 0 ? Number(dbCfg.maxBytes) : DEFAULT_MAX_DB_BYTES;
    if (data.length > maxBytes) {
        throw new Error(`Database ${path.basename(abs)} is ${data.length} B (limit ${maxBytes} B)`);
    }
    if (!verifyDbHeader(data, engine)) {
        log(`WARN: ${path.basename(abs)} does not look like a ${engine} database - embedding anyway`, 'err');
    }
    const safeName = path.basename(abs).replace(/[^A-Za-z0-9._-]+/g, '_');
    return {
        engine,
        file: abs,
        data,
        sourceSize: data.length,
        targetPath: dbCfg.targetPath || `/${safeName}`,
        route: dbCfg.route || `/${safeName}`,
        seed: dbCfg.seed !== false,
        maxBytes
    };
}

function resolvePath(p, baseDir) {
    return path.isAbsolute(p) ? p : path.resolve(baseDir || process.cwd(), p);
}

function isDls1(buf) {
    return Boolean(buf && buf.length >= 4 &&
        buf[0] === 0x44 && buf[1] === 0x4C && buf[2] === 0x53 && buf[3] === 0x31);
}

function isDolp(buf) {
    return Boolean(buf && buf.length >= 4 &&
        buf[0] === 0x44 && buf[1] === 0x4F && buf[2] === 0x4C && buf[3] === 0x50);
}

function maybeGunzip(buf) {
    if (buf && buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
        try { return zlib.gunzipSync(buf); } catch (_) { return buf; }
    }
    return buf;
}

/**
 * Inline a DolphinCSS stylesheet into the HTML boot page so the frontend is
 * fully self-contained inside the single bundle (no separate /dolphincss.css
 * asset needed on the MCU).
 */
function inlineCssIntoHtml(html, css) {
    if (!html || !css) return html;
    const styleTag = `<style>\n${css}\n</style>`;
    let replaced = false;
    const out = String(html).replace(
        /<link\b[^>]*href=["'][^"']*dolphin[-_]?css\.css[^"']*["'][^>]*>/gi,
        () => { replaced = true; return styleTag; }
    );
    return replaced ? out : html;
}

/**
 * Resolve + read the frontend sources from a `ui` config block.
 *   { dolp, dolpPath, html, htmlPath, bootHtml, bootHtmlPath, css, cssPath }
 */
function extractUi(ui, baseDir, log = noop) {
    const cfg = ui || {};
    const metrics = { htmlBytes: 0, cssBytes: 0, cssInlined: false, dolpBytes: 0 };

    let bootHtml = null;
    const inlineHtml = (typeof cfg.bootHtml === 'string' && cfg.bootHtml.includes('<')) ? cfg.bootHtml : null;
    const htmlPath = cfg.html || cfg.htmlPath || cfg.bootHtmlPath ||
        (typeof cfg.bootHtml === 'string' && !cfg.bootHtml.includes('<') ? cfg.bootHtml : null);
    if (htmlPath) {
        const abs = resolvePath(htmlPath, baseDir);
        if (!fs.existsSync(abs)) throw new Error(`Bundle UI HTML not found: ${abs}`);
        bootHtml = fs.readFileSync(abs, 'utf8');
    } else if (inlineHtml) {
        bootHtml = inlineHtml;
    }
    if (bootHtml && bootHtml.startsWith('\u001f\u008b')) {
        bootHtml = zlib.gunzipSync(Buffer.from(bootHtml, 'latin1')).toString('utf8');
    }

    const cssPath = cfg.css || cfg.cssPath;
    if (cssPath) {
        const abs = resolvePath(cssPath, baseDir);
        if (!fs.existsSync(abs)) throw new Error(`Bundle UI CSS not found: ${abs}`);
        const css = fs.readFileSync(abs, 'utf8');
        metrics.cssBytes = Buffer.byteLength(css);
        if (bootHtml) {
            const before = bootHtml;
            bootHtml = inlineCssIntoHtml(bootHtml, css);
            metrics.cssInlined = bootHtml !== before;
            if (!metrics.cssInlined) log('WARN: bundle UI CSS was not linked from boot HTML (no dolphincss <link> found)', 'err');
        }
    }
    if (bootHtml) metrics.htmlBytes = Buffer.byteLength(bootHtml);

    let uiDolp = null;
    const dolpPath = cfg.dolp || cfg.dolpPath || cfg.uiDolp;
    if (dolpPath) {
        const abs = resolvePath(dolpPath, baseDir);
        if (!fs.existsSync(abs)) throw new Error(`Bundle UI .dolp not found: ${abs}`);
        uiDolp = fs.readFileSync(abs);
        if (!isDolp(uiDolp)) log(`WARN: ${path.basename(abs)} does not start with DOLP magic`, 'err');
    } else if (Buffer.isBuffer(cfg.dolpBuffer)) {
        uiDolp = cfg.dolpBuffer;
    }
    if (uiDolp) metrics.dolpBytes = uiDolp.length;

    return { uiDolp, bootHtml, metrics };
}

/** Normalize ui paths that came from a blueprint module located elsewhere. */
function normalizeBlueprintUi(ui, baseDir, log) {
    if (!ui || typeof ui !== 'object') return null;
    const extracted = extractUi(ui, baseDir, log);
    if (!extracted.uiDolp && !extracted.bootHtml) return null;
    return {
        ui: { dolpBuffer: extracted.uiDolp || undefined, bootHtml: extracted.bootHtml || undefined },
        metrics: extracted.metrics
    };
}

/**
 * Build a backend blueprint object from `bundle` config (+ optional model
 * vocabulary) when no explicit blueprint module was given.
 */
function buildBlueprintFromConfig(config, bundleCfg, { projectDir, log }) {
    let bp = {};
    let bpDir = projectDir;

    if (bundleCfg.blueprint && typeof bundleCfg.blueprint === 'string') {
        const abs = resolvePath(bundleCfg.blueprint, projectDir);
        if (!fs.existsSync(abs)) throw new Error(`Bundle blueprint not found: ${abs}`);
        delete require.cache[require.resolve(abs)];
        const mod = require(abs);
        const raw = (mod && mod.default) ? mod.default : mod;
        bp = Object.assign({}, raw);
        bpDir = path.dirname(abs);
    } else if (bundleCfg.blueprint && typeof bundleCfg.blueprint === 'object') {
        bp = Object.assign({}, bundleCfg.blueprint);
    }

    // Inline backend fields from the `bundle` block override / fill the blueprint.
    for (const field of BACKEND_FIELDS) {
        if (bundleCfg[field] !== undefined && (bp[field] === undefined || field === 'ui')) {
            bp[field] = bundleCfg[field];
        }
    }

    // Derive registers from the project's model vocabulary if none supplied.
    if (!Array.isArray(bp.registers) || bp.registers.length === 0) {
        let model = null;
        try { model = buildModel(config, projectDir, log); } catch (err) {
            log(`WARN: model vocabulary unavailable: ${err.message}`, 'err');
        }
        if (model && model.keys.length > 0) {
            const seen = new Set();
            const regs = [];
            for (const k of model.keys) {
                const isNum = String(k.type).toLowerCase() === 'number';
                let def = k.init;
                if (isNum) {
                    const n = Number(def);
                    def = Number.isFinite(n) ? n : 0;
                }
                regs.push({ name: k.key, type: isNum ? 'float' : 'str', default: def, persist: true });
                seen.add(k.key);
            }
            for (const r of model.registers) {
                if (seen.has(r.name)) continue;
                seen.add(r.name);
                regs.push({ reg: r.reg, name: r.name, type: 'float' });
            }
            bp.registers = regs;
        }
    }

    const finalName = bundleCfg.name || bp.name || config.name || 'danphe-app';
    bp.name = finalName;
    bp.version = bundleCfg.version || bp.version || '1.0.0';
    if (bundleCfg.port !== undefined) bp.port = bundleCfg.port;
    else if (bp.port === undefined) bp.port = 80;

    if (!bp.storage && Array.isArray(bp.registers) && bp.registers.length > 0) {
        const colRegs = bp.registers
            .map(r => (typeof r === 'string' ? r : (r && r.name)))
            .filter(Boolean)
            .slice(0, 6);
        if (colRegs.length > 0) {
            bp.storage = {
                historianIntervalMs: 0,
                maxSamples: 256,
                journalFile: `${String(finalName).replace(/[^A-Za-z0-9._-]+/g, '_')}.sjournal`,
                csvColumns: colRegs.map(name => ({ target: name, label: String(name).split('::').pop() }))
            };
        }
    }
    if (!Array.isArray(bp.routes) || bp.routes.length === 0) {
        bp.routes = [
            { id: 1, method: 'GET', path: '/health', action: 'HEALTH' },
            { id: 2, method: 'GET', path: '/api/state', action: 'READ_SNAPSHOT' }
        ];
        if (bp.storage) bp.routes.push({ id: 3, method: 'GET', path: '/api/export.csv', action: 'EXPORT_CSV' });
    }

    return { bp, bpDir };
}

/**
 * Inspect a legacy `assets` list: pick out the HTML, CSS, UI `.dolp` and DLS1
 * backend `.server.dolp` so they can be fused into one single bundle.
 */
function detectLegacyAssets(assetList, baseDir, log = noop) {
    const pieces = {
        html: null, htmlFile: null,
        css: null, cssFile: null,
        uiDolp: null, uiDolpFile: null,
        backend: null, backendFile: null,
        consumed: new Set()
    };
    for (const asset of (assetList || [])) {
        if (!asset || !asset.file) continue;
        const abs = resolvePath(asset.file, baseDir);
        if (!fs.existsSync(abs)) throw new Error(`Asset file not found: ${abs}`);
        const raw = maybeGunzip(fs.readFileSync(abs));
        const base = path.basename(abs).toLowerCase();
        const route = String(asset.route || '');

        if (isDls1(raw)) {
            pieces.backend = raw;
            pieces.backendFile = abs;
            pieces.consumed.add(abs);
        } else if (isDolp(raw)) {
            pieces.uiDolp = raw;
            pieces.uiDolpFile = abs;
            pieces.consumed.add(abs);
        } else if (base.endsWith('.css') || /\.css(\?|$)/i.test(route)) {
            pieces.css = raw.toString('utf8');
            pieces.cssFile = abs;
            pieces.consumed.add(abs);
        } else if (base.endsWith('.html') || base.endsWith('.htm') || route === '/' || /\.html?(\?|$)/i.test(route)) {
            pieces.html = raw.toString('utf8');
            pieces.htmlFile = abs;
            pieces.consumed.add(abs);
        }
    }
    if (pieces.html && pieces.css) {
        const before = pieces.html;
        pieces.html = inlineCssIntoHtml(pieces.html, pieces.css);
        if (pieces.html === before) log('WARN: legacy CSS asset was not linked from HTML (no dolphincss <link> found)', 'err');
    }
    return pieces;
}

/**
 * Build the single DLS1 bundle for an MCU build.
 *
 * @param {{ config:object, projectDir:string, baseDir:string, outDir:string, log?:function }} opts
 * @returns {{ asset:object, buffer:Buffer, info:object, meta:object, consumed:Set<string> }}
 */
function buildBundle(opts = {}) {
    const log = opts.log || noop;
    const config = opts.config || {};
    const projectDir = opts.projectDir || process.cwd();
    const baseDir = opts.baseDir || projectDir;
    const outDir = opts.outDir || path.join(__dirname, 'build');
    const bundleCfg = (config.bundle && typeof config.bundle === 'object') ? config.bundle : null;

    let bundleBuf = null;
    let consumed = new Set();
    let meta = { mode: 'compiled', blueprint: null, ui: null };

    if (bundleCfg) {
        const { bp, bpDir } = buildBlueprintFromConfig(config, bundleCfg, { projectDir, log });
        if (bundleCfg.ui) {
            const extracted = extractUi(bundleCfg.ui, baseDir, log);
            if (extracted.uiDolp || extracted.bootHtml) {
                bp.ui = { dolpBuffer: extracted.uiDolp || undefined, bootHtml: extracted.bootHtml || undefined };
            }
            meta.ui = extracted.metrics;
        } else if (bp.ui) {
            const normalized = normalizeBlueprintUi(bp.ui, bpDir || baseDir, log);
            if (normalized) {
                bp.ui = normalized.ui;
                meta.ui = normalized.metrics;
            } else {
                delete bp.ui;
            }
        }
        bundleBuf = compileServerDolp(bp);
        meta.mode = 'compiled';
        meta.blueprint = bp.name;
    } else {
        const pieces = detectLegacyAssets(config.assets, baseDir, log);
        consumed = pieces.consumed;
        if (pieces.backend && (pieces.uiDolp || pieces.html)) {
            bundleBuf = mergeBackendWithUi(pieces.backend, {
                uiDolp: pieces.uiDolp,
                bootHtml: pieces.html
            });
            meta.mode = 'merged';
            meta.ui = {
                htmlBytes: pieces.html ? Buffer.byteLength(pieces.html) : 0,
                cssBytes: pieces.css ? Buffer.byteLength(pieces.css) : 0,
                cssInlined: Boolean(pieces.html && pieces.css),
                dolpBytes: pieces.uiDolp ? pieces.uiDolp.length : 0
            };
        } else if (pieces.backend) {
            bundleBuf = pieces.backend;
            meta.mode = 'existing';
        } else if (pieces.uiDolp || pieces.html) {
            const { bp } = buildBlueprintFromConfig(config, {}, { projectDir, log });
            bp.ui = { dolpBuffer: pieces.uiDolp || undefined, bootHtml: pieces.html || undefined };
            bundleBuf = compileServerDolp(bp);
            meta.mode = 'compiled';
            meta.blueprint = bp.name;
            meta.ui = {
                htmlBytes: pieces.html ? Buffer.byteLength(pieces.html) : 0,
                cssBytes: pieces.css ? Buffer.byteLength(pieces.css) : 0,
                cssInlined: Boolean(pieces.html && pieces.css),
                dolpBytes: pieces.uiDolp ? pieces.uiDolp.length : 0
            };
        } else {
            log('Bundle  : no bundle inputs found (set "bundle" in mcu.flash.json or provide html + .dolp assets)', 'err');
            return null;
        }
    }

    // Optional default DB bytes embedded INSIDE the same DLS1 bundle.
    let database = null;
    let embeddedDbInfo = null;
    const dbCfg = (bundleCfg && bundleCfg.database !== undefined)
        ? (bundleCfg.database && bundleCfg.database.enabled !== false && bundleCfg.database !== true
            ? Object.assign({ engine: 'titan' }, bundleCfg.database)
            : (bundleCfg.database === false ? null : resolveDatabase(config, projectDir, baseDir)))
        : resolveDatabase(config, projectDir, baseDir);
    if (dbCfg) {
        try {
            database = readDatabase(dbCfg, baseDir, log);
            bundleBuf = embedDatabaseInBundle(bundleBuf, database);
            log(`DB      : ${path.basename(database.file)} (${database.sourceSize} B, ${database.engine}) embedded as DLS1 DATABASE_SEED section`, 'out');
        } catch (err) {
            log(`WARN: database not embedded: ${err.message}`, 'err');
            database = null;
        }
    }

    if (!verifyDls1Header(bundleBuf)) {
        throw new Error('Bundle builder produced a file without DLS1 magic');
    }
    const info = inspectDls1(bundleBuf);
    if (info.database) {
        embeddedDbInfo = {
            kind: 'database',
            engine: info.database.engine,
            file: database ? database.file : null,
            sourceSize: info.database.bytes,
            bytes: info.database.bytes,
            route: info.database.route,
            targetPath: info.database.targetPath,
            seed: info.database.seed
        };
        database = Object.assign({}, database || {}, embeddedDbInfo);
    }

    const safeName = String(bundleCfg && bundleCfg.name || config.name || 'mcu')
        .replace(/[^A-Za-z0-9._-]+/g, '_');
    const outPath = (bundleCfg && bundleCfg.out)
        ? resolvePath(bundleCfg.out, baseDir)
        : path.join(outDir, `${safeName}.server.dolp`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, bundleBuf);

    const asset = {
        id: 'dolp_bundle',
        arrayName: 'MCU_DOLP_BUNDLE',
        lenName: 'MCU_DOLP_BUNDLE_LEN',
        bytes: bundleBuf,
        sourceSize: bundleBuf.length,
        gzip: false,
        route: (bundleCfg && bundleCfg.route) || '/server.dolp',
        contentType: 'application/octet-stream',
        file: outPath,
        magic: true,
        kind: 'bundle'
    };

    return { asset, buffer: bundleBuf, info, meta, database, consumed };
}

module.exports = {
    buildBundle,
    extractUi,
    inlineCssIntoHtml,
    detectLegacyAssets,
    verifyTitanWal,
    verifySqliteHeader,
    verifyDbHeader,
    resolveDatabase,
    readDatabase,
    isDls1,
    isDolp,
    DEFAULT_MAX_DB_BYTES,
    DB_AUTO_FILES
};
