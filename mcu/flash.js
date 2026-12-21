'use strict';

/**
 * mcu/flash.js
 * MCU `.dolp` flash pipeline: bake assets -> PROGMEM `mcu.h` -> generate sketch ->
 * `arduino-cli compile` -> `arduino-cli upload`.
 *
 * The single DLS1 `.dolp` bundle (frontend + backend + DB data) is baked straight
 * into the sketch, so one upload carries the full app (solar pattern).
 *
 * CLI:
 *   node mcu/flash.js --project <dir> --board esp8266 [--port COM4] [--compile-only]
 *   node mcu/flash.js <projectDir> <board> [port]
 */

const fs   = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const { getBoard } = require('./boards');
const { bakeHeader, toCIdent } = require('./bake');
const { buildBundle, resolveDatabase } = require('./bundle');
const { generateSketch } = require('./sketch');

const ARDUINO_CLI      = process.env.ARDUINO_CLI || 'arduino-cli';
const DEFAULT_OUT_DIR  = path.join(__dirname, 'build');
const CONFIG_FILES     = ['mcu.flash.json', 'flash.json'];

const noop = () => {};

/** Load a project flash config (`mcu.flash.json` / `flash.json`) if present. */
function loadConfig(projectDir) {
    const dir = projectDir || process.cwd();
    for (const f of CONFIG_FILES) {
        const p = path.join(dir, f);
        if (fs.existsSync(p)) {
            const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
            cfg.__configPath = p;
            return cfg;
        }
    }
    return null;
}

/** Spawn a command, streaming stdout/stderr line-by-line to `log`. Resolves { code }. */
function runStream(cmd, args, { cwd, log = noop } = {}) {
    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(cmd, args, { cwd, shell: false });
        } catch (err) {
            return reject(err);
        }
        const emit = (chunk, stream) => {
            String(chunk).split(/\r?\n/).forEach(line => {
                if (line.length) log(line, stream);
            });
        };
        child.stdout.on('data', d => emit(d, 'out'));
        child.stderr.on('data', d => emit(d, 'err'));
        child.on('error', err => reject(err));
        child.on('close', code => resolve({ code }));
    });
}

async function ensureToolchain(log = noop) {
    const { code } = await runStream(ARDUINO_CLI, ['version'], { log });
    if (code !== 0) {
        throw new Error(`'${ARDUINO_CLI}' not found. Install: https://arduino.github.io/arduino-cli/latest/installation/`);
    }
}

/**
 * Bake assets + write `mcu.h` + the sketch. No toolchain needed.
 */
function buildFirmware(options = {}) {
    const log = options.log || noop;
    const projectDir = options.projectDir || process.cwd();
    const config = options.config || loadConfig(projectDir);
    if (!config) {
        throw new Error(`No flash config found in ${projectDir} (expected ${CONFIG_FILES.join(' / ')})`);
    }

    const boardName = options.board || config.board;
    const board = getBoard(boardName);
    if (!board) {
        const { boardNames } = require('./boards');
        throw new Error(`Unknown board '${boardName}'. Supported: ${boardNames().join(', ')}`);
    }

    const name = config.name || path.basename(projectDir);
    // An explicitly selected board (dashboard/CLI) drives the sketch template;
    // config.sketchTemplate is only a fallback when the board came from config.
    const template = options.board ? board.template : (config.sketchTemplate || board.template);
    const outDir = options.outDir || DEFAULT_OUT_DIR;
    const sketchName = `${name}_sketch`;
    const sketchDir = path.join(outDir, sketchName);
    const baseDir = config.baseDir ? path.resolve(projectDir, config.baseDir) : projectDir;

    // ── Single DLS1 `.dolp` bundle (frontend + backend + DB) ──────────────────
    // Everything the device serves is compiled/fused into ONE DLS1 `server.dolp`
    // (EMBEDDED_UI frontend + RULES_VM/ROUTES/etc. backend + optional DB seed)
    // and baked as a single PROGMEM array `MCU_DOLP_BUNDLE`.
    const builtBundle = buildBundle({
        config,
        projectDir,
        baseDir,
        outDir,
        log
    });
    if (!builtBundle) {
        throw new Error('No DLS1 bundle inputs found. Add a "bundle" block or legacy ui assets (html + css + app.dolp + server.dolp) to mcu.flash.json');
    }
    const assets = [builtBundle.asset];
    const info = builtBundle.info;
    const database = builtBundle.database || null;

    log(`Bundle  : ${builtBundle.asset.file} (${builtBundle.buffer.length} B, DLS1, mode=${builtBundle.meta.mode})`);
    log(`Sections: ${info.sections.map(s => s.name).join(', ')}`);
    log(`UI      : boot.html.gz ${info.ui.bootHtmlGzBytes} B + ui.dolp ${info.ui.dolpBytes} B`);
    log(`Backend : ${info.registers} regs, ${info.rules} rules, ${info.routes} routes, ${info.tables} tables, ${info.sqlSchema} sql`);
    if (info.database) {
        log(`DB      : ${info.database.engine} ${info.database.bytes} B (embedded, route=${info.database.route || 'n/a'})`);
    }

    fs.mkdirSync(sketchDir, { recursive: true });
    const headerPath = path.join(sketchDir, 'mcu.h');
    fs.writeFileSync(headerPath, bakeHeader(assets, { guardName: `MCU_${toCIdent(name)}_H` }), 'utf8');

    const inoPath = path.join(sketchDir, `${sketchName}.ino`);
    fs.writeFileSync(inoPath, generateSketch({
        name,
        template,
        assets,
        wifi: config.wifi,
        bundle: { info, database }
    }), 'utf8');

    const totalBytes = assets.reduce((sum, a) => sum + a.bytes.length, 0);
    log(`Sketch  : ${inoPath}`);
    log(`Header  : ${headerPath}`);
    log(`PROGMEM : ${totalBytes} bytes (${(totalBytes / 1024).toFixed(1)} KB)`);
    for (const a of assets) {
        const tag = a.gzip ? 'gzip' : 'raw';
        const dls1 = a.magic === true ? ' DLS1' : (a.magic === false ? ' (bad DLS1!)' : '');
        log(`  - ${a.route} <- ${path.basename(a.file)} (${a.sourceSize} B -> ${a.bytes.length} B, ${tag})${dls1}`);
    }

    return {
        name,
        board,
        template,
        sketchDir,
        sketchName,
        inoPath,
        headerPath,
        assets,
        bundle: info,
        bundlePath: builtBundle.asset.file,
        database,
        totalBytes
    };
}

