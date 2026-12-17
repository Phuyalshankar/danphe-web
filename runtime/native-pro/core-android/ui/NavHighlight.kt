package org.danphe.nativepro.ui

import android.graphics.drawable.GradientDrawable
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import java.util.IdentityHashMap

/**
 * NavHighlight.kt — Danphe-Native Pro
 *
 * Tab-strip active highlight parity with the web runtime: web toggles an
 * `.active` class on the button targeting the current route page. Native has
 * no CSS cascade, so apps bake the active appearance onto one button of a
 * sibling group (distinct bg/text color). This helper moves that baked
 * active appearance to whichever captured button targets the current page
 * and restores the group's majority appearance on the rest. Groups without
 * exactly one distinct button are left untouched (fully generic, no
 * app-specific colors or class names).
 */
object NavHighlight {

    private class Btn(
        val view: View,
        val page: Int,
        val origFill: Int,
        val texts: List<TextView>,
        val origText: Int?
    )

    private class Group(val reg: Int) {
        val buttons = mutableListOf<Btn>()
        var activeFill: Int? = null
        var inactiveFill: Int? = null
        var activeText: Int? = null
        var inactiveText: Int? = null
        var derived = false
    }

    private val groups = IdentityHashMap<View, Group>()
    private val currentPages = mutableMapOf<Int, Int>()

    /** Capture a route-driving button (reg 10 or any nested route reg). */
    fun capture(view: View, pageValue: Int, reg: Int = 10) {
        val canonicalReg = if (reg <= 0) 10 else reg
        view.post {
            val parent = view.parent as? View ?: return@post
            val gd = view.background as? GradientDrawable ?: return@post
            val fill = gd.color?.defaultColor ?: return@post
            val texts = mutableListOf<TextView>()
            collectTexts(view, texts)
            val group = groups.getOrPut(parent) { Group(canonicalReg) }
            if (group.buttons.any { it.view === view }) return@post
            group.buttons.add(Btn(view, pageValue, fill, texts, texts.firstOrNull()?.currentTextColor))
            group.derived = false
            Log.d("DanphePro", "NAVHL capture reg=$canonicalReg page=$pageValue sibs=${group.buttons.size} fill=${Integer.toHexString(fill)}")
            derive(group)
            val cur = currentPages[canonicalReg] ?: 0
            applyGroup(group, cur)
            org.danphe.nativepro.layout.DolphinThemeEngine.registerThemeListener(parent) {
                applyGroup(group, currentPages[canonicalReg] ?: 0)
            }
        }
    }

    /** Move the active appearance to the button targeting [page] on route register [reg]. */
    fun apply(page: Int, reg: Int = 10) {
        val canonicalReg = if (reg <= 0) 10 else reg
        currentPages[canonicalReg] = page
        for (g in groups.values) {
            if (g.reg == canonicalReg) applyGroup(g, page)
        }
    }

    fun clear() {
        groups.clear()
        currentPages.clear()
    }

    private fun derive(g: Group) {
        g.activeFill = null; g.inactiveFill = null
        g.activeText = null; g.inactiveText = null
        if (g.buttons.size >= 2) {
            val fillCounts = g.buttons.groupingBy { it.origFill }.eachCount()
            if (fillCounts.size == 2) {
                val ones = fillCounts.filterValues { it == 1 }
                if (ones.size == 1) {
                    g.activeFill = ones.keys.first()
                    g.inactiveFill = fillCounts.keys.first { it != g.activeFill }
                }
            }
            val textCounts = g.buttons.mapNotNull { it.origText }.groupingBy { it }.eachCount()
            if (textCounts.size == 2) {
                val ones = textCounts.filterValues { it == 1 }
                if (ones.size == 1) {
                    g.activeText = ones.keys.first()
                    g.inactiveText = textCounts.keys.first { it != g.activeText }
                }
            }
        }
        g.derived = true
    }

    private fun applyGroup(g: Group, page: Int) {
        if (!g.derived) derive(g)
        val accent = org.danphe.nativepro.layout.DolphinThemeEngine.current().accent
        val useSyntheticSubTab = (g.activeFill == null || g.inactiveFill == null) && g.reg != 10 && g.buttons.size >= 2
        val activeFill = g.activeFill ?: if (useSyntheticSubTab) accent else return
        val inactiveFill = g.inactiveFill ?: if (useSyntheticSubTab) g.buttons.first().origFill else return
        val light = org.danphe.nativepro.layout.DolphinThemeEngine.isLight()
        val resolvedInactive = if (light) org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor() else inactiveFill
        val resolvedInactiveText = if (light) org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor() else (g.inactiveText ?: g.buttons.first().origText)
        val activeLum = (0.299 * android.graphics.Color.red(activeFill) + 0.587 * android.graphics.Color.green(activeFill) + 0.114 * android.graphics.Color.blue(activeFill)) / 255.0
        val defaultActiveText = if (activeLum > 0.62) android.graphics.Color.rgb(15, 23, 42) else android.graphics.Color.WHITE
        for (b in g.buttons) {
            val isActive = b.page == page
            setFill(b.view, if (isActive) activeFill else resolvedInactive, !isActive, if (isActive && useSyntheticSubTab) accent else null)
            val tc = if (isActive) (g.activeText ?: defaultActiveText) else resolvedInactiveText
            if (tc != null) b.texts.forEach { it.setTextColor(tc) }
        }
    }

    private fun setFill(view: View, color: Int, isInactiveTab: Boolean = false, activeBorderColor: Int? = null) {
        val gd = view.background as? GradientDrawable ?: return
        val clone = (gd.constantState?.newDrawable()?.mutate() as? GradientDrawable) ?: gd
        clone.setColor(color)
        val dp1 = view.resources.displayMetrics.density.toInt().coerceAtLeast(1)
        if (isInactiveTab) {
            clone.setStroke(dp1, org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor())
        } else if (activeBorderColor != null) {
            clone.setStroke(dp1, activeBorderColor)
        }
        view.background = clone
    }

    private fun collectTexts(v: View, out: MutableList<TextView>) {
        if (v is TextView) out.add(v)
        if (v is ViewGroup) for (i in 0 until v.childCount) collectTexts(v.getChildAt(i), out)
    }
}
