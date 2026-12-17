'use strict';

/**
 * Danphe CLI — `lvgl` / `desktop` command
 * Compiles JSX to .dolp using the canonical TitanBundler + project config,
 * ensures the LVGL Win32 desktop runtime is built, and runs it in GUI or
 * headless verification mode.
 *
 * Usage:
 *   danphe lvgl [entry.jsx] [--build] [--headless] [--run]
 *   danphe desktop [entry.jsx] [--build] [--headless] [--run]
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const TitanBundler = require('../../dolp/bundle/TitanBundler');

function loadProjectConfig(cwd, entryDir) {
    const dirs = [cwd, entryDir].filter(Boolean);
    for (const dir of dirs) {
        for (const name of ['danphe.config.js', 'danphe.config.cjs', 'dolphin.config.js']) {
            const cfgPath = path.join(dir, name);
            if (fs.existsSync(cfgPath)) {
                try {
                    const loaded = require(cfgPath);
                    return (loaded && loaded.default) || loaded || {};
                } catch (_) {}
            }
        }
    }
    return {};
}

function resolveLvglRoot(cwd, config) {
    const repoRoot = path.resolve(__dirname, '../../../..');
    const candidates = [
        process.env.DANPHE_LVGL_DIR ? path.resolve(process.env.DANPHE_LVGL_DIR) : null,
        config.lvglDir ? path.resolve(cwd, config.lvglDir) : null
    ].filter(Boolean);

    try {
        const pkgPath = require.resolve('danphe-lvgl/package.json', { paths: [cwd, repoRoot] });
        candidates.push(path.dirname(pkgPath));
    } catch (_) {}

    candidates.push(path.resolve(repoRoot, 'danphe-lvgl'));
    candidates.push(path.resolve(repoRoot, '..', 'danphe-lvgl'));

    return candidates.find(dir => dir && fs.existsSync(path.join(dir, 'package.json'))) || null;
}

function resolveDesktopBinary(lvglRoot, forceBuild) {
    if (!lvglRoot) {
        throw new Error('danphe-lvgl workspace not found (set DANPHE_LVGL_DIR or sibling danphe-lvgl folder).');
    }
    const exeName = process.platform === 'win32' ? 'danphe_desktop.exe' : 'danphe_desktop';
    const exePath = path.join(lvglRoot, 'dist', exeName);

    if (forceBuild || !fs.existsSync(exePath)) {
        const batPath = path.join(lvglRoot, 'build_desktop.bat');
        if (process.platform === 'win32' && fs.existsSync(batPath)) {
            console.log(`🔨 Building desktop runtime via ${batPath}...`);
            const buildRes = spawnSync('cmd.exe', ['/c', batPath], {
                cwd: lvglRoot,
                stdio: 'inherit'
            });
            if (buildRes.status !== 0) {
                throw new Error(`Desktop runtime build failed (exit ${buildRes.status})`);
            }
        } else {
            throw new Error(`Desktop binary missing at ${exePath}`);
        }
    }
    return exePath;
}

async function cmdLvgl(args = []) {
    const cwd = process.cwd();
    const forceBuild = args.includes('--build');
    const headless = args.includes('--headless');
    const useLvgl = args.includes('--lvgl');
    const forceRun = args.includes('--run');
    const entryArg = args.find(a => a && !a.startsWith('-'));

    const initialCfg = loadProjectConfig(cwd, null);
    const entryCandidates = [
        entryArg ? path.resolve(cwd, entryArg) : null,
        initialCfg.entry ? path.resolve(cwd, initialCfg.entry) : null,
        path.resolve(cwd, 'app.jsx'),
        path.resolve(cwd, 'frontend', 'app.jsx'),
        path.resolve(cwd, 'app.js')
    ].filter(Boolean);

    const entryPath = entryCandidates.find(p => fs.existsSync(p));
    if (!entryPath) {
        console.error('❌ Entry JSX file not found (tried app.jsx / danphe.config.js entry).');
        process.exit(1);
    }

    const config = { ...loadProjectConfig(path.dirname(entryPath), cwd), ...initialCfg };

    console.log('');
    console.log('   \x1b[1m\x1b[36m🦚 DANPHE LVGL DESKTOP\x1b[0m');
    console.log('   \x1b[90m─────────────────────────────────────────\x1b[0m');
    console.log(`   📄 Entry: ${entryPath}`);

    const result = TitanBundler.bundle(entryPath, {
        symbolProvider: config.symbolProvider || null,
        outDir: config.outDir || undefined,
        rightRail: config.rightRail
    });

    console.log(`   📦 .dolp: ${result.dolpPath} (${result.dolpBuffer.length} bytes, ${result.componentCount} components)`);

    const lvglRoot = resolveLvglRoot(cwd, config);
    const exePath = resolveDesktopBinary(lvglRoot, forceBuild);
    console.log(`   🖥️  Runtime: ${exePath}`);

    if (forceBuild && !headless && !forceRun) {
        console.log('   ✅ Build complete (--build only).\n');
        return result;
    }

    const runArgs = headless ? ['--headless', result.dolpPath] : (useLvgl ? ['--lvgl', result.dolpPath] : [result.dolpPath]);
    const runEnv = { ...process.env };
    if (config.telemetryUrl) {
        const sseUrl = String(config.telemetryUrl).replace(/\/+$/, '') + '/sse';
        if (!runEnv.DANPHE_SSE_URL) runEnv.DANPHE_SSE_URL = sseUrl;
        const telLines = ['sse=' + sseUrl];
        try {
            const pNum = parseInt(new URL(sseUrl).port, 10);
            if (pNum > 0 && pNum < 65535) telLines.push('relay=' + (pNum + 1));
        } catch (_) {}
        fs.writeFileSync(path.join(path.dirname(result.dolpPath), 'telemetry.cfg'), telLines.join('\n') + '\n', 'utf8');
    }
    const runRes = spawnSync(exePath, runArgs, {
        cwd: path.dirname(entryPath),
        env: runEnv,
        stdio: 'inherit'
    });
    if (runRes.status !== 0) {
        process.exit(runRes.status || 1);
    }
    return result;
}

module.exports = { cmdLvgl };
