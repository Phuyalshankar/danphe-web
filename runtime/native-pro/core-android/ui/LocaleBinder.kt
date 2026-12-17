package org.danphe.nativepro.ui

import android.view.View
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference
import java.util.Locale

/**
 * LocaleBinder.kt
 * Danphe-Native Pro
 *
 * Implements 0x00B0 (REG_SYS_LOCALE):
 *   Slot 0 (LOCALE_CODE): Active locale tag ("ne", "en", "ar", etc.)
 *   Slot 1 (RTL_DIR):     0=LTR, 1=RTL -> updates root view layoutDirection
 */
object LocaleBinder {

    const val REG_SYS_LOCALE = 0x00B0

    @Volatile private var bound = false
    @Volatile private var rootRef: WeakReference<View>? = null
    @Volatile var activeLocale: String = Locale.getDefault().language

    fun bind(rootView: View) {
        rootRef = WeakReference(rootView)
        if (bound) return
        synchronized(this) {
            if (bound) return
            bound = true
            TitanBus.rxString(REG_SYS_LOCALE, 0) { tag ->
                if (tag.isNotEmpty()) {
                    activeLocale = tag
                    val rtl = tag.startsWith("ar") || tag.startsWith("fa") || tag.startsWith("ur") || tag.startsWith("he")
                    applyDirection(if (rtl) 1 else 0)
                }
            }
            TitanBus.rx(REG_SYS_LOCALE, 1) { rtlFlag ->
                applyDirection(rtlFlag)
            }
        }
    }

    private fun applyDirection(rtlFlag: Int) {
        val view = rootRef?.get() ?: return
        view.post {
            view.layoutDirection = if (rtlFlag == 1) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        }
    }
}
