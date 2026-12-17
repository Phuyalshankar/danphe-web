'use strict';

const fs = require('fs');
const path = require('path');

const srcJson = path.join(__dirname, 'danphe_icons.json');
const raw = JSON.parse(fs.readFileSync(srcJson, 'utf8'));

const entries = [];
for (const [key, icon] of Object.entries(raw)) {
    const id = icon.id !== undefined ? Number(icon.id) : parseInt(key, 10);
    const name = String(icon.name || '').trim().toLowerCase();
    const label = String(icon.label || name);
    const pathXml = String(icon.pathData || icon.path || '');
    if (id >= 0 && pathXml.length > 0) {
        entries.push({ id, name, label, pathXml });
    }
}

// Sort by id
entries.sort((a, b) => a.id - b.id);

console.log(`Packaging ${entries.length} vector icons into pure binary SISO format...`);

// First pass: serialize all records to buffers
const records = [];
for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const labelBuf = Buffer.from(item.label, 'utf8');
    const xmlBuf = Buffer.from(item.pathXml, 'utf8');

    const recBuf = Buffer.alloc(1 + nameBuf.length + 1 + labelBuf.length + 2 + xmlBuf.length);
    let offset = 0;

    recBuf.writeUInt8(nameBuf.length, offset);
    offset += 1;
    nameBuf.copy(recBuf, offset);
    offset += nameBuf.length;

    recBuf.writeUInt8(labelBuf.length, offset);
    offset += 1;
    labelBuf.copy(recBuf, offset);
    offset += labelBuf.length;

    recBuf.writeUInt16LE(xmlBuf.length, offset);
    offset += 2;
    xmlBuf.copy(recBuf, offset);

    records.push({
        id: item.id,
        buffer: recBuf
    });
}

// Header: 8 bytes
// Index table: entries.length * 8 bytes
const headerLen = 8;
const indexTableLen = entries.length * 8;
let currentDataOffset = headerLen + indexTableLen;

const headerBuf = Buffer.alloc(headerLen);
headerBuf.write('DICO', 0, 4, 'ascii'); // Magic
headerBuf.writeUInt16LE(1, 4);           // Version
headerBuf.writeUInt16LE(entries.length, 6); // Count

const indexBuf = Buffer.alloc(indexTableLen);
for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const entryOffset = i * 8;
    indexBuf.writeUInt16LE(rec.id, entryOffset);
    indexBuf.writeUInt32LE(currentDataOffset, entryOffset + 2);
    indexBuf.writeUInt16LE(rec.buffer.length, entryOffset + 6);
    currentDataOffset += rec.buffer.length;
}

const finalBuf = Buffer.concat([
    headerBuf,
    indexBuf,
    ...records.map(r => r.buffer)
]);

// Write to danphe_icons.bin
const outBin = path.join(__dirname, 'danphe_icons.bin');
fs.writeFileSync(outBin, finalBuf);

console.log(`✅ Pure Binary SISO Icon Table generated:`);
console.log(`   File: ${outBin}`);
console.log(`   Size: ${finalBuf.length} bytes (vs JSON: ${fs.statSync(srcJson).size} bytes)`);
console.log(`   Total Icons: ${entries.length}`);

// Copy to Android assets locations
const assetDest1 = path.resolve(__dirname, '../../danphe-native/.danphe-android/app/src/main/assets/danphe_icons.bin');
const assetDest2 = path.resolve(__dirname, '../../danphe-native/runtime/android/app/src/main/assets/danphe_icons.bin');

if (fs.existsSync(path.dirname(assetDest1))) {
    fs.writeFileSync(assetDest1, finalBuf);
    console.log(`   Synced to: ${assetDest1}`);
}
if (fs.existsSync(path.dirname(assetDest2))) {
    fs.writeFileSync(assetDest2, finalBuf);
    console.log(`   Synced to: ${assetDest2}`);
}
