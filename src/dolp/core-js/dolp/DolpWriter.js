/**
 * DolpWriter.js
 * Danphe shared .dolp writer — the ONE JS-side .dolp generation system.
 *
 * Implements register-plan/23_DOLP_WIRE_CONTRACT.md exactly:
 *   container: 24B little-endian header + N x 24B big-endian component
 *              headers + meta section + XOR32 footer.
 *   meta:      u16BE count, u16BE protocolVer, then per component
 *              u16BE textLen + text, u16BE actionLen + action, tail
 *              (33 bytes for 0x0300, 48 bytes for 0x0301).
 *
 * Supersedes every per-repo writer (bundle/TitanBundler container code,
 * TitanBinaryBundle v2.0, DolphinBinaryProtocol v2.0, BinaryEmitter,
 * BundleHeaderBuilder). Repo bundlers are now thin adapters that compile
 * JSX/vnode into component descriptors and call serializeDolp().
 *
 * Component descriptor:
 *   { header24: Uint8Array(24), text: string, action: string,
 *     pageNum, targetReg, targetSlot, targetVal, styleState: object }
 * styleState is the object emitted by Tailwind12BankRegistry.parseClasses
 * (see packMetaTail for the consumed fields).
 *
 * This file is BYTE-IDENTICAL in danphe-native-pro, danphe-telecom,
 * danphe-lvgl (core-js/dolp/) and danphe-web (src/dolp/).
 * ZERO REGEX. ZERO JSON. No filesystem access.
 */

'use strict';

const {
    MAGIC,
    PROTOCOL_VER_0300,
    PROTOCOL_VER_0301,
    DEFAULT_PROTOCOL_VER,
    HEADER_SIZE,
    COMPONENT_SIZE,
    TAIL_SIZE_0300,
    TAIL_SIZE_0301,
    FLAG_RIGHT_RAIL_DISABLED
} = require('./DolpConstants');

function borderSideMaskOf(s) {
    return ((s.borderTopWidth > 0) ? 1 : 0) |
           ((s.borderRightWidth > 0) ? 2 : 0) |
           ((s.borderBottomWidth > 0) ? 4 : 0) |
           ((s.borderLeftWidth > 0) ? 8 : 0);
}

function borderStyleCodeOf(s) {
    let code = 0;
    if (s.borderStyle === 'dashed') code = 1;
    else if (s.borderStyle === 'dotted') code = 2;
    if (code === 0 && s.borderStyleSlot !== undefined) {
        if (s.borderStyleSlot === 9) code = 1;        // dashed
        else if (s.borderStyleSlot === 10) code = 2;  // dotted
    }
    // High nibble: directional side mask (1=T, 2=R, 4=B, 8=L; 0/15 = all sides).
    return (code & 0x0F) | ((borderSideMaskOf(s) & 0x0F) << 4);
}

// True when any styleState carries data that only exists in the 48-byte
// v0x0301 tail. Registry defaults (scale=1, fontFamily='sans-serif') never
// trigger, so 'auto' keeps legacy apps byte-identical 0x0300 output.
function needsV301Tail(s) {
    if (!s) return false;
    if (s.scale !== undefined && s.scale !== 1) return true;
    if ((s.rotate || 0) !== 0) return true;
    if ((s.durationMs || 0) > 0) return true;
    if (s.fontFamily === 'serif' || s.fontFamily === 'monospace') return true;
    if ((s.gridCols || 0) > 0) return true;
    const styleCode = borderStyleCodeOf(s) & 0x0F;
    if (styleCode > 0) return true;
    const sideMask = borderSideMaskOf(s);
    if (sideMask !== 0 && sideMask !== 15) return true; // partial-side border
    if ((s.maxWidth || 0) > 0) return true;
    if (s.letterSpacing !== undefined) return true;
    if (s.leadingMultiplier !== undefined) return true;
    return false;
}

