'use strict';

/**
 * 🌊 Dolphin CLI — `android` command
 * Subcommands: setup | build
 *
 * Usage:
 *   dolphin android setup           ← auto-install Android SDK
 *   dolphin android build            ← build offline-first APK from existing project
 *   dolphin android build --release  ← production signed APK
 *   dolphin android build --hotpatch ← debug APK that connects to dev server
 *   dolphin android build --run      ← build + install + launch on device
 */

const path = require('path');
const fs   = require('fs');
const { cmdBuild } = require('./build');

async function cmdAndroid(subCmd, args) {
    const { AndroidBuilder } = require('../../android/AndroidBuilder');
    const { SDKSetup }       = require('../../android/SDKSetup');

    // ── android setup ───────────────────────────────────────────
    if (subCmd === 'setup') {
        const setup = new SDKSetup({ verbose: (args || []).includes('--verbose') });
        await setup.run();
        return;
    }

    // ── android build (default) ─────────────────────────────────
    const cwd        = process.cwd();

    // Universal path: full native runtime copy (runtime/native-pro) builds
    // the APK at par with danphe-native-pro (panels/drivers/v2 client).
    // Entry comes from an explicit file arg, danphe.config.js, or
    // dolphin.config.js — whichever resolves to an existing JSX file.
    const { tryNativeProApk } = require('../../android/NativeProApkRunner');
    const fileArg = (args || []).find(a => a && !a.startsWith('--') && a !== 'build' && a !== 'setup');
    const resolveEntry = () => {
        if (fileArg) {
            const p = path.resolve(cwd, fileArg);
            if (fs.existsSync(p)) return p;
        }
        for (const cfgName of ['danphe.config.js', 'dolphin.config.js']) {
            const cfgPath = path.resolve(cwd, cfgName);
            if (fs.existsSync(cfgPath)) {
                try {
                    const cfg = require(cfgPath);
                    if (cfg && cfg.entry) {
                        const p = path.resolve(cwd, cfg.entry);
                        if (fs.existsSync(p)) return p;
                    }
                } catch (_) {}
            }
        }
        for (const cand of ['app.jsx', 'ui/app.jsx', 'frontend/app.jsx']) {
            const p = path.resolve(cwd, cand);
            if (fs.existsSync(p)) return p;
        }
        return null;
    };
    const nativeEntry = resolveEntry();
    if (nativeEntry && tryNativeProApk({
        cwd,
        entryFile: nativeEntry,
        release: (args || []).includes('--release'),
    })) {
        return;
    }

    const configPath = path.resolve(cwd, 'dolphin.config.js');
    if (!fs.existsSync(configPath)) {
        console.error('❌  dolphin.config.js not found. Run: dolphin init <AppName>');
        process.exit(1);
    }

    const config  = require(configPath);
    const distDir = path.resolve(cwd, 'dist');
    const dolpFile = path.join(distDir, `${config.app || 'app'}.dolp`);

    // Build .dolp first, then APK
    await cmdBuild([]);

    const builder = new AndroidBuilder({
        appName:    config.app     || 'DolphinApp',
        package:    config.package || 'io.dolphin.app',
        version:    config.version || '1.0.0',
        entry:      config.entry   || 'Home',
        icon:       config.icon ? path.resolve(cwd, config.icon) : null,
        splash:     config.splash ? path.resolve(cwd, config.splash) : null,
        dolpBundle: dolpFile,
        release:    (args || []).includes('--release'),
        verbose:    (args || []).includes('--verbose'),
        projectDir: fs.existsSync(path.resolve(cwd, '.danphe-android')) ? path.resolve(cwd, '.danphe-android') : path.resolve(cwd, '.dolphin-android'),
        devPort:    config.dev?.port || 7788,
        devHost:    config.dev?.host || null,
        enableHotpatch: (args || []).includes('--hotpatch'),
        run:        (args || []).includes('--run'),
    });

    await builder.build();
}

module.exports = { cmdAndroid };
