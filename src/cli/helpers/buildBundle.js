'use strict';

/**
 * 🌊 Dolphin — Build Bundle Helper
 * Shared utility used by `dev` and `build` commands.
 * Loads a shared JSX entry file and writes the canonical v0x0301 .dolp capsule.
 */

const path = require('path');
const fs = require('fs');

/**
 * Build a .dolp bundle from the given app entry file.
 *
 * @param {string} appPath   - Absolute path to app.js / app.jsx
 * @param {object} config    - dolphin.config.js contents
 * @returns {{ buffer, screens, entry, actionHandler, appInstance }}
 */
function buildBundle(appPath, config) {
    // Clear require cache for framework compiler modules so hotpatch always uses fresh code
    Object.keys(require.cache).forEach(key => {
        if (key.includes('ubParser') || key.includes('UniversalUIImporter') || key.includes('CDNStyleBridge')) {
            delete require.cache[key];
        }
    });

    // Inject project-local node_modules into NODE_PATH so require('dolphin-native') inside
    // app.jsx resolves from the TEST PROJECT's own node_modules (which has the file: symlink)
    // rather than from the CLI package's own directory.
    const projectNodeModules = path.join(path.dirname(appPath), 'node_modules');
    const danpheCorePath = path.resolve(__dirname, '../../../');
    const existingNodePath = process.env.NODE_PATH || '';
    if (!existingNodePath.includes(danpheCorePath)) {
        process.env.NODE_PATH = danpheCorePath + path.delimiter + projectNodeModules + (existingNodePath ? path.delimiter + existingNodePath : '');
        require('module').Module._initPaths();
    }

    if (module.paths && !module.paths.includes(danpheCorePath)) {
        module.paths.unshift(danpheCorePath);
    }

    // Direct mock for require('dolphin-native') and require('danphe-native')
    const nativeExports = require('../../index.js');
    require.cache[require.resolve('../../index.js')] = { exports: nativeExports, loaded: true };
    try {
        const Module = require('module');
        Module.__danpheCorePath = danpheCorePath;
        if (!Module.__danpheResolvePatched) {
            Module.__danpheResolvePatched = true;
            const origResolve = Module._resolveFilename;
            Module._resolveFilename = function(request, parent, isMain, options) {
                if (request === 'dolphin-native' || request === 'danphe-native') {
                    return path.resolve(Module.__danpheCorePath || danpheCorePath, 'index.js');
                }
                try {
                    return origResolve.call(this, request, parent, isMain, options);
                } catch (err) {
                    if (typeof request === 'string' && !/\.(jsx|js|json|node|cjs|mjs)$/i.test(request)) {
                        for (const ext of ['.jsx', '.js', '.json']) {
                            try {
                                return origResolve.call(this, request + ext, parent, isMain, options);
                            } catch (_) {}
                        }
                    }
                    throw err;
                }
            };
        }
    } catch(e) {}

    const TitanRegistersShared = require('../../registers/TitanRegisters');
    require.extensions['.jsx'] = function(module, filename) {
        let content = fs.readFileSync(filename, 'utf8');
        const transpiled = nativeExports.TitanJSX.transpileJSX(content);
        const withRequires = transpiled
            .replace(/import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"];?/g, (m, name, p) => {
                if (p.endsWith('.dolphin')) return '';
                return `const ${name} = require('${p}');`;
            })
            .replace(/import\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, (m, names, p) => {
                if (p.endsWith('.dolphin')) return '';
                return `const { ${names} } = require('${p}');`;
            });
        const modExp = nativeExports.TitanJSX.transformModuleExports(withRequires);
        const clean = modExp.code;
        const fnMatch = clean.match(/function\s+([A-Za-z0-9_]+)/);
        const exportExpr = modExp.exportExpr || (fnMatch ? fnMatch[1] : null);

        const regFile = path.resolve(path.dirname(filename), '../registers/registers.dolphin');
        let fileRegs = {};
        if (fs.existsSync(regFile)) {
            try { fileRegs = nativeExports.parseDolphinRegisters(fs.readFileSync(regFile, 'utf8')); } catch (_) {}
        }
        const combinedRegs = { ...nativeExports.REGISTERS, ...fileRegs };
        Object.assign(globalThis, combinedRegs);

        const exportTail = exportExpr
            ? `\nconst __danpheExp = (typeof ${exportExpr} !== 'undefined') ? ${exportExpr} : undefined;\nif (__danpheExp !== undefined) { module.exports = __danpheExp; if (__danpheExp && (typeof __danpheExp === 'object' || typeof __danpheExp === 'function')) module.exports.default = __danpheExp; }\n`
            : '';
        const wrapCode = `(function(require, module, exports, TitanJSX, TitanWidgets, TitanRegisters, reg, defineRegisters) {\n${clean}${exportTail}\n})`;
        const fn = require('vm').runInThisContext(wrapCode, { filename });
        fn(module.require.bind(module), module, module.exports, nativeExports.TitanJSX, nativeExports.TitanWidgets, TitanRegistersShared, TitanRegistersShared.reg, TitanRegistersShared.defineRegisters);
    };

    // Check if modern TitanJSX app
    const rawCode = fs.readFileSync(appPath, 'utf8');
    if (rawCode.includes('function App') || rawCode.includes('export default') || rawCode.includes('<')) {
        const { pipeline, TitanJSX, TitanWidgets, REGISTERS, parseDolphinRegisters } = nativeExports;
        const transpiled = TitanJSX.transpileJSX(rawCode);
        const withRequires = transpiled
            .replace(/import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"];?/g, (m, name, p) => {
                if (p.endsWith('.dolphin')) return '';
                return `const ${name} = require('${p}');`;
            })
            .replace(/import\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, (m, names, p) => {
                if (p.endsWith('.dolphin')) return '';
                return `const { ${names} } = require('${p}');`;
            })
            .replace(/import\s+[\s\S]*?from\s+['"].*?['"];?/g, '');
        const entryModExp = TitanJSX.transformModuleExports(withRequires);
        const cleanCode = entryModExp.code;
        const entryExportExpr = entryModExp.exportExpr;

        const regFile = path.resolve(path.dirname(appPath), 'registers', 'registers.dolphin');
        let registers = { ...REGISTERS };
        if (fs.existsSync(regFile)) {
            registers = { ...registers, ...parseDolphinRegisters(fs.readFileSync(regFile, 'utf8')) };
        }
        Object.assign(globalThis, registers);

        const TitanRegisters = require('../../registers/TitanRegisters');
        const ctx = {
            ...TitanJSX,
            ...TitanWidgets,
            ...registers,
            TitanRegisters,
            reg: TitanRegisters.reg,
            defineRegisters: TitanRegisters.defineRegisters,
            require: (mod) => {
                if (mod.includes('TitanWidgets')) return TitanWidgets;
                if (mod.includes('TitanJSX')) return TitanJSX;
                if (mod.includes('TitanRegisters')) return TitanRegisters;
                if (mod.startsWith('./') || mod.startsWith('../')) {
                    return require(path.resolve(path.dirname(appPath), mod));
                }
                return require(mod);
            },
            aja: () => ({ baisakh: 1, year: 2083, month: '07', day: '03', hour: 16, min: 45, sec: 0 })
        };

        const entryReturn = entryExportExpr
            ? `\nconst __danpheEntry = ${entryExportExpr};\nreturn typeof __danpheEntry === 'function' ? __danpheEntry() : __danpheEntry;`
            : `\nreturn App();`;
        const fn = new Function(...Object.keys(ctx), cleanCode + entryReturn);
        const vnode = fn(...Object.values(ctx));
        const androidRes = pipeline.toAndroid(vnode);
        try {
            const { packSeedBlockIntoDolp } = require('./packSeedBlock');
            if (androidRes && Buffer.isBuffer(androidRes.bundleBuffer)) {
                androidRes.bundleBuffer = packSeedBlockIntoDolp(androidRes.bundleBuffer, appPath);
            }
        } catch (_) {}

        // 🏛️ Automatically export compiled Register Schema (registers.json)
        try {
            const schemaJson = TitanRegisters.exportSchemaJson();
            const projectRoot = path.dirname(appPath);
            const distDir = path.join(projectRoot, 'dist');
            if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });
            fs.writeFileSync(path.join(distDir, 'registers.json'), schemaJson, 'utf8');

            const possibleAssetDirs = [
                path.join(projectRoot, '.dolphin-android', 'app', 'src', 'main', 'assets'),
                path.join(projectRoot, 'android', 'app', 'src', 'main', 'assets'),
                path.join(danpheCorePath, 'runtime', 'android', 'app', 'src', 'main', 'assets'),
                path.join(danpheCorePath, '.danphe-android', 'app', 'src', 'main', 'assets')
            ];
            for (const assetDir of possibleAssetDirs) {
                if (fs.existsSync(path.dirname(assetDir))) {
                    if (!fs.existsSync(assetDir)) fs.mkdirSync(assetDir, { recursive: true });
                    fs.writeFileSync(path.join(assetDir, 'registers.json'), schemaJson, 'utf8');
                }
            }
        } catch (_) {}

        const screensList = (androidRes.screens && androidRes.screens.length > 0)
            ? androidRes.screens.map((s, i) => ({ name: s.name, offset: 0, length: androidRes.bundleBuffer.length }))
            : [{ name: 'Home', offset: 0, length: androidRes.bundleBuffer.length }];

        return {
            buffer: androidRes.bundleBuffer,
            screens: screensList,
            entry: 0,
            actionHandler: null,
            appInstance: null
        };
    }

    throw new Error(
        'Legacy DolphinApp/precompiled builds use the retired 0x0200 writer. ' +
        'Export a shared JSX App component so buildBundle can compile it with the canonical v0x0301 writer.'
    );
}

module.exports = { buildBundle };
