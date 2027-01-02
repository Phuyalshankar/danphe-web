package org.danphe.nativepro.ui

import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.EditText
import android.widget.TextView
import org.danphe.nativepro.layout.ComponentMeta
import org.danphe.nativepro.layout.DolphinThemeEngine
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

    fun apply(tv: TextView, m: ComponentMeta?, parentView: View? = null) {
        if (m == null) return
        if (m.fontSizeSp > 0) {
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, m.fontSizeSp.toFloat())
        }
        if (m.textColorId > 0) {
            tv.setTextColor(viewFactory.resolvePaletteColor(m.textColorId, m.textShade))
        } else if (tv !is EditText) {
            // Default text: dark slate on explicit light surfaces (e.g. card bg-white),
            // white on dark surfaces / dark theme. Prevents invisible white-on-white headings.
            tv.setTextColor(if (isLightSurfaceBehind(tv, parentView)) Color.rgb(15, 23, 42) else Color.WHITE)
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
        if (m.maxLines > 0 && tv !is EditText) {
            tv.maxLines = m.maxLines
            tv.ellipsize = android.text.TextUtils.TruncateAt.END
            if (m.maxLines == 1) tv.isSingleLine = true
        }
        DolphinThemeEngine.registerReadableText(tv)
    }

    private fun isLightSurfaceBehind(tv: TextView, parentView: View?): Boolean {
        // Check the view itself first, then walk the parent chain for an explicit surface.
        var cur: View? = tv
        var usedParentHint = false
        for (step in 0 until 16) {
            val bg = cur?.background
            if (bg is GradientDrawable && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                val col = bg.color?.defaultColor ?: Color.TRANSPARENT
                if (Color.alpha(col) >= 180) {
                    val lum = (0.299 * Color.red(col) + 0.587 * Color.green(col) + 0.114 * Color.blue(col)) / 255.0
                    if (lum >= 0.68) return true
                    if (lum < 0.55) return false
                }
            }
            val next = cur?.parent as? View
            cur = next ?: if (!usedParentHint) {
                usedParentHint = true
                parentView
            } else null
            if (cur == null) break
        }
        return DolphinThemeEngine.isLight()
    }
}
