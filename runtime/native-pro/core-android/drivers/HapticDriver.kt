package org.danphe.nativepro.drivers

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import org.danphe.nativepro.bus.TitanBus

/**
 * HapticDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Haptic & Vibration Actuator Driver.
 * Listens directly to register 0x0104 Slot 0 for vibration milliseconds.
 * Kept strictly under 60 lines.
 */
class HapticDriver(private val context: Context) {
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        manager?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

    fun initialize() {
        // Listen to 0x0104 Slot 0 for vibration duration
        TitanBus.rx(RegSymbols.HAPTIC, RegSymbols.SLOT_STATE) { durationMs ->
            vibrate(durationMs.toLong())
        }
    }

    private fun vibrate(durationMs: Long) {
        val vib = vibrator ?: return
        if (durationMs <= 0) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vib.vibrate(VibrationEffect.createOneShot(durationMs, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
            @Suppress("DEPRECATION")
            vib.vibrate(durationMs)
        }
    }
}
