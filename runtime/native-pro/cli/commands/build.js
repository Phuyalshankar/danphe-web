/**
 * cli/commands/build.js
 * Danphe-Native Pro
 *
 * Sovereign Bundle Command: Compiles JSX directly into .dolp, app_layout.bin, and symbol_table.txt.
 * 100% REGEX-FREE, 100% ZERO-JSON.
 *
 * STRICTLY <= 1000 LINES.
 */

'use strict';

const path = require('path');
const fs = require('fs');
const TitanBundler = require('danphe-web/src/dolp/bundle/TitanBundler');
const { loadConfig, resolveEntry, hasFlag } = require('../config');

function runBuild(args = []) {
    const config = loadConfig(process.cwd());
    const useTelecom = hasFlag(args, '--telecom') || config.build.telecom === true;
    let symbolProvider = (config.user && typeof config.user.symbolProvider === 'function')
        ? config.user.symbolProvider
        : null;
    if (useTelecom) {
        symbolProvider = require('../../packs/telecom/TelecomSymbolProvider');
        console.log('📦 [--telecom] Telecom Pack symbols enabled\n');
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
    console.log('       🦚 DANPHE-NATIVE PRO: STANDALONE BINARY BUNDLER          ');
    console.log('================================================================');
    console.log(`📄 Compiling: ${targetFile}`);
    if (config.configPath) console.log(`⚙️  Config: ${config.configPath}`);
    console.log('');

    try {
        const result = TitanBundler.bundle(targetFile, { symbolProvider, rightRail: config.rightRail });

        console.log('🎉 BUILD SUCCESSFUL! (100% Zero-JSON, 100% Zero-Regex)');
        console.log(`   ⏱️  Duration: ${result.durationMs.toFixed(2)} ms`);
        console.log(`   🧱 Total Components: ${result.componentCount}`);
        console.log(`   📦 Standalone Binary: ${result.dolpPath} (${result.dolpBuffer.length} Bytes)`);
        console.log(`   📐 24-Byte Layout Payload: Embedded in .dolp (${result.componentsTable.length} Bytes)`);
        console.log(`   🗺️  Symbol Binding Map: ${result.mapPath}\n`);

        return result;
    } catch (err) {
        console.error('❌ Build failed:', err.message);
        process.exit(1);
    }
}

module.exports = runBuild;
