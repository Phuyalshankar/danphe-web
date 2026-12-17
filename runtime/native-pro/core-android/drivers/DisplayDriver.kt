package org.danphe.nativepro.drivers

import android.app.Activity
import android.provider.Settings
import org.danphe.nativepro.bus.TitanBus

/**
 * DisplayDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Display & Brightness Driver (0x0105).
 * Reads real system screen brightness on boot and adjusts live window brightness
 * immediately without requiring special WRITE_SETTINGS permissions.
 * ZERO JSON, ZERO METHOD CHANNELS. Strictly <= 80 lines.
 */
class DisplayDriver(private val activity: Activity) {

    fun initialize() {
        // 1. Read real system screen brightness (0..255 -> 0..100%)
        val currentRaw = try {
            Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
        } catch (_: Throwable) {
            128
        }
        val initialPct = ((currentRaw / 255f) * 100f).toInt().coerceIn(1, 100)
        TitanBus.tx(RegSymbols.DISPLAY, 0, initialPct)
        TitanBus.tx(RegSymbols.DISPLAY, 1, initialPct)

        // 2. Listen to brightness commands on 0x0105 Slot 0 & Slot 1 (0..100%)
        val applyBrightness = { pct: Int ->
            val clamped = pct.coerceIn(5, 100)
            activity.runOnUiThread {
                try {
                    val lp = activity.window.attributes
                    lp.screenBrightness = clamped / 100f
                    activity.window.attributes = lp
                } catch (_: Throwable) {}
            }
        }

        TitanBus.rx(RegSymbols.DISPLAY, RegSymbols.SLOT_STATE, applyBrightness)
        TitanBus.rx(RegSymbols.DISPLAY, RegSymbols.SLOT_PRIMARY, applyBrightness)
    }
}