function normalizeRequestedVer(requested) {
    if (requested === undefined || requested === null) return DEFAULT_PROTOCOL_VER;
    if (requested === 'auto') return 'auto';
    if (typeof requested === 'number') {
        if (requested === PROTOCOL_VER_0300 || requested === PROTOCOL_VER_0301) return requested;
    } else if (typeof requested === 'string') {
        const t = requested.toLowerCase().trim();
        if (t === 'auto') return 'auto';
        if (t === '0x0300' || t === '0300' || t === '3.0') return PROTOCOL_VER_0300;
        if (t === '0x0301' || t === '0301' || t === '3.1') return PROTOCOL_VER_0301;
    }
    throw new Error('DolpWriter: unsupported protocolVer "' + requested + '" (expected 0x0300, 0x0301 or "auto")');
}

function resolveProtocolVer(requested, components) {
    const norm = normalizeRequestedVer(requested);
    if (norm !== 'auto') return norm;
    const list = components || [];
    for (let i = 0; i < list.length; i++) {
        if (needsV301Tail(list[i] && list[i].styleState)) return PROTOCOL_VER_0301;
    }
    return PROTOCOL_VER_0300;
}

function intValue(v, fallback) {
    if (v === undefined || v === null) return fallback;
    const n = Number(v);
    return isNaN(n) ? fallback : Math.trunc(n);
}

// Pack the fixed-size meta tail. Bytes 0..32 are identical in 0x0300 and
// 0x0301; bytes 33..47 exist only in 0x0301 (see contract section 5).
function packMetaTail(record, protocolVer) {
    const s = (record && record.styleState) || {};
    const tailSize = protocolVer >= PROTOCOL_VER_0301 ? TAIL_SIZE_0301 : TAIL_SIZE_0300;
    const tail = Buffer.alloc(tailSize);

    const pageNum = intValue(record.pageNum, -1);
    const targetReg = intValue(record.targetReg, 0);
    const targetSlot = intValue(record.targetSlot, 0);
    const targetVal = intValue(record.targetVal, -1);

    let weightCode = 0;
    if (s.fontWeight >= 700) weightCode = 2;        // bold
    else if (s.fontWeight >= 600) weightCode = 1;   // semibold
    let alignCode = 0;
    if (s.textAlign === 'center') alignCode = 1;
    else if (s.textAlign === 'right') alignCode = 2;
    const maxLines = Math.min(15, Math.max(0, s.maxLines || (s.truncate ? 1 : 0)));
    // textAlign byte packs alignment (low nibble) + maxLines/truncate (high nibble).
    const alignByte = ((maxLines & 0x0F) << 4) | (alignCode & 0x0F);

    const fxMode = s.fxMode || 0;
    // gradDir byte packs direction (low nibble) + DolphinCSS fxMode (high nibble).
    const gradDir = ((fxMode & 0x0F) << 4) | ((s.gradDir || 0) & 0x0F);
    const mdDir = (s.mdDir !== undefined) ? s.mdDir : -1;

    tail.writeInt8(pageNum, 0);
    tail.writeUInt16BE(targetReg, 1);
    tail.writeUInt8(targetSlot, 3);
    tail.writeInt32BE(targetVal, 4);
    tail.writeUInt8(s.textColorId || 0, 8);
    tail.writeUInt8(s.textShade || 0, 9);
    tail.writeUInt8(s.fontSizeSp || 0, 10);
    tail.writeUInt8(weightCode, 11);
    tail.writeUInt8(alignByte, 12);
    tail.writeUInt8(gradDir, 13);
    tail.writeUInt8(s.gradFromColorId || 0, 14);
    tail.writeUInt8(s.gradFromShade || 0, 15);
    tail.writeUInt8(s.gradToColorId || 0, 16);
    tail.writeUInt8(s.gradToShade || 0, 17);
    tail.writeUInt8(s.animType || 0, 18);
    tail.writeInt8(mdDir, 19);
    tail.writeUInt16BE(intValue(s.mdWidth, 0), 20);
    tail.writeUInt8(s.posCode || 0, 22);
    tail.writeInt16BE((s.top !== null && s.top !== undefined) ? s.top : -9999, 23);
    tail.writeInt16BE((s.right !== null && s.right !== undefined) ? s.right : -9999, 25);
    tail.writeInt16BE((s.bottom !== null && s.bottom !== undefined) ? s.bottom : -9999, 27);
    tail.writeInt16BE((s.left !== null && s.left !== undefined) ? s.left : -9999, 29);
    tail.writeUInt8(s.zIndex || 0, 31);
    tail.writeUInt8(s.isHidden || 0, 32);

    if (tailSize >= TAIL_SIZE_0301) {
        const scaleFixed = s.scale !== undefined ? Math.round(s.scale * 1000) : 1000; // 1.0 = 1000
        let fontFamilyCode = 0;
        if (s.fontFamily === 'sans-serif') fontFamilyCode = 1;
        else if (s.fontFamily === 'serif') fontFamilyCode = 2;
        else if (s.fontFamily === 'monospace') fontFamilyCode = 3;
        tail.writeUInt16BE(scaleFixed, 33);                                        // scale x1000
        tail.writeInt16BE(intValue(s.rotate, 0), 35);                              // rotate degrees
        tail.writeUInt16BE(intValue(s.durationMs, 0), 37);                         // duration ms
        tail.writeUInt8(fontFamilyCode, 39);                                       // fontFamily
        tail.writeUInt8(intValue(s.gridCols, 0), 40);                              // gridCols
        tail.writeUInt8(borderStyleCodeOf(s), 41);                                 // borderStyle + side mask
        tail.writeUInt16BE(intValue(s.maxWidth, 0), 42);                           // maxWidth dp
        tail.writeInt16BE(s.letterSpacing !== undefined ? Math.round(s.letterSpacing * 100) : 0, 44);
        tail.writeUInt16BE(s.leadingMultiplier !== undefined ? Math.round(s.leadingMultiplier * 100) : 0, 46);
    }
    return tail;
}

