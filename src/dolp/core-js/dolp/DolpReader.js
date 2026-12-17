/**
 * DolpReader.js
 * Danphe shared .dolp reader — the ONE JS-side .dolp parsing system.
 *
 * Mirrors the C++ TitanDolpReader capsule checks and the version-driven
 * meta tail rule of register-plan/23_DOLP_WIRE_CONTRACT.md:
 *   - magic + protocol version (0x0300 / 0x0301 only) + XOR32 checksum are
 *     verified before any record is exposed;
 *   - a trailing DSIG signature trailer (see DolpSign.js) is stripped
 *     before the checksum is evaluated;
 *   - the meta tail size comes from the protocol version (33 or 48),
 *     never from a hardcoded record size.
 *
 * This file is BYTE-IDENTICAL in danphe-native-pro, danphe-telecom,
 * danphe-lvgl (core-js/dolp/) and danphe-web (src/dolp/).
 * ZERO REGEX. ZERO JSON.
 */

'use strict';

const {
    MAGIC_STR,
    DSIG_MAGIC,
    DSIG_TRAILER_LEN,
    CONTAINER_MIN_SIZE,
    HEADER_SIZE,
    COMPONENT_SIZE,
    META_HEAD_SIZE,
    TAIL_SIZE_0300,
    TAIL_SIZE_0301,
    PROTOCOL_VER_0301,
    isSupportedVersion,
    tailSizeForVersion,
    formatVersionString
} = require('./DolpConstants');
const { xor32Checksum } = require('./DolpWriter');

function toBuffer(input) {
    if (Buffer.isBuffer(input)) return input;
    if (input instanceof Uint8Array) {
        return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
    }
    return Buffer.from(input);
}

// Returns the unsigned capsule plus a signed flag. A DSIG trailer is only
// recognised at the exact trailer position, mirroring DolpSign layout.
function stripSignature(input) {
    const buf = toBuffer(input);
    if (buf.length >= CONTAINER_MIN_SIZE + DSIG_TRAILER_LEN) {
        const at = buf.length - DSIG_TRAILER_LEN;
        if (buf.slice(at, at + 4).equals(DSIG_MAGIC)) {
            return { bundle: buf.slice(0, at), signed: true };
        }
    }
    return { bundle: buf, signed: false };
}

function hasSignatureTrailer(input) {
    return stripSignature(input).signed;
}

/**
 * Parse and validate a complete .dolp capsule.
 * Throws on any contract violation (bad magic/version/checksum/offsets).
 * @returns container fields + layoutBytes/metaBytes Buffers + components
 */
function parseDolp(input) {
    const stripped = stripSignature(input);
    const buf = stripped.bundle;

    if (buf.length < CONTAINER_MIN_SIZE) {
        throw new Error('DolpReader: bundle too small (' + buf.length + ' bytes, minimum ' + CONTAINER_MIN_SIZE + ')');
    }
    const magic = buf.slice(0, 4).toString('ascii');
    if (magic !== MAGIC_STR) {
        throw new Error('DolpReader: invalid magic "' + magic + '" (expected "DOLP")');
    }

    const version = buf.readUInt16LE(4);
    if (!isSupportedVersion(version)) {
        throw new Error('DolpReader: unsupported protocol version 0x' + version.toString(16) + ' (0xE009)');
    }

    const payloadLen = buf.length - 4;
    const expected = buf.readUInt32LE(payloadLen);
    const actual = xor32Checksum(buf.slice(0, payloadLen));
    if (expected !== actual) {
        throw new Error('DolpReader: checksum mismatch (0xE00A)');
    }

    const flags = buf.readUInt16LE(6);
    const componentCount = buf.readUInt16LE(8);
    const layoutOffset = buf.readUInt32LE(10);
    const metaOffset = buf.readUInt32LE(14);
    const metaLength = buf.readUInt32LE(18);
    const layoutLen = componentCount * COMPONENT_SIZE;

    if (layoutOffset < HEADER_SIZE || layoutOffset + layoutLen > payloadLen) {
        throw new Error('DolpReader: layout section out of bounds (0xE00B)');
    }
    if (metaOffset > payloadLen || metaLength > payloadLen - metaOffset) {
        throw new Error('DolpReader: meta section out of bounds (0xE00B)');
    }

    const layoutBytes = buf.slice(layoutOffset, layoutOffset + layoutLen);
    const metaBytes = buf.slice(metaOffset, metaOffset + metaLength);
    const components = [];
    for (let i = 0; i < componentCount; i++) {
        components.push(new Uint8Array(layoutBytes.slice(i * COMPONENT_SIZE, (i + 1) * COMPONENT_SIZE)));
    }

    return {
        magic,
        version,
        protocolVer: version,
        versionString: formatVersionString(version),
        flags,
        componentCount,
        compCount: componentCount,
        layoutOffset,
        metaOffset,
        metaLength,
        layoutBytes,
        metaBytes,
        components,
        checksumValid: true,
        signed: stripped.signed,
        totalSize: toBuffer(input).length,
        unsignedSize: buf.length
    };
}

