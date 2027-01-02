/**
 * cli/config.js
 * Danphe-Native Pro
 *
 * Project config loader (danphe.config.js). CLI-only, no runtime JSON parse.
 * STRICTLY <= 1000 LINES.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_NAMES = ['danphe.config.js', 'danphe.config.cjs'];

function safeReadDirName(dir) {
    const base = path.basename(dir || process.cwd());
    return base || 'danphe-app';
}

function slugifyAppId(name) {
    let slug = '';
    const raw = String(name || 'nativepro');
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i].toLowerCase();
        if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) slug += c;
        else if (c === '-' || c === '_' || c === ' ' || c === '.') slug += '_';
    }
    if (!slug) slug = 'nativepro';
    if (slug[0] >= '0' && slug[0] <= '9') slug = 'app_' + slug;
    return 'org.danphe.' + slug;
}

function findConfigFile(startDir) {
    const root = path.resolve(startDir || process.cwd());
    for (let i = 0; i < CONFIG_NAMES.length; i++) {
        const p = path.join(root, CONFIG_NAMES[i]);
        if (fs.existsSync(p)) return p;
    }
    return null;
}

function loadConfig(startDir) {
    const projectDir = path.resolve(startDir || process.cwd());
    const configPath = findConfigFile(projectDir);
    let user = {};
    if (configPath) {
        try {
            const loaded = require(configPath);
            if (loaded && typeof loaded === 'object') user = loaded.default || loaded;
        } catch (err) {
            console.error('⚠️  danphe.config.js लोड हुन सकेन:', err.message);
        }
    }

    const folderName = safeReadDirName(projectDir);
    const appName = typeof user.appName === 'string' && user.appName ? user.appName
        : (typeof user.name === 'string' && user.name ? user.name : folderName);
    const appId = typeof user.appId === 'string' && user.appId ? user.appId : slugifyAppId(appName);
    const version = typeof user.version === 'string' && user.version ? user.version : '1.0.0';
    const versionCode = Number.isInteger(user.versionCode) && user.versionCode > 0 ? user.versionCode : 0;
    const entry = typeof user.entry === 'string' && user.entry ? user.entry : 'app.jsx';
    const outDir = typeof user.outDir === 'string' && user.outDir ? user.outDir : 'dist';
    const dev = (user.dev && typeof user.dev === 'object') ? user.dev : {};
    const build = (user.build && typeof user.build === 'object') ? user.build : {};
    const portRaw = dev.port !== undefined ? dev.port : user.port;
    const port = Number.isInteger(portRaw) ? portRaw : (parseInt(portRaw, 10) || 9090);
    const host = typeof dev.host === 'string' && dev.host ? dev.host : (typeof user.host === 'string' ? user.host : '');
    const rail = (user.rail && typeof user.rail === 'object') ? user.rail : {};
    const rightRail = !(rail.right === false || user.rightRail === false);
    const apiBase = typeof user.apiBase === 'string' ? user.apiBase.trim()
        : (typeof build.apiBase === 'string' ? build.apiBase.trim() : '');
    // Pure-SISO transport knobs: danphe.config.js -> cli/config.js -> cli/commands/apk.js assets.
    const sisoTcpPortRaw = user.sisoTcpPort !== undefined ? user.sisoTcpPort : build.sisoTcpPort;
    const sisoTcpPort = Number.isInteger(sisoTcpPortRaw) && sisoTcpPortRaw > 0 && sisoTcpPortRaw < 65536
        ? sisoTcpPortRaw : 19105;
    const sisoTcpProto = typeof user.sisoTcpProto === 'string' && user.sisoTcpProto.trim()
        ? user.sisoTcpProto.trim()
        : (typeof build.sisoTcpProto === 'string' && build.sisoTcpProto.trim() ? build.sisoTcpProto.trim() : 'v2-binary');
    const sisoTcpEnabledRaw = user.sisoTcpEnabled !== undefined ? user.sisoTcpEnabled : build.sisoTcpEnabled;
    const sisoTcpEnabled = sisoTcpEnabledRaw === true || sisoTcpEnabledRaw === '1' || sisoTcpEnabledRaw === 1;
    const hardwarePermissionsBootRaw = user.hardwarePermissionsBoot !== undefined ? user.hardwarePermissionsBoot : build.hardwarePermissionsBoot;
    const hardwarePermissionsBoot = hardwarePermissionsBootRaw === true || hardwarePermissionsBootRaw === '1' || hardwarePermissionsBootRaw === 1;
    const dashProjRaw = typeof user.dashboardProjection === 'string' ? user.dashboardProjection.trim()
        : (typeof build.dashboardProjection === 'string' ? build.dashboardProjection.trim() : '');
    const dashboardProjection = dashProjRaw ? path.resolve(projectDir, dashProjRaw) : '';
    const iconRaw = typeof user.icon === 'string' ? user.icon.trim() : '';
    const icon = iconRaw ? path.resolve(projectDir, iconRaw) : '';
    const splashObj = (user.splash && typeof user.splash === 'object') ? user.splash : {};
    const splashBg = (typeof splashObj.background === 'string' && splashObj.background.trim().startsWith('#'))
        ? splashObj.background.trim() : '#0F172A';
    const splashLogoRaw = typeof splashObj.logo === 'string' ? splashObj.logo.trim() : '';
    const splashLogo = splashLogoRaw ? path.resolve(projectDir, splashLogoRaw) : '';
    const splash = { background: splashBg, logo: splashLogo };

    return {
        projectDir,
        configPath,
        appName,
        appId,
        version,
        versionCode,
        entry,
        outDir,
        port,
        host,
        apiBase,
        sisoTcpPort,
        sisoTcpProto,
        sisoTcpEnabled,
        hardwarePermissionsBoot,
        dashboardProjection,
        icon,
        splash,
        rightRail,
        dev,
        build,
        user
    };
}

function resolveEntry(config, argPath) {
    if (argPath) return path.resolve(process.cwd(), argPath);
    const fromConfig = config && config.entry ? config.entry : 'app.jsx';
    if (path.isAbsolute(fromConfig)) return fromConfig;
    return path.resolve(config.projectDir || process.cwd(), fromConfig);
}

function pickArgValue(args, flag) {
    const idx = args.indexOf(flag);
    if (idx !== -1 && args[idx + 1]) return args[idx + 1];
    return null;
}

function hasFlag(args, flag) {
    return args.indexOf(flag) !== -1;
}

module.exports = {
    CONFIG_NAMES,
    findConfigFile,
    loadConfig,
    resolveEntry,
    pickArgValue,
    hasFlag,
    slugifyAppId
};
