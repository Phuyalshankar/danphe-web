package org.danphe.nativepro.ui

import android.graphics.Color
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.widget.EditText
import android.widget.TextView
import org.danphe.nativepro.layout.ComponentMeta
import org.danphe.nativepro.layout.ProViewFactory

/**
 * TypographyBinder.kt
 * Danphe-Native Pro
 *
 * Single source of truth for Tailwind typography on any TextView:
 * font size (SP), palette colour, weight, and text alignment.
 * Extracted from MainActivity.kt so Rule 1 (<= 1000 lines) holds by design,
 * not by luck.
 *
 * 100% REGEX-FREE, 100% ZERO-JSON. STRICTLY <= 1000 LINES.
 */
class TypographyBinder(private val viewFactory: ProViewFactory) {

    fun apply(tv: TextView, m: ComponentMeta?) {
        if (m == null) return
        if (m.fontSizeSp > 0) {
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, m.fontSizeSp.toFloat())
        }
        if (m.textColorId > 0) {
            tv.setTextColor(viewFactory.resolvePaletteColor(m.textColorId, m.textShade))
        } else if (tv !is EditText) {
            tv.setTextColor(Color.WHITE)
        }
        val baseFamily = when (m.fontFamily) {
            1 -> Typeface.SANS_SERIF
            2 -> Typeface.SERIF
            3 -> Typeface.MONOSPACE
            else -> Typeface.DEFAULT
        }
        if (m.fontFamily > 0 || m.fontWeight > 0) {
            val style = if (m.fontWeight > 0) Typeface.BOLD else Typeface.NORMAL
            tv.setTypeface(baseFamily, style)
        }
        if (m.textAlign == 1) {
            tv.gravity = Gravity.CENTER
        } else if (m.textAlign == 2) {
            tv.gravity = Gravity.END
        }
        org.danphe.nativepro.layout.DolphinThemeEngine.registerReadableText(tv)
    }
}
