/**
 * DolpConstants.js
 * Danphe shared .dolp wire constants.
 *
 * Single authority for the container layout in
 * register-plan/23_DOLP_WIRE_CONTRACT.md. This file is BYTE-IDENTICAL in
 * danphe-native-pro, danphe-telecom, danphe-lvgl (core-js/dolp/) and
 * danphe-web (src/dolp/). Change the contract first, then this file, then
 * copy it to every pack in the same change set.
 *
 * ZERO REGEX. ZERO JSON.
 */

'use strict';

const MAGIC_STR = 'DOLP';
const MAGIC = Buffer.from(MAGIC_STR, 'ascii');

// Container versions. The version is the ONLY authority for the meta tail
// size: 0x0300 -> 33-byte tail, 0x0301 -> 48-byte tail.
const PROTOCOL_VER_0300 = 0x0300;
const PROTOCOL_VER_0301 = 0x0301;
const DEFAULT_PROTOCOL_VER = PROTOCOL_VER_0301;

const HEADER_SIZE = 24;        // container header, little-endian
const COMPONENT_SIZE = 24;     // one component header record, big-endian
const META_HEAD_SIZE = 4;      // metaCount u16BE + protocolVer u16BE
const TAIL_SIZE_0300 = 33;
const TAIL_SIZE_0301 = 48;
const CHECKSUM_SIZE = 4;       // trailing XOR32 little-endian word
const CONTAINER_MIN_SIZE = HEADER_SIZE + CHECKSUM_SIZE;

// Container flags (header offset 6, u16LE). Bit 0 disables the right rail
// (trunk semantic; other packs simply record 0x0000).
const FLAG_RIGHT_RAIL_DISABLED = 0x0001;

// Optional DSIG signature trailer appended AFTER the checksum footer:
//   'DSIG' (4) + tier (1) + expiryEpochSec u32LE (4) + hwHash (8) + mac (32)
const DSIG_MAGIC_STR = 'DSIG';
const DSIG_MAGIC = Buffer.from(DSIG_MAGIC_STR, 'ascii');
const DSIG_META_SIZE = 17;
const DSIG_MAC_SIZE = 32;
const DSIG_TRAILER_LEN = DSIG_META_SIZE + DSIG_MAC_SIZE; // 49

const LICENSE_TIER = Object.freeze({ DEMO: 0, COMMERCIAL: 1, FLEET: 2 });

function isSupportedVersion(ver) {
    return ver === PROTOCOL_VER_0300 || ver === PROTOCOL_VER_0301;
}

// Reader rule from the contract: >= 0x0301 -> 48-byte tail, otherwise 33.
function tailSizeForVersion(ver) {
    return ver >= PROTOCOL_VER_0301 ? TAIL_SIZE_0301 : TAIL_SIZE_0300;
}

function formatVersionString(ver) {
    return ((ver >> 8) & 0xFF) + '.' + (ver & 0xFF);
}

module.exports = {
    MAGIC_STR,
    MAGIC,
    PROTOCOL_VER_0300,
    PROTOCOL_VER_0301,
    DEFAULT_PROTOCOL_VER,
    HEADER_SIZE,
    COMPONENT_SIZE,
    META_HEAD_SIZE,
    TAIL_SIZE_0300,
    TAIL_SIZE_0301,
    CHECKSUM_SIZE,
    CONTAINER_MIN_SIZE,
    FLAG_RIGHT_RAIL_DISABLED,
    DSIG_MAGIC_STR,
    DSIG_MAGIC,
    DSIG_META_SIZE,
    DSIG_MAC_SIZE,
    DSIG_TRAILER_LEN,
    LICENSE_TIER,
    isSupportedVersion,
    tailSizeForVersion,
    formatVersionString
};
