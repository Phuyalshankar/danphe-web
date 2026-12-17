package org.danphe.nativepro.drivers

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference

/**
 * BiometricDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Biometric Hardware Driver (0x0107).
 * Aligned with register-plan/04_HARDWARE_DEV_REGISTERS.md:
 *   Slot 0 (AVAILABLE): 0=None, 1=Available
 *   Slot 1 (TRIGGER):   1=Launch native BiometricPrompt
 *   Slot 2 (RESULT):    0=Idle, 1=Success, 2=Failed, 3=Canceled/Error
 */
class BiometricDriver(private val context: Context) {

    companion object {
        @Volatile private var bound = false
        @Volatile private var activityRef: WeakReference<Activity>? = null
    }

    fun initialize() {
        if (context is Activity) {
            activityRef = WeakReference(context)
        }
        val appCtx = context.applicationContext ?: context
        TitanBus.tx(RegSymbols.BIOMETRICS, 0, checkAvailable(appCtx))
        TitanBus.tx(RegSymbols.BIOMETRICS, 2, 0)

        if (bound) return
        synchronized(BiometricDriver::class.java) {
            if (bound) return
            bound = true
            TitanBus.rx(RegSymbols.BIOMETRICS, 1) { trigger ->
                if (trigger == 1) {
                    promptUser(appCtx)
                }
            }
        }
    }

    private fun checkAvailable(appCtx: Context): Int {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val bm = appCtx.getSystemService(BiometricManager::class.java) ?: return 0
            val res = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
            } else {
                @Suppress("DEPRECATION")
                bm.canAuthenticate()
            }
            return if (res == BiometricManager.BIOMETRIC_SUCCESS) 1 else 0
        }
        return if (appCtx.packageManager.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)) 1 else 0
    }

    private fun promptUser(appCtx: Context) {
        val act = activityRef?.get()
        if (act == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            TitanBus.tx(RegSymbols.BIOMETRICS, 2, 3)
            return
        }
        act.runOnUiThread {
            try {
                val prompt = BiometricPrompt.Builder(act)
                    .setTitle("Biometric Authentication")
                    .setSubtitle("Verify your identity")
                    .setNegativeButton("Cancel", appCtx.mainExecutor) { _, _ ->
                        TitanBus.tx(RegSymbols.BIOMETRICS, 2, 3)
                    }
                    .build()

                prompt.authenticate(
                    CancellationSignal(),
                    appCtx.mainExecutor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                            TitanBus.tx(RegSymbols.BIOMETRICS, 2, 1)
                        }

                        override fun onAuthenticationFailed() {
                            TitanBus.tx(RegSymbols.BIOMETRICS, 2, 2)
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                            TitanBus.tx(RegSymbols.BIOMETRICS, 2, 3)
                        }
                    }
                )
            } catch (_: Throwable) {
                TitanBus.tx(RegSymbols.BIOMETRICS, 2, 3)
            }
        }
    }
}