async function compileFirmware({ sketchDir, fqbn, outDir, buildPath, log = noop }) {
    if (outDir) fs.mkdirSync(outDir, { recursive: true });
    // Isolate the build dir. arduino-cli's default is a shared OS-temp sketch
    // cache (%LOCALAPPDATA%\arduino\sketches\<hash>), which a concurrent run can
    // lock ("build.options.json: Access is denied"). Keeping it under mcu/build
    // keeps the whole pipeline self-contained and lock-free.
    const bp = buildPath || `${sketchDir}.build`;
    fs.mkdirSync(bp, { recursive: true });
    log(`Compiling for ${fqbn} ...`);
    const args = ['compile', '--fqbn', fqbn, '--build-path', bp];
    if (outDir) args.push('--output-dir', outDir);
    args.push(sketchDir);
    const { code } = await runStream(ARDUINO_CLI, args, { log });
    if (code !== 0) throw new Error(`arduino-cli compile failed (exit ${code})`);
    log(`Compile OK${outDir ? ` -> ${outDir}` : ''}`);
    return outDir || sketchDir;
}

async function uploadFirmware({ sketchDir, fqbn, port, log = noop }) {
    if (!port) throw new Error('A serial port is required to upload');
    log(`Uploading to ${port} ...`);
    const { code } = await runStream(ARDUINO_CLI, ['upload', '-p', port, '--fqbn', fqbn, sketchDir], { log });
    if (code !== 0) throw new Error(`arduino-cli upload failed (exit ${code})`);
    log(`Upload OK -> ${port}`);
    return port;
}

/**
 * Full pipeline. `options.compileOnly` skips the upload step.
 */
async function flashFirmware(options = {}) {
    const log = options.log || noop;
    await ensureToolchain(log);

    const built = buildFirmware(options);
    const binDir = options.binDir || path.join(built.sketchDir, 'bin');
    await compileFirmware({ sketchDir: built.sketchDir, fqbn: built.board.fqbn, outDir: binDir, log });

    if (options.compileOnly) {
        log('compile-only: skipping upload');
        return built;
    }
    await uploadFirmware({ sketchDir: built.sketchDir, fqbn: built.board.fqbn, port: options.port, log });
    return built;
}

function parseArgv(argv) {
    const opts = {};
    const positional = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--project' || a === '-p') opts.projectDir = argv[++i];
        else if (a === '--board' || a === '-b') opts.board = argv[++i];
        else if (a === '--port') opts.port = argv[++i];
        else if (a === '--out') opts.outDir = argv[++i];
        else if (a === '--compile-only') opts.compileOnly = true;
        else if (a === '--build-only') opts.buildOnly = true;
        else positional.push(a);
    }
    if (!opts.projectDir && positional[0]) opts.projectDir = positional[0];
    if (!opts.board && positional[1]) opts.board = positional[1];
    if (!opts.port && positional[2]) opts.port = positional[2];
    return opts;
}

async function main() {
    const opts = parseArgv(process.argv.slice(2));
    const log = (line) => console.log(line);
    if (opts.buildOnly) {
        const built = buildFirmware(Object.assign({}, opts, { log }));
        console.log(`\n[OK] Sketch ready: ${built.inoPath}`);
        return;
    }
    const built = await flashFirmware(Object.assign({}, opts, { log }));
    console.log(`\n[OK] Firmware ${opts.compileOnly ? 'built' : 'flashed'}: ${built.name} (${built.board.name})`);
}

if (require.main === module) {
    main().catch(err => {
        console.error(`\n[error] ${err.message}`);
        process.exit(1);
    });
}

module.exports = {
    loadConfig,
    buildFirmware,
    compileFirmware,
    uploadFirmware,
    flashFirmware,
    ensureToolchain,
    runStream,
    ARDUINO_CLI,
    DEFAULT_OUT_DIR
};