// XOR32 over every complete 32-bit LE word. Trailing partial word is
// ignored — identical to the C++ TitanDolpReader and Kotlin readers.
function xor32Checksum(buf) {
    let checksum = 0;
    for (let i = 0; i + 4 <= buf.length; i += 4) {
        checksum ^= buf.readUInt32LE(i);
    }
    return checksum >>> 0;
}

function isSvgPathData(name) {
    if (typeof name !== 'string' || name.length <= 2) return false;
    const c0 = name[0];
    const c1 = name[1];
    if (c0 !== 'M' && c0 !== 'm') return false;
    return c1 === ' ' || c1 === '-' || (c1 >= '0' && c1 <= '9');
}

// Shared meta-text derivation (trunk bundler precedence). iconResolver is
// optional: (iconName) => pathData string | null. It is only consulted for
// icon components whose name is not already raw SVG path data.
function resolveComponentText(comp, iconResolver) {
    const c = comp || {};
    const props = c.props || {};
    const tag = c.tag || '';
    if (tag === 'icon' || tag === 'i' || tag === 'Icon') {
        const iconName = props.name || props.icon || c.text || '';
        if (isSvgPathData(iconName)) return String(iconName);
        if (typeof iconResolver === 'function') {
            const resolved = iconResolver(iconName);
            if (resolved) return String(resolved);
        }
        return String(iconName);
    }
    if (tag === 'img' || tag === 'image' || tag === 'video') {
        return String(props.src || c.text || '');
    }
    if (tag === 'svg' || tag === 'canvas') {
        return String(props.preset || props.src || c.text || '');
    }
    if (tag === 'input' || tag === 'textarea') {
        return String(props.placeholder || props.value || c.text || '');
    }
    if (c.text !== undefined && c.text !== null) return String(c.text);
    if (props.label !== undefined && props.label !== null) return String(props.label);
    return '';
}

/**
 * Serialize component descriptors into a complete .dolp capsule.
 * @param {object} options
 * @param {Array}  options.components  descriptors (see file header)
 * @param {number} [options.flags]     container flags u16 (default 0)
 * @param {number|string} [options.protocolVer] 0x0300 | 0x0301 | 'auto'
 *        (default: 0x0301, the current contract version)
 * @param {Function} [options.signer]  optional (unsignedBuffer) => Buffer,
 *        applied after the checksum footer (see DolpSign.signBundle)
 * @returns {{dolpBuffer, buffer, unsignedBuffer, metaBuffer,
 *            componentsTable, protocolVer, flags, componentCount}}
 */
