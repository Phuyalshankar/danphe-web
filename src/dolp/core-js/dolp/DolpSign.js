/**
 * DolpSign.js
 * Danphe shared .dolp signature trailer (DSIG).
 *
 * Promoted from danphe-web's DolphinBinaryProtocol signing so every pack
 * signs and verifies the exact same byte layout:
 *   raw .dolp (incl. XOR32 footer) + meta (17B) + HMAC-SHA256 (32B)
 *   meta = 'DSIG' + tier u8 + expiryEpochSec u32LE + sha256(hardwareId)[0..8)
 *
 * This file is BYTE-IDENTICAL in danphe-native-pro, danphe-telecom,
 * danphe-lvgl (core-js/dolp/) and danphe-web (src/dolp/).
 * ZERO REGEX. ZERO JSON.
 */

'use strict';

const crypto = require('crypto');
const {
    DSIG_MAGIC,
    DSIG_META_SIZE,
    DSIG_TRAILER_LEN,
    CONTAINER_MIN_SIZE,
    LICENSE_TIER
} = require('./DolpConstants');

function signBundle(bundle, secretKey, options) {
    const opts = options || {};
    const raw = Buffer.isBuffer(bundle) ? bundle : Buffer.from(bundle);
    const tier = (opts.tier !== undefined ? opts.tier : LICENSE_TIER.COMMERCIAL) & 0xFF;
    const expiry = (opts.expiryEpochSec || 0) >>> 0;
    const hwId = opts.hardwareId ? String(opts.hardwareId) : '';
    const hwHash = hwId
        ? crypto.createHash('sha256').update(hwId, 'utf8').digest().slice(0, 8)
        : Buffer.alloc(8);
    const meta = Buffer.alloc(DSIG_META_SIZE);
    DSIG_MAGIC.copy(meta, 0);
    meta.writeUInt8(tier, 4);
    meta.writeUInt32LE(expiry, 5);
    hwHash.copy(meta, 9, 0, 8);
    const mac = crypto.createHmac('sha256', secretKey).update(raw).update(meta).digest();
    return Buffer.concat([raw, meta, mac]);
}

function verifySignedBundle(signedBuf, secretKey, options) {
    const opts = options || {};
    const buf = Buffer.isBuffer(signedBuf) ? signedBuf : Buffer.from(signedBuf);
    if (buf.length < CONTAINER_MIN_SIZE + DSIG_TRAILER_LEN ||
        !buf.slice(buf.length - DSIG_TRAILER_LEN, buf.length - DSIG_TRAILER_LEN + 4).equals(DSIG_MAGIC)) {
        return { valid: false, reason: 'UNSIGNED_OR_NO_TRAILER', tier: LICENSE_TIER.DEMO, bundle: buf };
    }
    const rawLen = buf.length - DSIG_TRAILER_LEN;
    const raw = buf.slice(0, rawLen);
    const meta = buf.slice(rawLen, rawLen + DSIG_META_SIZE);
    const sig = buf.slice(rawLen + DSIG_META_SIZE);
    const expected = crypto.createHmac('sha256', secretKey).update(raw).update(meta).digest();
    if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) {
        return { valid: false, reason: 'SIGNATURE_INVALID', tier: LICENSE_TIER.DEMO, bundle: null };
    }
    const tier = meta.readUInt8(4);
    const expiryEpochSec = meta.readUInt32LE(5);
    const hwHash = meta.slice(9, 17);
    const hwLocked = !hwHash.equals(Buffer.alloc(8));
    if (hwLocked) {
        const devId = opts.deviceId ? String(opts.deviceId) : '';
        const devHash = devId
            ? crypto.createHash('sha256').update(devId, 'utf8').digest().slice(0, 8)
            : Buffer.alloc(8);
        if (!devId || !crypto.timingSafeEqual(hwHash, devHash)) {
            return { valid: false, reason: 'HARDWARE_MISMATCH', tier, expiryEpochSec, hwLocked: true, bundle: null };
        }
    }
    const nowSec = opts.nowEpochSec !== undefined ? opts.nowEpochSec : Math.floor(Date.now() / 1000);
    if (expiryEpochSec > 0 && nowSec > expiryEpochSec) {
        return { valid: false, reason: 'EXPIRED', tier, expiryEpochSec, hwLocked, bundle: null };
    }
    return { valid: true, reason: 'OK', tier, expiryEpochSec, hwLocked, bundle: raw };
}

module.exports = {
    signBundle,
    verifySignedBundle,
    LICENSE_TIER,
    DSIG_TRAILER_LEN
};
