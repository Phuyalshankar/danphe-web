'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/**
 * Packs JSX `const x = reg([...]);` seed arrays directly into the DOLP v0x0301
 * capsule's meta section as a self-contained binary tail block:
 *   "SEED" (4B) + listCount (u16LE) + [listReg(u16LE) rowCount(u16LE) rows...] + bodyLen(u32LE) + "DSED" (4B)
 * Offline-first, zero DevServer state, zero JSON, zero regex parsing on Native.
 */
function packSeedBlockIntoDolp(dolpBuf, appPath) {
    if (!Buffer.isBuffer(dolpBuf) || dolpBuf.length < 28) return dolpBuf;
    if (dolpBuf[0] !== 0x44 || dolpBuf[1] !== 0x4F || dolpBuf[2] !== 0x4C || dolpBuf[3] !== 0x50) return dolpBuf;

    const compCount = dolpBuf.readUInt16LE(8);
    const layoutOff = dolpBuf.readUInt32LE(10);
    const metaOff = dolpBuf.readUInt32LE(14);
    const metaLen = dolpBuf.readUInt32LE(18);
    const layoutLen = compCount * 24;
    if (layoutOff + layoutLen > dolpBuf.length || metaOff + metaLen > dolpBuf.length) return dolpBuf;

    // 1. Collect actual 0x32 (<list>) regAddresses AND their meta.action from the binary layout (SSOT)
    const actualLists = [];
    for (let i = 0; i < compCount; i++) {
        const off = layoutOff + i * 24;
        if (dolpBuf[off + 1] === 0x32) {
            actualLists.push({ listReg: dolpBuf.readUInt16BE(off + 22), compIndex: i, collection: '' });
        }
    }
    if (actualLists.length === 0) return dolpBuf;

    // Also parse meta.action for each 0x32 so matching is collection-name-based (order-independent!)
    {
        const metaBuf = dolpBuf.slice(metaOff, metaOff + metaLen);
        let mp = 0;
        const mEnd = metaBuf.length;
        // Skip optional leading 4-byte count or check ComponentMeta stream
        const byIndex = new Map(actualLists.map(x => [x.compIndex, x]));
        // Walk meta by matching known "collection:" prefixes directly if compCount aligns
        const mCount = (mp + 4 <= mEnd) ? metaBuf.readUInt32BE(0) : 0;
        if (mCount === compCount) {
            mp = 4;
            for (let i = 0; i < compCount && mp + 1 <= mEnd; i++) {
                // Skip exact v0x0301 meta record (variable length): read text(len+bytes), action(len+bytes)
                if (mp + 24 > mEnd) break;
                const styleLen = metaBuf.readUInt16BE(mp); mp += 2 + styleLen;
                if (mp + 4 > mEnd) break;
                const tLen = metaBuf.readUInt32BE(mp); mp += 4;
                if (mp + tLen > mEnd) break;
                mp += tLen;
                if (mp + 2 > mEnd) break;
                const aLen = metaBuf.readUInt16BE(mp); mp += 2;
                if (mp + aLen > mEnd) break;
                const act = metaBuf.slice(mp, mp + aLen).toString('utf8'); mp += aLen;
                // Fixed tail: pageNum(1) + targetReg(2) + targetSlot(1) + targetVal(4)
                mp += 8;
                const hit = byIndex.get(i);
                if (hit && act.startsWith('collection:')) {
                    hit.collection = act.slice('collection:'.length).split('|')[0].split(';')[0].trim();
                }
            }
        }
    }

    // 2. Scan entry + imported components/pages IN RENDER ORDER for `reg([...])` literals and `<list ...>` declarations
    const arraySeeds = {};
    const listBindings = [];
    const scanFiles = [appPath];
    const projectDir = path.dirname(appPath);
    try {
        const entrySrc = fs.readFileSync(appPath, 'utf8');
        const impRe = /import\s+([A-Za-z0-9_]+)\s+from\s+['"](\.[^'"]+)['"]/g;
        const imported = [];
        let im;
        while ((im = impRe.exec(entrySrc)) !== null) {
            const p = path.resolve(projectDir, im[1]);
            const usageIdx = entrySrc.indexOf('<' + im[1]);
            if (fs.existsSync(p)) imported.push({ p, usageIdx: usageIdx >= 0 ? usageIdx : 999999 });
        }
        imported.sort((a, b) => a.usageIdx - b.usageIdx);
        for (const item of imported) {
            if (!scanFiles.includes(item.p)) scanFiles.push(item.p);
        }
    } catch (_) {}
    for (const sub of ['pages', 'components']) {
        const subDir = path.join(projectDir, sub);
        if (fs.existsSync(subDir)) {
            for (const entry of fs.readdirSync(subDir)) {
                if (entry.endsWith('.jsx') || entry.endsWith('.js')) {
                    const p = path.join(subDir, entry);
                    if (!scanFiles.includes(p)) scanFiles.push(p);
                }
            }
        }
    }

    for (const fp of scanFiles) {
        if (!fs.existsSync(fp)) continue;
        const srcText = fs.readFileSync(fp, 'utf8');
        let searchFrom = 0;
        while (true) {
            const m = srcText.slice(searchFrom).match(/(?:const|let|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*reg\s*\(\s*(\[)/);
            if (!m) break;
            const varName = m[1];
            const arrStart = searchFrom + m.index + m[0].length - 1;
            let depth = 0, i = arrStart, inStr = null;
            while (i < srcText.length) {
                const ch = srcText[i];
                if (inStr) {
                    if (ch === inStr && srcText[i - 1] !== '\\') inStr = null;
                } else if (ch === '\'' || ch === '"' || ch === '`') {
                    inStr = ch;
                } else if (ch === '[') {
                    depth++;
                } else if (ch === ']') {
                    depth--;
                    if (depth === 0) break;
                }
                i++;
            }
            if (depth === 0) {
                try {
                    const arrLiteral = srcText.slice(arrStart, i + 1);
                    const evaluated = vm.runInNewContext(`(${arrLiteral})`, {}, { timeout: 50 });
                    if (Array.isArray(evaluated)) arraySeeds[varName] = evaluated;
                } catch (_) {}
            }
            searchFrom = i + 1;
        }

        const listRegex = /<list\b([^>]*)>/gi;
        let lm;
        while ((lm = listRegex.exec(srcText)) !== null) {
            const attrs = lm[1] || '';
            const colM = attrs.match(/collection\s*=\s*["']([^"']+)["']/);
            const dataM = attrs.match(/data\s*=\s*\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/);
            listBindings.push({
                collection: colM ? colM[1] : '',
                dataVar: dataM ? dataM[1] : (colM ? colM[1] : '')
            });
        }
    }

    // 3. Pair each 0x32 regAddress with its matching seed rows (collection match first, then render order)
    const bindingByCol = new Map();
    for (const b of listBindings) {
        if (b.collection) bindingByCol.set(b.collection, b);
    }
    const listEntries = [];
    for (let idx = 0; idx < actualLists.length; idx++) {
        const info = actualLists[idx];
        const binding = (info.collection && bindingByCol.get(info.collection)) || listBindings[idx] || {};
        const rows = (binding.dataVar && arraySeeds[binding.dataVar]) ||
                     (binding.collection && arraySeeds[binding.collection]) ||
                     (info.collection && arraySeeds[info.collection]) || null;
        if (info.listReg > 0 && Array.isArray(rows) && rows.length > 0) {
            listEntries.push({ listReg: info.listReg, rows });
        }
    }
    if (listEntries.length === 0) return dolpBuf;

    // 4. Encode binary SEED block
    const bodyParts = [];
    const header = Buffer.alloc(6);
    header.write('SEED', 0, 'ascii');
    header.writeUInt16LE(listEntries.length, 4);
    bodyParts.push(header);

    for (const entry of listEntries) {
        const rowCount = Math.min(entry.rows.length, 4096);
        const lh = Buffer.alloc(4);
        lh.writeUInt16LE(entry.listReg & 0xFFFF, 0);
        lh.writeUInt16LE(rowCount, 2);
        bodyParts.push(lh);

        for (let r = 0; r < rowCount; r++) {
            const doc = entry.rows[r] || {};
            const kv = Object.entries(doc).filter(([k, v]) => k && v !== undefined && v !== null);
            const fc = Math.min(kv.length, 255);
            bodyParts.push(Buffer.from([fc]));
            for (let f = 0; f < fc; f++) {
                const kb = Buffer.from(String(kv[f][0]), 'utf8').slice(0, 255);
                const vb = Buffer.from(String(kv[f][1]), 'utf8').slice(0, 65535);
                const kl = Buffer.from([kb.length]);
                const vl = Buffer.alloc(2);
                vl.writeUInt16LE(vb.length, 0);
                bodyParts.push(kl, kb, vl, vb);
            }
        }
    }

    const body = Buffer.concat(bodyParts);
    const footer = Buffer.alloc(8);
    footer.writeUInt32LE(body.length, 0);
    footer.write('DSED', 4, 'ascii');
    const seedBlock = Buffer.concat([body, footer]);

    // 5. Append right at the end of meta section and update metaLen header
    const before = dolpBuf.slice(0, metaOff + metaLen);
    const after = dolpBuf.slice(metaOff + metaLen);
    const out = Buffer.concat([before, seedBlock, after]);
    out.writeUInt32LE(metaLen + seedBlock.length, 18);
    return out;
}

module.exports = { packSeedBlockIntoDolp };
