/**
 * cli/commands/dev.js
 * Danphe-Native Pro
 *
 * DevServer Command runner: starts HTTP Dashboard (:9090) and TCP SISO Highway (:9091).
 * Watches JSX files and pushes sub-5ms binary patches directly to device.
 *
 * STRICTLY <= 1000 LINES.
 */

'use strict';

const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const { DanpheDevHub } = require('danphe-web/src/dolp/core-js/dev');
const { getMainIp } = require('danphe-web/src/dolp/core-js/dev/NetworkUtils');
const { loadConfig, resolveEntry, pickArgValue, hasFlag } = require('../config');

function runDev(args = []) {
    const config = loadConfig(process.cwd());
    const useTelecom = hasFlag(args, '--telecom') || config.build.telecom === true;
    const symbolProvider = useTelecom
        ? require('../../packs/telecom/TelecomSymbolProvider')
        : (config.user && typeof config.user.symbolProvider === 'function' ? config.user.symbolProvider : null);
    const portArg = pickArgValue(args, '--port');
    const portRaw = portArg || process.env.DANPHE_PORT || config.port || 9090;
    const httpPort = parseInt(portRaw, 10) || 9090;
    const tcpPort = httpPort + 1;
    const fileArgs = args.filter((a, i) => a && !a.startsWith('--') && !(args[i - 1] === '--port'));
    const entryArg = fileArgs[0] || null;
    const candidatePaths = [
        entryArg ? path.resolve(process.cwd(), entryArg) : null,
        resolveEntry(config, null),
        path.resolve(process.cwd(), 'app.jsx'),
        path.resolve(process.cwd(), 'scaffold-app/app.jsx'),
        path.resolve(__dirname, '../../scaffold-app/app.jsx')
    ].filter(Boolean);

    const targetFile = candidatePaths.find(p => fs.existsSync(p)) || candidatePaths[0];
    const entryConfig = targetFile ? loadConfig(path.dirname(targetFile)) : config;
    const effConfig = config.configPath ? config : entryConfig;
    const effSymbolProvider = symbolProvider || (effConfig.user && typeof effConfig.user.symbolProvider === 'function' ? effConfig.user.symbolProvider : null);
    const effTelemetryUrl = pickArgValue(args, '--telemetry') || process.env.DANPHE_TELEMETRY_URL || (effConfig.user && effConfig.user.telemetryUrl) || null;

    if (!targetFile || !fs.existsSync(targetFile)) {
        console.error(`❌ Target JSX entry file not found: ${entryArg || config.entry || 'app.jsx'}`);
        process.exit(1);
    }

    const hostIp = config.host || getMainIp();
    const devHostEntry = (httpPort !== 9090) ? `${hostIp.trim()}:${tcpPort}` : hostIp.trim();
    const repoRoot = path.resolve(__dirname, '../..');
    const androidAssets = path.join(repoRoot, 'android/app/src/main/assets');
    if (fs.existsSync(androidAssets)) {
        try {
            fs.writeFileSync(path.join(androidAssets, 'dev_host.txt'), devHostEntry, 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'hotpatch_port.txt'), String(tcpPort), 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'right_rail.txt'), effConfig.rightRail ? '1' : '0', 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'siso_tcp_port.txt'), String(effConfig.sisoTcpPort || 19105), 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'siso_tcp_proto.txt'), effConfig.sisoTcpProto || 'v2-binary', 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'siso_tcp_enabled.txt'), effConfig.sisoTcpEnabled ? '1' : '0', 'utf8');
            fs.writeFileSync(path.join(androidAssets, 'hardware_permissions_boot.txt'), effConfig.hardwarePermissionsBoot ? '1' : '0', 'utf8');
        } catch (_) {}
    }

    // Auto-setup ADB port reverse if adb is connected
    try {
        execSync(`adb reverse tcp:${tcpPort} tcp:${tcpPort}`, { stdio: 'ignore' });
        execSync('adb reverse tcp:9092 tcp:9092', { stdio: 'ignore' });
    } catch (_) {}

    console.log('================================================================');
    console.log('       🦚 DANPHE-NATIVE PRO: LIVE DEVELOPER HIGHWAY             ');
    console.log('================================================================');
    console.log(`📄 Target File: ${targetFile}`);
    if (config.configPath) console.log(`⚙️  Config: ${config.configPath}`);
    console.log(`🌐 Host LAN IP: ${hostIp} (Auto-saved to assets/dev_host.txt)\n`);

    const hub = new DanpheDevHub({
        httpPort,
        tcpPort,
        entryFile: targetFile,
        repoRoot,
        appId: effConfig.appId || null,
        symbolProvider: effSymbolProvider,
        telemetryUrl: effTelemetryUrl
    });

    hub.start(() => {
        console.log(`🌐 HTTP Dashboard on http://${hostIp}:${httpPort} (or http://localhost:${httpPort})`);
        console.log(`🗄️  TitanDB Console on http://${hostIp}:${httpPort}/db (or http://localhost:${httpPort}/db)`);
        console.log(`⚡ TCP SISO Hotpatch Highway listening on ${hostIp}:${tcpPort}`);
        console.log('👁️  TitanBus Live Watcher active (Zero-Reload Hotpatching)\n');
    });

    process.on('SIGINT', () => {
        console.log('\n🛑 Shutting down DevServer gracefully...');
        hub.stop(() => process.exit(0));
    });
}

module.exports = runDev;
