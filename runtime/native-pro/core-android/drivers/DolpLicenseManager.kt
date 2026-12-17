package org.danphe.nativepro.drivers

import android.content.Context
import android.provider.Settings
import org.danphe.nativepro.bus.TitanBus
import java.io.File
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * DolpLicenseManager.kt
 * Verifies signed & hardware-bound 49-byte DSIG trailers on commercial .dolp bundles.
 * Fails closed on tampered signatures or mismatched hardware IDs, falling back to Demo Mode.
 */
object DolpLicenseManager {
    const val TIER_DEMO = 0
    const val TIER_COMMERCIAL = 1
    const val TIER_FLEET = 2
    const val SLOT_ACTIVE_TIER = 5
    private const val TRAILER_LEN = 49

    data class LicenseResult(
        val valid: Boolean,
        val reason: String,
        val tier: Int,
        val expiryEpochSec: Long,
        val hwLocked: Boolean,
        val payloadBytes: ByteArray?
    )

    fun deviceFingerprint(context: Context): String {
        return try {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: "unknown-unit"
        } catch (_: Throwable) {
            "unknown-unit"
        }
    }

    fun hasTrailer(bytes: ByteArray): Boolean {
        if (bytes.size < 24 + TRAILER_LEN) return false
        val off = bytes.size - TRAILER_LEN
        return bytes[off] == 'D'.code.toByte() &&
            bytes[off + 1] == 'S'.code.toByte() &&
            bytes[off + 2] == 'I'.code.toByte() &&
            bytes[off + 3] == 'G'.code.toByte()
    }

    fun verifyAndUnwrap(
        bytes: ByteArray,
        secretKey: ByteArray,
        hardwareId: String,
        nowEpochSec: Long = System.currentTimeMillis() / 1000L,
        requireSigned: Boolean = false
    ): LicenseResult {
        if (!hasTrailer(bytes)) {
            val ok = !requireSigned
            if (ok) TitanBus.tx(KeystoreDriver.REG_SECURE_KEYSTORE, SLOT_ACTIVE_TIER, TIER_DEMO, "License")
            return LicenseResult(ok, if (ok) "DEMO_MODE" else "SIGNATURE_REQUIRED", TIER_DEMO, 0L, false, if (ok) bytes else null)
        }

        val rawLen = bytes.size - TRAILER_LEN
        val raw = bytes.copyOfRange(0, rawLen)
        val metaOff = rawLen
        val sig = bytes.copyOfRange(metaOff + 17, bytes.size)

        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(secretKey, "HmacSHA256"))
            update(raw)
            update(bytes, metaOff, 17)
        }
        val expected = mac.doFinal()
        if (!MessageDigest.isEqual(sig, expected)) {
            return LicenseResult(false, "SIGNATURE_INVALID", TIER_DEMO, 0L, false, null)
        }

        val tier = bytes[metaOff + 4].toInt() and 0xFF
        val expiry = ((bytes[metaOff + 5].toLong() and 0xFFL)) or
            ((bytes[metaOff + 6].toLong() and 0xFFL) shl 8) or
            ((bytes[metaOff + 7].toLong() and 0xFFL) shl 16) or
            ((bytes[metaOff + 8].toLong() and 0xFFL) shl 24)
        val hwHash = bytes.copyOfRange(metaOff + 9, metaOff + 17)
        val hwLocked = hwHash.any { it.toInt() != 0 }

        if (hwLocked) {
            val devHash = MessageDigest.getInstance("SHA-256")
                .digest(hardwareId.toByteArray(Charsets.UTF_8))
                .copyOfRange(0, 8)
            if (!MessageDigest.isEqual(hwHash, devHash)) {
                return LicenseResult(false, "HARDWARE_MISMATCH", tier, expiry, true, null)
            }
        }
        if (expiry > 0L && nowEpochSec > expiry) {
            return LicenseResult(false, "EXPIRED", tier, expiry, hwLocked, null)
        }

        TitanBus.tx(KeystoreDriver.REG_SECURE_KEYSTORE, SLOT_ACTIVE_TIER, tier, "License")
        return LicenseResult(true, "OK", tier, expiry, hwLocked, raw)
    }

    fun loadExternalFile(context: Context, file: File, secretKey: ByteArray): LicenseResult {
        if (!file.exists() || !file.canRead()) {
            return LicenseResult(false, "FILE_UNREADABLE", TIER_DEMO, 0L, false, null)
        }
        val raw = file.readBytes()
        return verifyAndUnwrap(raw, secretKey, deviceFingerprint(context), requireSigned = true)
    }

    fun resolveRuntimeKey(context: Context): ByteArray {
        val prefs = context.getSharedPreferences("danphe_lic_cfg", Context.MODE_PRIVATE)
        val stored = prefs.getString("lic_hmac_secret", null)
        if (!stored.isNullOrEmpty()) return stored.toByteArray(Charsets.UTF_8)
        return ByteArray(32)
    }
}
