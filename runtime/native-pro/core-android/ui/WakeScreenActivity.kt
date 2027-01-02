package org.danphe.nativepro.ui

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.services.WakePolicy
import org.danphe.nativepro.services.TitanWakeService

/**
 * WakeScreenActivity.kt
 * Danphe-Native Pro
 *
 * The smallest possible screen-on surface: it is started by
 * TitanWakeService through a full-screen intent, turns the screen on, shows the
 * forwarded title/body for a few seconds and finishes. It never starts
 * MainActivity, so the real application UI stays untouched.
 *
 * A secure lock screen is NOT bypassed; `requestDismissKeyguard()` is only a
 * request and the system may refuse it.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 200 lines.
 */
class WakeScreenActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private val close = Runnable { finish() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val unlock = intent.getBooleanExtra(TitanWakeService.EXTRA_UNLOCK, false)
        if (unlock) {
            try {
                val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
                km?.requestDismissKeyguard(this, null)
            } catch (_: Exception) {
                try { SisoRingTracer.record("WAKE", 0, 0, "keyguard_fail", "WakeScreen") } catch (_: Exception) {}
            }
        }

        val source = intent.getIntExtra(TitanWakeService.EXTRA_SOURCE, WakePolicy.SOURCE_SISO)
        val title = intent.getStringExtra(TitanWakeService.EXTRA_TITLE)
            ?: WakePolicy.defaultTitle(source)
        val body = intent.getStringExtra(TitanWakeService.EXTRA_BODY) ?: ""

        setContentView(buildView(source, title, body))

        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, 1, "WakeScreen")
        try { SisoRingTracer.record("WAKE", 0, 0, "screen_on", "WakeScreen") } catch (_: Exception) {}
        main.postDelayed(close, 8000L)
    }

    private fun buildView(source: Int, title: String, body: String): LinearLayout {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 64, 48, 64)
            setBackgroundColor(0xF0101418.toInt())
        }

        val label = TextView(this).apply {
            text = WakePolicy.sourceName(source)
            textSize = 13f
            setTextColor(0xFF64D2FF.toInt())
            letterSpacing = 0.18f
            gravity = Gravity.CENTER
        }
        val heading = TextView(this).apply {
            this.text = title
            textSize = 26f
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 20, 0, 12)
        }
        val detail = TextView(this).apply {
            this.text = body
            textSize = 17f
            setTextColor(0xFFD0D8E0.toInt())
            gravity = Gravity.CENTER
        }

        root.addView(label)
        root.addView(heading)
        if (body.isNotEmpty()) root.addView(detail)
        return root
    }

    override fun onNewIntent(intent: android.content.Intent?) {
        super.onNewIntent(intent)
        if (intent != null) {
            setIntent(intent)
            if (intent.getBooleanExtra(TitanWakeService.EXTRA_UNLOCK, false)) {
                try {
                    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
                    km?.requestDismissKeyguard(this, null)
                } catch (_: Exception) {
                    try { SisoRingTracer.record("WAKE", 0, 0, "keyguard_fail", "WakeScreen") } catch (_: Exception) {}
                }
            }
            val source = intent.getIntExtra(TitanWakeService.EXTRA_SOURCE, WakePolicy.SOURCE_SISO)
            val title = intent.getStringExtra(TitanWakeService.EXTRA_TITLE)
                ?: WakePolicy.defaultTitle(source)
            val body = intent.getStringExtra(TitanWakeService.EXTRA_BODY) ?: ""
            setContentView(buildView(source, title, body))
            main.removeCallbacks(close)
            main.postDelayed(close, 8000L)
        }
    }

    override fun onDestroy() {
        main.removeCallbacks(close)
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, 0, "WakeScreen")
        super.onDestroy()
    }
}
