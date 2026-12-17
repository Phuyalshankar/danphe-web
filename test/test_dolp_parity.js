'use strict';

/**
 * test/test_dolp_parity.js — JS `.dolp` Unification parity gate.
 *
 * danphe-web को canonical pipeline (src/dolp) बाट school को app.jsx compile
 * गरी native-pro ले निकालेको golden app.dolp सँग byte-identical छ कि जाँच्छ।
 * दुई encoder एक भएपछि यो test CI मा लक हुन्छ।
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TitanBundler = require('../src/dolp/bundle/TitanBundler');

const GOLDEN_SHA256 = 'A6856BEF4CF55B49F699628B3C00203696CCDD70884899C3C62B75451941FAF0';
const SCHOOL_ROOT = 'D:/danphe-school';

const schoolPack = require(path.join(SCHOOL_ROOT, 'pack', 'school_pack'));

const outDir = path.join(__dirname, '.parity_out');
fs.mkdirSync(outDir, { recursive: true });

const res = TitanBundler.bundle(path.join(SCHOOL_ROOT, 'ui', 'app.jsx'), {
    outDir,
    symbolProvider: schoolPack,
    devHost: false
});

const sha = crypto.createHash('sha256').update(res.dolpBuffer).digest('hex').toUpperCase();

console.log('components :', res.componentCount);
console.log('bytes      :', res.dolpBuffer.length);
console.log('sha256     :', sha);
console.log('golden     :', GOLDEN_SHA256);
console.log('PARITY     :', sha === GOLDEN_SHA256 ? 'PASS' : 'FAIL');

process.exit(sha === GOLDEN_SHA256 ? 0 : 1);
