/**
 * cli/commands/apk.js
 * Danphe-Native Pro
 *
 * Sovereign Android APK Builder Command.
 * Compiles JSX to .dolp, packages pure Binary SISO assets, and builds Android APK.
 *
 * STRICTLY <= 1000 LINES.
 */

'use strict';

const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const TitanBundler = require('danphe-web/src/dolp/bundle/TitanBundler');
const { loadConfig, resolveEntry, hasFlag } = require('../config');

const DEFAULT_SISO_TCP_PORT = 19105;
const DEFAULT_SISO_TCP_PROTO = 'v2-binary';

function asBoolFlag(v) {
    return v === true || v === 1 || v === '1' || v === 'true';
}

function runApk(args = []) {
    const config = loadConfig(process.cwd());
    const useTelecom = hasFlag(args, '--telecom') || config.build.telecom === true;
    let symbolProvider = (config.user && typeof config.user.symbolProvider === 'function')
        ? config.user.symbolProvider
        : null;
    if (useTelecom) {
        symbolProvider = require('../../packs/telecom/TelecomSymbolProvider');
    }
    const fileArgs = args.filter(a => a && !a.startsWith('--'));
    const entryArg = fileArgs[0] || null;
    const candidatePaths = [
        entryArg ? path.resolve(process.cwd(), entryArg) : null,
        resolveEntry(config, null),
        path.resolve(process.cwd(), 'app.jsx'),
        path.resolve(process.cwd(), 'scaffold-app/app.jsx'),
        path.resolve(__dirname, '../../scaffold-app/app.jsx')
    ].filter(Boolean);

    const targetFile = candidatePaths.find(p => fs.existsSync(p)) || candidatePaths[0];

    if (!targetFile || !fs.existsSync(targetFile)) {
        console.error(`❌ Target JSX entry file not found: ${entryArg || config.entry || 'app.jsx'}`);
        process.exit(1);
    }

    console.log('================================================================');
    console.log('       🦚 DANPHE-NATIVE PRO: NATIVE ANDROID APK BUILDER         ');
    console.log('================================================================');
    if (useTelecom) console.log('📦 [--telecom] Telecom Pack enabled (packs/telecom + :telecom-pack)');
    console.log(`📄 Entry Source: ${targetFile}`);
    if (config.configPath) console.log(`⚙️  Config: ${config.configPath}`);
    console.log(`📦 App ID: ${config.appId}`);
    console.log(`📱 App Name: ${config.appName}`);
    console.log('');

    // 1. Compile JSX to .dolp bundle
    console.log('[Step 1/3] Compiling JSX to standalone .dolp binary bundle...');
    const result = TitanBundler.bundle(targetFile, { symbolProvider });
    console.log(`  ✅ .dolp created (${result.dolpBuffer.length} bytes in ${result.durationMs.toFixed(2)} ms)\n`);

    // 2. Locate Android Project Container & sync assets (strictly isolated to danphe-native-pro)
    console.log('[Step 2/3] Syncing pure Binary SISO assets to Android harness...');
    const projectDir = path.resolve(__dirname, '../../android');
    const assetDir = path.join(projectDir, 'app/src/main/assets');

    if (!fs.existsSync(projectDir)) {
        console.warn(`⚠️ Dedicated Android harness not yet initialized at: ${projectDir}`);
        console.warn(`   Skipping assembleDebug until harness is provisioned.`);
        return null;
    }

    if (!fs.existsSync(assetDir)) {
        fs.mkdirSync(assetDir, { recursive: true });
    }

    const refDir = path.join(assetDir, 'reference');
    if (fs.existsSync(refDir)) {
        fs.rmSync(refDir, { recursive: true, force: true });
    }

    fs.copyFileSync(result.dolpPath, path.join(assetDir, 'app.dolp'));
    fs.writeFileSync(path.join(assetDir, 'right_rail.txt'), config.rightRail ? '1' : '0', 'utf8');
    const apiBaseAsset = path.join(assetDir, 'api_base.txt');
    if (config.apiBase) {
        fs.writeFileSync(apiBaseAsset, config.apiBase, 'utf8');
    } else if (fs.existsSync(apiBaseAsset)) {
        fs.rmSync(apiBaseAsset, { force: true });
    }
    // Pure-SISO transport configuration (v2 HTTP edge default, TCP bus opt-in per protocol).
    const sisoTcpPort = Number.isInteger(config.sisoTcpPort) && config.sisoTcpPort > 0 && config.sisoTcpPort < 65536
        ? config.sisoTcpPort : DEFAULT_SISO_TCP_PORT;
    fs.writeFileSync(path.join(assetDir, 'siso_tcp_port.txt'), String(sisoTcpPort), 'utf8');
    fs.writeFileSync(path.join(assetDir, 'siso_tcp_proto.txt'),
        typeof config.sisoTcpProto === 'string' && config.sisoTcpProto.trim() ? config.sisoTcpProto.trim() : DEFAULT_SISO_TCP_PROTO, 'utf8');
    fs.writeFileSync(path.join(assetDir, 'siso_tcp_enabled.txt'),
        asBoolFlag(config.sisoTcpEnabled) ? '1' : '0', 'utf8');
    fs.writeFileSync(path.join(assetDir, 'hardware_permissions_boot.txt'),
        asBoolFlag(config.hardwarePermissionsBoot) ? '1' : '0', 'utf8');
    const dashAsset = path.join(assetDir, 'siso_dashboard.siso');
    if (config.dashboardProjection && fs.existsSync(config.dashboardProjection)) {
        fs.copyFileSync(config.dashboardProjection, dashAsset);
    } else if (fs.existsSync(dashAsset)) {
        fs.rmSync(dashAsset, { force: true });
    }
    for (const stale of ['app_layout.bin', 'app_meta.bin', 'danphe_icons.bin']) {
        const p = path.join(assetDir, stale);
        if (fs.existsSync(p)) fs.rmSync(p, { force: true });
    }
    for (const f of fs.readdirSync(assetDir)) {
        const low = f.toLowerCase();
        if (low.endsWith('.jpg') || low.endsWith('.jpeg') || low.endsWith('.webp')) {
            fs.rmSync(path.join(assetDir, f), { force: true });
        }
    }
    console.log('  ✅ Single-file app.dolp synced (icons/media/wallpapers streamed via C++ Virtual Disk & Server).\n');

    const hasReleaseKeystore = Boolean(process.env.DANPHE_KEYSTORE_FILE || config.build.keystore);
    const forceRelease = hasFlag(args, '--release') || config.build.release === true;
    const useDebug = hasFlag(args, '--debug') || (!forceRelease && !hasReleaseKeystore);
    const gradleTask = useDebug ? 'assembleDebug' : 'assembleRelease';
    if (useDebug && !hasFlag(args, '--debug')) {
        console.log('  ℹ️  No DANPHE_KEYSTORE_FILE set — building installable debug-signed APK (pass --release or set DANPHE_KEYSTORE_FILE for release).');
    }

    // 3. Run Gradle Build
    console.log(`[Step 3/3] Running Gradle ${gradleTask} (compressed)...`);
    const gradlewCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    if (process.platform !== 'win32') {
        const gradlewPath = path.join(projectDir, 'gradlew');
        if (fs.existsSync(gradlewPath)) {
            try { fs.chmodSync(gradlewPath, 0o755); } catch (_) {}
        }
    }

    const localPropsPath = path.join(projectDir, 'local.properties');
    if (!fs.existsSync(localPropsPath) && !process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
        const homeDir = process.env.USERPROFILE || process.env.HOME || '';
        const sdkCandidates = process.platform === 'win32'
            ? [path.join(process.env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'), 'Android', 'Sdk')]
            : [path.join(homeDir, 'Android', 'Sdk'), path.join(homeDir, 'Library', 'Android', 'sdk')];
        const foundSdk = sdkCandidates.find(p => p && fs.existsSync(p));
        if (foundSdk) {
            const escapedSdk = foundSdk.split('\\').join('\\\\');
            fs.writeFileSync(localPropsPath, `sdk.dir=${escapedSdk}\n`, 'utf8');
        }
    }
    
    const outDist = path.resolve(path.dirname(targetFile), config.outDir || 'dist');
    if (!fs.existsSync(outDist)) fs.mkdirSync(outDist, { recursive: true });

    // Version code: config.versionCode wins; else auto-increment global counter
    let nextVer = 0;
    if (Number.isInteger(config.versionCode) && config.versionCode > 0) {
        nextVer = config.versionCode;
    } else {
        let maxVer = 547;
        const globalVerFile = path.join(require('os').homedir(), '.danphe_apk_version');
        const verFile = path.join(outDist, '.apk_version');
        for (const vf of [globalVerFile, verFile]) {
            if (fs.existsSync(vf)) {
                const parsed = parseInt(fs.readFileSync(vf, 'utf8').trim(), 10);
                if (!Number.isNaN(parsed) && parsed > maxVer) maxVer = parsed;
            }
        }
        for (const fname of fs.readdirSync(outDist)) {
            if (fname.startsWith('app-v') && fname.endsWith('.apk')) {
                const numStr = fname.slice(5, fname.length - 4);
                const parsed = parseInt(numStr, 10);
                if (!Number.isNaN(parsed) && parsed > maxVer) maxVer = parsed;
            }
        }
        nextVer = maxVer + 1;
    }

    const appId = config.appId;

    try {
        const versionFlag = `-PdanpheVersionCode=${nextVer}`;
        const appIdFlag = `-PdanpheAppId=${appId}`;
        const versionNameFlag = `-PdanpheVersionName=${config.version || '1.0.0'}`;
        const appNameFlag = `-PdanpheAppName="${config.appName}"`;
        const telecomFlag = useTelecom ? '-Ptelecom=true' : '';
        const wakeFlag = (hasFlag(args, '--wake') || config.build.wake === true) ? '-Pwake=true' : '';
        execSync(`${gradlewCmd} ${gradleTask} ${versionFlag} ${appIdFlag} ${versionNameFlag} ${appNameFlag} ${telecomFlag} ${wakeFlag}`.trim(), {
            cwd: projectDir,
            stdio: 'inherit'
        });

        const releaseSigned = path.join(projectDir, 'app/build/outputs/apk/release/app-release.apk');
        const releaseUnsigned = path.join(projectDir, 'app/build/outputs/apk/release/app-release-unsigned.apk');
        const builtApk = useDebug
            ? path.join(projectDir, 'app/build/outputs/apk/debug/app-debug.apk')
            : (fs.existsSync(releaseSigned) ? releaseSigned : releaseUnsigned);
        const verFile = path.join(outDist, '.apk_version');
        fs.writeFileSync(verFile, String(nextVer), 'utf8');
        try { fs.writeFileSync(path.join(require('os').homedir(), '.danphe_apk_version'), String(nextVer), 'utf8'); } catch (_) {}

        const finalApk = path.join(outDist, useDebug ? 'app-debug.apk' : 'app-release.apk');
        const compatApk = path.join(outDist, 'app-debug.apk');
        const versionedApk = path.join(outDist, `app-v${nextVer}.apk`);
        fs.copyFileSync(builtApk, finalApk);
        if (finalApk !== compatApk) fs.copyFileSync(builtApk, compatApk);
        fs.copyFileSync(builtApk, versionedApk);

        const stat = fs.statSync(versionedApk);
        const mb = (stat.size / (1024 * 1024)).toFixed(2);
        const buildTime = new Date().toLocaleString();

        console.log('\n================================================================');
        console.log(`🎉 ANDROID APK BUILD SUCCESSFUL! (v${nextVer} @ ${buildTime})`);
        console.log(`📱 App ID: ${appId}`);
        console.log(`📱 App Name: ${config.appName}`);
        console.log(`📱 Versioned APK: ${versionedApk}`);
        console.log(`📱 Latest Alias:  ${finalApk}`);
        console.log(`📦 Size: ${mb} MB (${stat.size} bytes)`);
        console.log('================================================================\n');

        return versionedApk;
    } catch (err) {
        console.error('❌ Gradle build failed:', err.message);
        process.exit(1);
    }
}

module.exports = runApk;