function serializeDolp(options) {
    const opts = options || {};
    const components = opts.components || [];
    const flags = intValue(opts.flags, 0) & 0xFFFF;
    const protocolVer = resolveProtocolVer(opts.protocolVer, components);

    const compBufs = [];
    for (let i = 0; i < components.length; i++) {
        const hb = Buffer.from((components[i] && components[i].header24) || []);
        if (hb.length !== COMPONENT_SIZE) {
            throw new Error('DolpWriter: component ' + i + ' header24 must be exactly 24 bytes, got ' + hb.length);
        }
        compBufs.push(hb);
    }
    const componentsTable = Buffer.concat(compBufs);

    const metaBuffers = [];
    const metaHdr = Buffer.alloc(4);
    metaHdr.writeUInt16BE(components.length, 0);
    metaHdr.writeUInt16BE(protocolVer, 2);
    metaBuffers.push(metaHdr);

    for (let i = 0; i < components.length; i++) {
        const c = components[i];
        const textBytes = Buffer.from(c.text === undefined || c.text === null ? '' : String(c.text), 'utf8');
        const actionBytes = Buffer.from(c.action === undefined || c.action === null ? '' : String(c.action), 'utf8');
        if (textBytes.length > 0xFFFF) {
            throw new Error('DolpWriter: component ' + i + ' text exceeds 65535 bytes (0xE005)');
        }
        if (actionBytes.length > 0xFFFF) {
            throw new Error('DolpWriter: component ' + i + ' action exceeds 65535 bytes (0xE005)');
        }
        const textHdr = Buffer.alloc(2);
        textHdr.writeUInt16BE(textBytes.length, 0);
        metaBuffers.push(textHdr);
        if (textBytes.length > 0) metaBuffers.push(textBytes);

        const actionHdr = Buffer.alloc(2);
        actionHdr.writeUInt16BE(actionBytes.length, 0);
        metaBuffers.push(actionHdr);
        if (actionBytes.length > 0) metaBuffers.push(actionBytes);

        metaBuffers.push(packMetaTail(c, protocolVer));
    }
    const metaBuffer = Buffer.concat(metaBuffers);

    const metaOffset = HEADER_SIZE + componentsTable.length;
    const header = Buffer.alloc(HEADER_SIZE);
    MAGIC.copy(header, 0);                                   // 0..3: DOLP
    header.writeUInt16LE(protocolVer, 4);                    // 4..5: version
    header.writeUInt16LE(flags, 6);                          // 6..7: flags
    header.writeUInt16LE(components.length, 8);              // 8..9: count
    header.writeUInt32LE(HEADER_SIZE, 10);                   // 10..13: layout offset
    header.writeUInt32LE(metaOffset, 14);                    // 14..17: meta offset
    header.writeUInt32LE(metaBuffer.length, 18);             // 18..21: meta length
    header.writeUInt16LE(0x0000, 22);                        // 22..23: reserved

    const payload = Buffer.concat([header, componentsTable, metaBuffer]);
    const footer = Buffer.alloc(4);
    footer.writeUInt32LE(xor32Checksum(payload), 0);
    const unsignedBuffer = Buffer.concat([payload, footer]);

    const dolpBuffer = typeof opts.signer === 'function'
        ? opts.signer(unsignedBuffer)
        : unsignedBuffer;

    return {
        dolpBuffer,
        buffer: dolpBuffer,
        unsignedBuffer,
        metaBuffer,
        componentsTable,
        protocolVer,
        flags,
        componentCount: components.length
    };
}

module.exports = {
    serializeDolp,
    packMetaTail,
    needsV301Tail,
    resolveProtocolVer,
    borderStyleCodeOf,
    borderSideMaskOf,
    xor32Checksum,
    isSvgPathData,
    resolveComponentText,
    FLAG_RIGHT_RAIL_DISABLED
};
