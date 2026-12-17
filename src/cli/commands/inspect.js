'use strict';

/**
 * 🌊 Dolphin CLI — `inspect` command
 * Decode and pretty-print a .dolp binary bundle.
 *
 * Usage: dolphin inspect <file.dolp>
 */

const path = require('path');
const fs   = require('fs');
const DolpReader = require('../../dolp/core-js/dolp/DolpReader');
const { OpcodeToHtmlTag } = require('../../dolp/core-js/jsx/HtmlOpcodes');

function printCanonicalBundle(buf, resolved) {
    const parsed = DolpReader.parseDolpFull(buf);
    console.log('');
    console.log('  🌊 DOLPHIN BUNDLE INSPECTOR');
    console.log('  ═════════════════════════════════════════');
    console.log(`  File:       ${path.basename(resolved)}`);
    console.log(`  Size:       ${buf.length} bytes`);
    console.log(`  Magic:      ${parsed.magic}`);
    console.log(`  Version:    ${parsed.versionString}`);
    console.log(`  Checksum:   valid`);
    console.log(`  Components: ${parsed.componentCount}`);
    parsed.headers.forEach((header, i) => {
        const tag = OpcodeToHtmlTag.get(header.opcode) || `0x${header.opcode.toString(16).padStart(2, '0')}`;
        const meta = parsed.meta[i];
        console.log(`  [${i}] <${tag}> opcode=0x${header.opcode.toString(16).padStart(2, '0')} reg=0x${header.regAddress.toString(16).padStart(4, '0')}`);
        if (meta.text) console.log(`       Text: ${meta.text}`);
        if (meta.action) console.log(`       Action: ${meta.action}`);
    });
    console.log('  ═════════════════════════════════════════');
    console.log('');
}

function cmdInspect(filePath) {
    if (!filePath) {
        console.error('❌  Usage: dolphin inspect <file.dolp>');
        process.exit(1);
    }

    const resolved = path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(resolved)) {
        console.error(`❌  File not found: ${resolved}`);
        process.exit(1);
    }

    const buf      = fs.readFileSync(resolved);

    try {
        const version = buf.length >= 6 ? buf.readUInt16LE(4) : 0;
        if (version === 0x0300 || version === 0x0301) {
            printCanonicalBundle(buf, resolved);
            return;
        }

        // Keep inspection of previously generated 0x0200 bundles during migration.
        const { DolphinBinaryProtocol } = require('../../protocol/DolphinBinaryProtocol');
        const protocol = new DolphinBinaryProtocol();
        const parsed = protocol.deserialize(buf);

        console.log('');
        console.log('  🌊 DOLPHIN BUNDLE INSPECTOR');
        console.log('  ═════════════════════════════════════════');
        console.log(`  File:       ${path.basename(resolved)}`);
        console.log(`  Size:       ${buf.length} bytes`);
        console.log(`  Magic:      ${parsed.magic}`);
        console.log(`  Version:    ${parsed.version}`);
        console.log(`  Checksum:   ${parsed.checksumValid ? '✅ valid' : '❌ INVALID'}`);
        console.log(`  Screens:    ${parsed.scrCount}`);
        parsed.screens.forEach((s, i) => {
            console.log(`    [${i}] "${s.name}"  compOff=${s.compOff}  compCnt=${s.compCnt}  data=${s.dataLen}B`);
        });
        console.log(`  Components: ${parsed.compCount}`);
        parsed.components.forEach((c, i) => {
            console.log(protocol.inspectComponent(c, i));
        });
        console.log('  ═════════════════════════════════════════');
        console.log('');
    } catch (err) {
        console.error(`❌  Parse error: ${err.message}`);
        process.exit(1);
    }
}

module.exports = { cmdInspect };
