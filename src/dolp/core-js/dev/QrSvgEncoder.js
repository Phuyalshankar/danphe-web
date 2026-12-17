/**
 * QrSvgEncoder.js
 * 100% Pure JS, Zero-Dependency, Zero-Regex ISO/IEC 18004 QR Code SVG Generator (V1..V6, ECC-L).
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function rsRemainder(data, eccLen) {
    const gen = rsGenerator(eccLen);
    const res = new Uint8Array(data.length + eccLen);
    res.set(data, 0);
    for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
            for (let j = 0; j < gen.length; j++) {
                res[i + j] ^= gfMul(gen[j], coef);
            }
        }
    }
    return res.slice(data.length);
}

// Version specs (ECC-L): [ver, dataCap, eccPerBlock, numBlocks, alignCenter]
const VER_SPECS = [
    [1, 17, 7, 1, 0],
    [2, 32, 10, 1, 18],
    [3, 53, 15, 1, 22],
    [4, 78, 20, 1, 26],
    [5, 106, 26, 1, 30],
    [6, 134, 18, 2, 34]
];

const TOTAL_DATA_BYTES = [0, 19, 34, 55, 80, 108, 136];

function encodeBytePayload(bytes) {
    const spec = VER_SPECS.find((s) => bytes.length <= s[1]) || VER_SPECS[VER_SPECS.length - 1];
    const ver = spec[0];
    const maxDataBytes = TOTAL_DATA_BYTES[ver];
    const payload = bytes.slice(0, spec[1]);

    const bits = [];
    const pushBits = (val, count) => {
        for (let i = count - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(payload.length, 8);
    for (const b of payload) pushBits(b, 8);
    for (let i = 0; i < 4 && bits.length < maxDataBytes * 8; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byteVal = 0;
        for (let j = 0; j < 8; j++) byteVal = (byteVal << 1) | bits[i + j];
        data.push(byteVal);
    }
    let padToggle = 0;
    while (data.length < maxDataBytes) {
        data.push(padToggle === 0 ? 0xEC : 0x11);
        padToggle ^= 1;
    }

    const eccLen = spec[2];
    const blocks = spec[3];
    const blockSize = Math.floor(data.length / blocks);
    const dataBlocks = [];
    const eccBlocks = [];
    for (let b = 0; b < blocks; b++) {
        const slice = Uint8Array.from(data.slice(b * blockSize, (b + 1) * blockSize));
        dataBlocks.push(slice);
        eccBlocks.push(rsRemainder(slice, eccLen));
    }

    const interleaved = [];
    for (let i = 0; i < blockSize; i++) {
        for (let b = 0; b < blocks; b++) interleaved.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < eccLen; i++) {
        for (let b = 0; b < blocks; b++) interleaved.push(eccBlocks[b][i]);
    }

    return { ver, alignCenter: spec[4], codewords: interleaved };
}

function buildMatrix(ver, alignCenter, codewords) {
    const size = 17 + 4 * ver;
    const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, val, func = true) => {
        if (r < 0 || c < 0 || r >= size || c >= size) return;
        grid[r][c] = val ? 1 : 0;
        if (func) isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = r0 + dr;
                const c = c0 + dc;
                if (r < 0 || c < 0 || r >= size || c >= size) continue;
                const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const dark = inBox && (
                    dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
                    (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
                );
                setMod(r, c, dark ? 1 : 0, true);
            }
        }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    if (alignCenter > 0) {
        const r0 = alignCenter - 2;
        const c0 = alignCenter - 2;
        for (let dr = 0; dr < 5; dr++) {
            for (let dc = 0; dc < 5; dc++) {
                const dark = dr === 0 || dr === 4 || dc === 0 || dc === 4 || (dr === 2 && dc === 2);
                setMod(r0 + dr, c0 + dc, dark ? 1 : 0, true);
            }
        }
    }

    for (let i = 8; i < size - 8; i++) {
        setMod(6, i, (i % 2 === 0) ? 1 : 0, true);
        setMod(i, 6, (i % 2 === 0) ? 1 : 0, true);
    }
    setMod(4 * ver + 9, 8, 1, true);

    // Reserve format info cells
    for (let i = 0; i < 9; i++) {
        if (i !== 6) {
            isFunc[8][i] = 1;
            isFunc[i][8] = 1;
        }
    }
    for (let i = 0; i < 8; i++) {
        isFunc[8][size - 1 - i] = 1;
        if (i < 7) isFunc[size - 1 - i][8] = 1;
    }

    // Place data bits (mask 0: (r + c) % 2 === 0)
    const allBits = [];
    for (const cw of codewords) {
        for (let b = 7; b >= 0; b--) allBits.push((cw >> b) & 1);
    }
    let bitIdx = 0;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (let step = 0; step < size; step++) {
            const r = upward ? (size - 1 - step) : step;
            for (let dc = 0; dc < 2; dc++) {
                const c = col - dc;
                if (isFunc[r][c]) continue;
                const rawBit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
                const masked = ((r + c) % 2 === 0) ? (rawBit ^ 1) : rawBit;
                setMod(r, c, masked, false);
            }
        }
        upward = !upward;
    }

    // Write format info for ECC-L (01) + Mask 0 (000) -> 0x77C4
    const fmt = 0x77C4;
    for (let i = 0; i < 15; i++) {
        const bit = (fmt >> i) & 1;
        if (i < 6) setMod(i, 8, bit, true);
        else if (i < 8) setMod(i + 1, 8, bit, true);
        else setMod(size - 15 + i, 8, bit, true);

        if (i < 8) setMod(8, size - 1 - i, bit, true);
        else if (i < 9) setMod(8, 15 - i, bit, true);
        else setMod(8, 14 - i, bit, true);
    }

    return grid;
}

function encodeQrSvg(text, pxSize = 240) {
    const bytes = Buffer.from(String(text || 'https://danphe.org'), 'utf8');
    const { ver, alignCenter, codewords } = encodeBytePayload(bytes);
    const grid = buildMatrix(ver, alignCenter, codewords);
    const n = grid.length;
    const quiet = 2;
    const total = n + quiet * 2;
    let rects = '';
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            if (grid[r][c] === 1) {
                rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
            }
        }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pxSize}" height="${pxSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><g fill="#0f172a">${rects}</g></svg>`;
}

module.exports = { encodeQrSvg, encodeBytePayload, buildMatrix };
