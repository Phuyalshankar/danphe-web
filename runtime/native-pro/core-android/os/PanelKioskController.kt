package org.danphe.nativepro.os

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.WindowManager
import java.security.MessageDigest

/**
 * PanelKioskController.kt
 * Generic Stereo HMI Kiosk, PIN-lock & Idle Screen Dim Controller.
 */
object PanelKioskController {
    private const val PREF_NAME = "danphe_panel_kiosk"
    private const val KEY_BOOT = "kiosk_boot_enabled"
    private const val KEY_PIN_HASH = "kiosk_pin_sha256"
    private const val KEY_IDLE_DIM_SEC = "kiosk_idle_dim_sec"

    private val handler = Handler(Looper.getMainLooper())
    private var dimRunnable: Runnable? = null

    fun isBootEnabled(ctx: Context): Boolean =
        ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).getBoolean(KEY_BOOT, false)

    fun setBootEnabled(ctx: Context, enabled: Boolean) {
        ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().putBoolean(KEY_BOOT, enabled).apply()
    }

    fun setExitPin(ctx: Context, pin: String) {
        val hash = sha256(pin)
        ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().putString(KEY_PIN_HASH, hash).apply()
    }

    fun verifyExitPin(ctx: Context, candidate: String): Boolean {
        val saved = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).getString(KEY_PIN_HASH, null) ?: return true
        return saved == sha256(candidate)
    }

    fun configureIdleDim(activity: Activity, timeoutSec: Int, dimBrightness: Float = 0.08f) {
        activity.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().putInt(KEY_IDLE_DIM_SEC, timeoutSec).apply()
        resetIdleTimer(activity, timeoutSec, dimBrightness)
    }

    fun resetIdleTimer(activity: Activity, overrideSec: Int? = null, dimBrightness: Float = 0.08f) {
        val sec = overrideSec ?: activity.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).getInt(KEY_IDLE_DIM_SEC, 0)
        dimRunnable?.let { handler.removeCallbacks(it) }
        setScreenBrightness(activity, WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
        if (sec > 0) {
            val r = Runnable { setScreenBrightness(activity, dimBrightness) }
            dimRunnable = r
            handler.postDelayed(r, sec * 1000L)
        }
    }

    @Suppress("DEPRECATION")
    fun applyImmersiveKiosk(activity: Activity) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        activity.window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        )
    }

    private fun setScreenBrightness(activity: Activity, valF: Float) {
        val lp = activity.window.attributes
        lp.screenBrightness = valF
        activity.window.attributes = lp
    }

    private fun sha256(raw: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) sb.append(String.format("%02x", b.toInt() and 0xFF))
        return sb.toString()
    }
}