function tryParseDolp(input) {
    try {
        return parseDolp(input);
    } catch (e) {
        return null;
    }
}

// Decode one 24-byte component header (big-endian, contract section 2).
function decodeHeader24(bytes, offset) {
    const off = offset || 0;
    const buf = toBuffer(bytes);
    if (buf.length - off < COMPONENT_SIZE) {
        throw new Error('DolpReader: component header truncated at offset ' + off);
    }
    const b0 = buf[off];
    const byte12 = buf[off + 12];
    const flags16 = buf.readUInt16BE(off + 14);
    const borderByte = buf[off + 21];
    const borderWidthCode = (borderByte >> 5) & 0x07;
    return {
        flex: (b0 >> 4) & 0x0F,
        gravity: b0 & 0x0F,
        opcode: buf[off + 1],
        bgShade: buf[off + 2],
        bgColorId: buf[off + 3],
        padding: [buf[off + 4], buf[off + 5], buf[off + 6], buf[off + 7]],
        margin: [buf[off + 8], buf[off + 9], buf[off + 10], buf[off + 11]],
        dir: (byte12 >> 7) & 0x01,
        gap: byte12 & 0x7F,
        childCount: buf[off + 13],
        flags: flags16,
        wrap: ((flags16 >> 8) & 0x01) === 1,
        opacityNibble: (flags16 >> 4) & 0x0F,
        elevationNibble: flags16 & 0x0F,
        width: buf.readUInt16BE(off + 16),
        height: buf.readUInt16BE(off + 18),
        radius: buf[off + 20],
        border: borderByte,
        borderWidthCode,
        borderWidth: [0, 1, 2, 4, 8][borderWidthCode] || 0,
        borderColorId: borderByte & 0x1F,
        regAddress: buf.readUInt16BE(off + 22)
    };
}

/**
 * Parse a meta section (the bytes after the container layout section).
 * Records are atomic: truncation throws instead of silently shifting
 * every following record (the classic fixed-tail-size drift bug).
 * @returns {{count, protocolVer, tailSize, records}}
 */
