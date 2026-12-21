'use strict';

/**
 * 🌊 Dolphin CLI — `thorvg` command
 * Transpiles the app entry JSX to Native Samsung ThorVG / LVGL C++ code
 * via the universal pipeline (pipeline.toLvgl), so LVGL output comes from
 * the same single danphe-web entry as web + native .dolp.
 *
 * Usage:
 *   danphe thorvg                  (auto-detect app.jsx / ui/app.jsx, else demo)
 *   danphe thorvg <entry.jsx>      (explicit entry, e.g. danphe thorvg app.jsx)
 *   danphe thorvg build            (same as above)
 */

const path = require('path');
const fs = require('fs');

function registerJsxExtension(nativeExports) {
    require.extensions['.jsx'] = function (module, filename) {
        let content = fs.readFileSync(filename, 'utf8');
        const transpiled = nativeExports.TitanJSX.transpileJSX(content);
        const withRequires = transpiled
            .replace(/import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"];?/g, (m, name, p) =>
                p.endsWith('.dolphin') ? '' : `const ${name} = require('${p}');`)
            .replace(/import\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, (m, names, p) =>
                p.endsWith('.dolphin') ? '' : `const { ${names} } = require('${p}');`);
        const modExp = nativeExports.TitanJSX.transformModuleExports(withRequires);
        const clean = modExp.code;
        const fnMatch = clean.match(/function\s+([A-Za-z0-9_]+)/);
        const exportExpr = modExp.exportExpr || (fnMatch ? fnMatch[1] : null);
        const exportTail = exportExpr
            ? `\nconst __danpheExp = (typeof ${exportExpr} !== 'undefined') ? ${exportExpr} : undefined;\nif (__danpheExp !== undefined) { module.exports = __danpheExp; if (__danpheExp && (typeof __danpheExp === 'object' || typeof __danpheExp === 'function')) module.exports.default = __danpheExp; }\n`
            : '';
        const wrapCode = `(function(require, module, exports, TitanJSX, TitanWidgets) {\n${clean}${exportTail}\n})`;
        const fn = require('vm').runInThisContext(wrapCode, { filename });
        fn(module.require.bind(module), module, module.exports, nativeExports.TitanJSX, nativeExports.TitanWidgets);
    };
}

function compileEntryToLvgl(entry) {
    const nativeExports = require('../../index.js');
    registerJsxExtension(nativeExports);
    const { pipeline, TitanJSX, TitanWidgets, REGISTERS } = nativeExports;
    const rawCode = fs.readFileSync(entry, 'utf8');
    const transpiled = TitanJSX.transpileJSX(rawCode);
    const withRequires = transpiled
        .replace(/import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"];?/g, (m, name, p) =>
            p.endsWith('.dolphin') ? '' : `const ${name} = require('${p}');`)
        .replace(/import\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, (m, names, p) =>
            p.endsWith('.dolphin') ? '' : `const { ${names} } = require('${p}');`)
        .replace(/import\s+[\s\S]*?from\s+['"].*?['"];?/g, '');
    const entryModExp = TitanJSX.transformModuleExports(withRequires);
    const cleanCode = entryModExp.code;
    const entryExportExpr = entryModExp.exportExpr;

    const TitanRegisters = require('../../registers/TitanRegisters');
    // Page modules loaded via require() run outside the entry Function scope,
    // so top-level reg(...) calls in pages resolve through globals
    // (same approach as buildBundle's .jsx handler).
    Object.assign(globalThis, REGISTERS, {
        TitanRegisters,
        reg: TitanRegisters.reg,
        defineRegisters: TitanRegisters.defineRegisters,
    });
    const ctx = {
        ...TitanJSX,
        ...TitanWidgets,
        ...REGISTERS,
        TitanRegisters,
        reg: TitanRegisters.reg,
        defineRegisters: TitanRegisters.defineRegisters,
        require: (mod) => {
            if (mod.includes('TitanWidgets')) return TitanWidgets;
            if (mod.includes('TitanJSX')) return TitanJSX;
            if (mod.includes('TitanRegisters')) return TitanRegisters;
            if (mod.startsWith('./') || mod.startsWith('../')) {
                return require(path.resolve(path.dirname(entry), mod));
            }
            return require(mod);
        },
    };
    const entryReturn = entryExportExpr
        ? `\nconst __danpheEntry = ${entryExportExpr};\nreturn typeof __danpheEntry === 'function' ? __danpheEntry() : __danpheEntry;`
        : '\nreturn App();';
    const fn = new Function(...Object.keys(ctx), cleanCode + entryReturn);
    const vnode = fn(...Object.values(ctx));
    return pipeline.toLvgl(vnode, 'MainScreen');
}

async function cmdThorVG(args) {
    const cwd = process.cwd();
    console.log('🦚 =================================================================');
    console.log('🦚  DANPHE 2: SAMSUNG THORVG & LVGL NATIVE C++ GENERATOR');
    console.log('🦚 =================================================================\n');

    const entryArg = (args || []).find(a => a && !a.startsWith('--') && a !== 'build');
    const candidates = [
        entryArg ? path.resolve(cwd, entryArg) : null,
        path.resolve(cwd, 'app.jsx'),
        path.resolve(cwd, 'ui/app.jsx'),
        path.resolve(cwd, 'frontend/app.jsx'),
    ].filter(Boolean);
    const entry = candidates.find(p => fs.existsSync(p));

    const outDir = path.resolve(cwd, 'src', 'embedded');
    fs.mkdirSync(outDir, { recursive: true });

    let generatedCpp;
    if (entry) {
        generatedCpp = compileEntryToLvgl(entry);
        console.log(`📄 Entry: ${entry}`);
    } else {
        // Demo fallback when no app entry exists in cwd.
        const { DanpheThorVGTranspiler } = require('../../thorvg/DanpheThorVGTranspiler');
        const transpiler = new DanpheThorVGTranspiler();
        const demoAST = [
            { tag: 'h1', text: 'Danphe Embedded Screen' },
            { tag: 'p', stateKey: 'sys_battery_level' },
            { tag: 'button', text: '⚡ Activate Engine' },
            { tag: 'button', text: '🛑 Emergency Stop' },
            { tag: 'slider' }
        ];
        generatedCpp = transpiler.transpileToCpp(demoAST, 'MainScreen');
    }

    const targetFile = path.join(outDir, 'danphe_thorvg_screen.cpp');
    fs.writeFileSync(targetFile, generatedCpp, 'utf8');

    console.log(`✅ Generated ThorVG/LVGL C++ Code: ${targetFile}`);
    console.log(`⚡ Ready for Direct Hardware Flashing (ESP32 / Display / Smartwatch)!\n`);
}

module.exports = { cmdThorVG };
