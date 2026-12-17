'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('node:assert');

console.log('🛡️ Running Phase 5.2 Zero-Hardcode Framework CI Audit...');

const FORBIDDEN = [
    'huawei', 'sungrow', 'deye', 'growatt', 'eastron',
    'solar_hybrid', 'ats_amf', 'apfc_12step', 'mcc_motor', 'ups_dsp',
    'com4', '192.168.1.', 'school-tabbar', 'sch001'
];

// Exclude test harnesses / CLI utilities / pre-existing unrelated files outside generic engine
const roots = [
    'D:/danphe-web/src',
    'D:/danphe-native-pro/core-android',
    'D:/danphe-native-pro/core-js',
    'D:/danphe-native-pro/bundle',
    'D:/danphe-native-pro/android/app/src/main/java'
];

function walk(dir, out) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
            if (ent.name === 'node_modules' || ent.name === 'build' || ent.name === '.gradle') continue;
            walk(full, out);
        } else if (/\.(js|kt|java)$/i.test(ent.name)) {
            out.push(full);
        }
    }
}

const files = [];
for (const r of roots) walk(r, files);

const hits = [];
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const lower = lines[i].toLowerCase();
        for (const kw of FORBIDDEN) {
            // Word/token boundary check cleanly without regex
            let idx = lower.indexOf(kw);
            while (idx !== -1) {
                const prev = idx > 0 ? lower[idx - 1] : ' ';
                const next = idx + kw.length < lower.length ? lower[idx + kw.length] : ' ';
                const isWordChar = (c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '_';
                if (!isWordChar(prev) && !isWordChar(next)) {
                    hits.push(`${f}:${i + 1} matches "${kw}"`);
                    break;
                }
                idx = lower.indexOf(kw, idx + 1);
            }
        }
    }
}

if (hits.length > 0) {
    console.error('❌ Zero-Hardcode Violations Found:\n' + hits.join('\n'));
    process.exit(1);
}

console.log(`✅ Zero-Hardcode CI Audit PASSED (${files.length} framework files scanned, 0 violations)!`);
