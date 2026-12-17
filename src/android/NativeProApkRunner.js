'use strict';

/**
 * NativeProApkRunner — universal APK delegation for danphe-web.
 *
 * danphe-web is the single entry point: its own embedded template runtime
 * (io.dolphin.runtime in AndroidBuilder) is legacy/minimal. When the full
 * native runtime copy exists at runtime/native-pro (android harness +
 * core-android + core-cpp + cli, synced from danphe-native-pro), APK builds
 * delegate to that CLI so output is 100% at par with danphe-native-pro
 * (panel views 0x58-0x5E, drivers, v2 SISO client). Falls back to the
 * legacy template builder when the copy is absent.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function findNativeProCli() {
    const cli = path.resolve(__dirname, '../../runtime/native-pro/bin/danphe-pro.js');
    return fs.existsSync(cli) ? cli : null;
}

/**
 * Try to build APK via the copied native-pro CLI.
 * @returns {boolean} true when handled (spawn ran), false when no copy present.
 */
function tryNativeProApk({ cwd, entryFile, release }) {
    const cli = findNativeProCli();
    if (!cli || !entryFile || !fs.existsSync(entryFile)) return false;
    const args = [cli, 'apk', entryFile, release ? '--release' : '--debug'];
    const res = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: process.env });
    if (res.error) throw res.error;
    if (res.status !== 0) {
        console.error(`❌ NativePro APK build failed (exit ${res.status}).`);
        process.exit(res.status || 1);
    }
    return true;
}

module.exports = { findNativeProCli, tryNativeProApk };
