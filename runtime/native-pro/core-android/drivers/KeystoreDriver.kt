package org.danphe.nativepro.drivers

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.danphe.nativepro.bus.TitanBus
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * KeystoreDriver.kt
 * Danphe-Native Pro
 *
 * Implements 0x0340 (REG_SECURE_KEYSTORE) aligned with register-plan/07_LOCAL_STORAGE_AND_WAL.md:
 *   Slot 0 (OP_CODE):       1=EncryptStore, 2=DecryptLoad, 3=DeleteSecret
 *   Slot 1 (KEY_ALIAS_ID):  16-bit key alias ID
 *   Slot 2 (AUTH_REQUIRED): 0=always unlocked, 1=biometric/user auth required
 *   Slot 3 (RESULT_STATUS): 0=Idle, 1=Success, 2=AuthFailed, 3=CryptoError
 *   Slot 4 (STRING):        Plaintext input (on Store) / decrypted output (on Load)
 */
class KeystoreDriver(private val context: Context) {

    companion object {
        const val REG_SECURE_KEYSTORE = 0x0340
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"

        @Volatile private var bound = false
        @Volatile private var keyAliasId = 1
        @Volatile private var authRequired = 0
        @Volatile private var pendingSecret = ""
    }

    fun initialize() {
        val appCtx = context.applicationContext ?: context
        if (bound) return
        synchronized(KeystoreDriver::class.java) {
            if (bound) return
            bound = true
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 0)

            TitanBus.rx(REG_SECURE_KEYSTORE, 1) { id -> if (id > 0) keyAliasId = id }
            TitanBus.rx(REG_SECURE_KEYSTORE, 2) { req -> authRequired = req }
            TitanBus.rxString(REG_SECURE_KEYSTORE, 4) { text -> pendingSecret = text }

            TitanBus.rx(REG_SECURE_KEYSTORE, 0) { op ->
                when (op) {
                    1 -> encryptStore(appCtx, keyAliasId, authRequired == 1, pendingSecret)
                    2 -> decryptLoad(appCtx, keyAliasId)
                    3 -> deleteSecret(appCtx, keyAliasId)
                }
            }
        }
    }

    private fun vaultFile(appCtx: Context, aliasId: Int): File {
        val dir = File(appCtx.filesDir, "keystore_vault").apply { if (!exists()) mkdirs() }
        return File(dir, "secret_$aliasId.bin")
    }

    private fun getOrCreateKey(alias: String, requireAuth: Boolean): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(alias, null) as? SecretKey
        if (existing != null) return existing

        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val builder = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(requireAuth)
        kg.init(builder.build())
        return kg.generateKey()
    }

    private fun encryptStore(appCtx: Context, aliasId: Int, requireAuth: Boolean, plaintext: String) {
        try {
            val key = getOrCreateKey("danphe_key_$aliasId", requireAuth)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = cipher.iv
            val enc = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
            val out = ByteArray(1 + iv.size + enc.size)
            out[0] = iv.size.toByte()
            System.arraycopy(iv, 0, out, 1, iv.size)
            System.arraycopy(enc, 0, out, 1 + iv.size, enc.size)
            vaultFile(appCtx, aliasId).writeBytes(out)
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 1)
        } catch (_: android.security.keystore.UserNotAuthenticatedException) {
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 2)
        } catch (_: Throwable) {
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
        }
    }

    private fun decryptLoad(appCtx: Context, aliasId: Int) {
        try {
            val file = vaultFile(appCtx, aliasId)
            if (!file.exists()) {
                TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
                return
            }
            val data = file.readBytes()
            val ivLen = data[0].toInt() and 0xFF
            if (data.size <= 1 + ivLen) {
                TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
                return
            }
            val iv = data.copyOfRange(1, 1 + ivLen)
            val enc = data.copyOfRange(1 + ivLen, data.size)
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            val key = ks.getKey("danphe_key_$aliasId", null) as? SecretKey
            if (key == null) {
                TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
                return
            }
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            val plain = String(cipher.doFinal(enc), Charsets.UTF_8)
            TitanBus.txString(REG_SECURE_KEYSTORE, 4, plain)
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 1)
        } catch (_: android.security.keystore.UserNotAuthenticatedException) {
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 2)
        } catch (_: Throwable) {
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
        }
    }

    private fun deleteSecret(appCtx: Context, aliasId: Int) {
        try {
            vaultFile(appCtx, aliasId).delete()
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (ks.containsAlias("danphe_key_$aliasId")) ks.deleteEntry("danphe_key_$aliasId")
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 1)
        } catch (_: Throwable) {
            TitanBus.tx(REG_SECURE_KEYSTORE, 3, 3)
        }
    }
}
