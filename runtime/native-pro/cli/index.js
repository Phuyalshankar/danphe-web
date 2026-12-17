/**
 * cli/index.js
 * Danphe-Native Pro
 *
 * Master Modular CLI Dispatcher.
 * ZERO MONOLITH. Kept strictly <= 1000 lines.
 */

'use strict';

const runInit = require('./commands/init');
const runDev = require('./commands/dev');
const runBuild = require('./commands/build');
const runApk = require('./commands/apk');

function main(argv = process.argv.slice(2)) {
    const cmd = (argv[0] || 'help').toLowerCase();
    const restArgs = argv.slice(1);
    const pkg = require('../package.json');

    if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
        console.log(pkg.version || '2.0.0');
        return;
    }

    console.log(`🦚 Danphe-Native Pro CLI v${pkg.version || '2.0.0'} (Zero-JSON, Zero-Regex)\n`);

    switch (cmd) {
        case 'init':
        case 'create':
            runInit(restArgs);
            break;

        case 'dev':
        case 'start':
            runDev(restArgs);
            break;

        case 'build':
        case 'bundle':
            runBuild(restArgs);
            break;

        case 'apk':
        case 'android':
            runApk(restArgs);
            break;

        case 'test':
            require('../test/run_all_tests');
            break;

        case 'help':
        case '-h':
        case '--help':
        default:
            console.log('Usage:');
            console.log('  danphe-pro init <name>                   Scaffold a new multi-file Danphe project');
            console.log('  danphe-pro dev [app.jsx] [--port 8080]   Start Live DevServer & Hotpatch Highway');
            console.log('  danphe-pro build [app.jsx]               Compile JSX to standalone .dolp bundle');
            console.log('  danphe-pro apk [app.jsx] [--release]     Build native Android APK');
            console.log('  danphe-pro test                          Run Zero-Regex and Architecture test suite');
            console.log('  danphe-pro -v | --version                Show CLI version');
            console.log('  danphe-pro help                          Show command help\n');
            break;
    }
}

module.exports = {
    main,
    runInit,
    runDev,
    runBuild,
    runApk
};

if (require.main === module) {
    main();
}