function parseMeta(metaBytes) {
    const buf = toBuffer(metaBytes);
    if (buf.length < META_HEAD_SIZE) {
        throw new Error('DolpReader: meta section too small (' + buf.length + ' bytes)');
    }
    const count = buf.readUInt16BE(0);
    const protocolVer = buf.readUInt16BE(2);
    if (!isSupportedVersion(protocolVer)) {
        throw new Error('DolpReader: unsupported meta protocol version 0x' + protocolVer.toString(16) + ' (0xE009)');
    }
    const tailSize = tailSizeForVersion(protocolVer);
    let cursor = META_HEAD_SIZE;
    const records = [];

    for (let i = 0; i < count; i++) {
        if (buf.length - cursor < 2 + tailSize) {
            throw new Error('DolpReader: meta record ' + i + ' truncated');
        }
        const textLen = buf.readUInt16BE(cursor); cursor += 2;
        if (textLen > buf.length - cursor - tailSize) {
            throw new Error('DolpReader: meta record ' + i + ' text length overruns section');
        }
        const text = textLen > 0 ? buf.slice(cursor, cursor + textLen).toString('utf8') : '';
        cursor += textLen;

        if (buf.length - cursor < 2 + tailSize) {
            throw new Error('DolpReader: meta record ' + i + ' truncated at action');
        }
        const actionLen = buf.readUInt16BE(cursor); cursor += 2;
        if (actionLen > buf.length - cursor - tailSize) {
            throw new Error('DolpReader: meta record ' + i + ' action length overruns section');
        }
        const action = actionLen > 0 ? buf.slice(cursor, cursor + actionLen).toString('utf8') : '';
        cursor += actionLen;

        const t = cursor;
        const rawGradDir = buf[t + 13];
        const rec = {
            text,
            action,
            pageNum: buf.readInt8(t),
            targetReg: buf.readUInt16BE(t + 1),
            targetSlot: buf[t + 3],
            targetVal: buf.readInt32BE(t + 4),
            textColorId: buf[t + 8],
            textShade: buf[t + 9],
            fontSizeSp: buf[t + 10],
            fontWeight: buf[t + 11],
            textAlign: buf[t + 12],
            gradDir: rawGradDir & 0x0F,
            fxMode: (rawGradDir >> 4) & 0x0F,
            gradFromColorId: buf[t + 14],
            gradFromShade: buf[t + 15],
            gradToColorId: buf[t + 16],
            gradToShade: buf[t + 17],
            animType: buf[t + 18],
            mdDir: buf.readInt8(t + 19),
            mdWidth: buf.readUInt16BE(t + 20),
            posCode: buf[t + 22],
            top: buf.readInt16BE(t + 23),
            right: buf.readInt16BE(t + 25),
            bottom: buf.readInt16BE(t + 27),
            left: buf.readInt16BE(t + 29),
            zIndex: buf[t + 31],
            isHidden: buf[t + 32],
            // v0x0301-only fields; contract defaults for legacy 33-byte tails.
            scaleFixed: 1000,
            rotateDeg: 0,
            durationMs: 0,
            fontFamily: 0,
            gridCols: 0,
            borderStyle: 0,
            maxWidthDp: 0,
            letterSpacingFixed: 0,
            lineHeightFixed: 0
        };
        if (tailSize >= TAIL_SIZE_0301) {
            rec.scaleFixed = buf.readUInt16BE(t + 33);
            rec.rotateDeg = buf.readInt16BE(t + 35);
            rec.durationMs = buf.readUInt16BE(t + 37);
            rec.fontFamily = buf[t + 39];
            rec.gridCols = buf[t + 40];
            rec.borderStyle = buf[t + 41];
            rec.maxWidthDp = buf.readUInt16BE(t + 42);
            rec.letterSpacingFixed = buf.readInt16BE(t + 44);
            rec.lineHeightFixed = buf.readUInt16BE(t + 46);
        }
        records.push(rec);
        cursor += tailSize;
    }

    if (cursor !== buf.length) {
        throw new Error('DolpReader: meta section has ' + (buf.length - cursor) + ' trailing byte(s) after ' + count + ' record(s)');
    }
    return { count, protocolVer, tailSize, records };
}

// Convenience: parseDolp + parseMeta in one call.
function parseDolpFull(input) {
    const container = parseDolp(input);
    const meta = parseMeta(container.metaBytes);
    if (meta.count !== container.componentCount) {
        throw new Error('DolpReader: component/meta count mismatch (0xE00B)');
    }
    const decoded = [];
    for (let i = 0; i < container.components.length; i++) {
        decoded.push(decodeHeader24(container.components[i]));
    }
    return Object.assign(container, { meta: meta.records, metaInfo: meta, headers: decoded });
}

module.exports = {
    parseDolp,
    tryParseDolp,
    parseDolpFull,
    parseMeta,
    decodeHeader24,
    stripSignature,
    hasSignatureTrailer,
    PROTOCOL_VER_0301,
    TAIL_SIZE_0300,
    TAIL_SIZE_0301
};
