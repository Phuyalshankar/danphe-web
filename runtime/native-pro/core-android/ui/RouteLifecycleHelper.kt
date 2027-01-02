package org.danphe.nativepro.ui

import android.view.View
import org.danphe.nativepro.drivers.HttpDriver

/**
 * RouteLifecycleHelper.kt
 * Danphe-Native Pro
 *
 * Generic multi-page visibility evaluator (single page, comma-separated pages,
 * or negated `!login` exclusion) plus declarative route-enter HTTP fetch dispatch.
 * Zero hardcoding, zero regex, zero JSON. Kept strictly under 160 lines.
 */
object RouteLifecycleHelper {

    data class RouteEntry(
        val view: View,
        val includePages: Set<Int>?,
        val excludePages: Set<Int>?,
        val fetchUrl: String?
    ) {
        fun matches(page: Int): Boolean {
            if (includePages != null) return page in includePages
            if (excludePages != null) return page !in excludePages
            return page == 0
        }
    }

    private val entriesByKey = mutableMapOf<Int, MutableList<RouteEntry>>()
    private val lastPageByKey = mutableMapOf<Int, Int>()

    fun clear() {
        entriesByKey.clear()
        lastPageByKey.clear()
    }

    fun register(routeKey: Int, view: View, action: String, fallbackPageNum: Int, activePage: Int) {
        val entry = parse(view, action, fallbackPageNum)
        entriesByKey.getOrPut(routeKey) { mutableListOf() }.add(entry)
        lastPageByKey[routeKey] = activePage
        if (view.tag == "danphe_flip_back") {
            view.visibility = View.GONE
            return
        }
        val vis = entry.matches(activePage) && CapabilityGateHelper.isAllowed(view)
        view.visibility = if (vis) View.VISIBLE else View.GONE
        android.util.Log.i("DanpheRoute", "REG key=$routeKey action=$action active=$activePage vis=$vis parent=${view.parent?.javaClass?.simpleName}")
    }

    fun parse(view: View, action: String, fallbackPageNum: Int): RouteEntry {
        var fetchUrl: String? = null
        var head = action
        val pipeIdx = action.indexOf('|')
        if (pipeIdx >= 0) {
            head = action.substring(0, pipeIdx)
            val rest = action.substring(pipeIdx + 1)
            val segments = rest.split('|')
            for (seg in segments) {
                if (seg.startsWith("fetch:")) {
                    val u = seg.substring(6).trim()
                    if (u.isNotEmpty()) fetchUrl = u
                }
            }
        }

        val parts = head.split(':')
        val spec = parts.getOrNull(2)?.trim() ?: ""
        if (spec.startsWith("!")) {
            val excluded = spec.substring(1)
                .split(',')
                .mapNotNull { it.trim().toIntOrNull() }
                .toSet()
            return RouteEntry(view, null, excluded.ifEmpty { setOf(fallbackPageNum) }, fetchUrl)
        }
        val included = if (spec.contains(',')) {
            spec.split(',').mapNotNull { it.trim().toIntOrNull() }.toSet()
        } else {
            val single = spec.toIntOrNull() ?: fallbackPageNum
            setOf(single)
        }
        return RouteEntry(view, included.ifEmpty { setOf(fallbackPageNum) }, null, fetchUrl)
    }

    fun applySwitch(routeKey: Int, targetPage: Int, httpDriver: HttpDriver?) {
        lastPageByKey[routeKey] = targetPage
        val entries = entriesByKey[routeKey] ?: return
        android.util.Log.i("DanpheRoute", "SWITCH key=$routeKey to=$targetPage entries=${entries.size}")
        for (entry in entries) {
            val nowVisible = entry.matches(targetPage) && CapabilityGateHelper.isAllowed(entry.view)
            val wasVisible = entry.view.visibility == View.VISIBLE
            entry.view.visibility = if (nowVisible) View.VISIBLE else View.GONE
            if (nowVisible && !wasVisible) {
                AnimationBinder.replay(entry.view)
            }
            android.util.Log.i("DanpheRoute", "  -> include=${entry.includePages} excl=${entry.excludePages} nowVis=$nowVisible fetch=${entry.fetchUrl}")
            if (nowVisible && !wasVisible) {
                entry.view.post {
                    var p = entry.view.parent
                    while (p != null && p !is android.widget.ScrollView) p = p.parent
                    val sv = p as? android.widget.ScrollView ?: return@post
                    if (entry.view.height > 0 && sv.height > 0) {
                        val rect = android.graphics.Rect()
                        entry.view.getDrawingRect(rect)
                        sv.offsetDescendantRectToMyCoords(entry.view, rect)
                        if (rect.bottom > sv.scrollY + sv.height) {
                            sv.smoothScrollTo(0, (rect.bottom - sv.height).coerceAtLeast(0))
                        }
                    }
                }
            }
            if (nowVisible && !wasVisible && !entry.fetchUrl.isNullOrEmpty()) {
                httpDriver?.executeAction("fetch:${entry.fetchUrl}")
            }
        }
        NativeLeftDrawer.syncVisibility()
    }

    fun reapplyCurrent() {
        val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
        mainHandler.post {
            for ((k, entries) in entriesByKey) {
                val cur = lastPageByKey[k] ?: 0
                for (entry in entries) {
                    val vis = entry.matches(cur) && CapabilityGateHelper.isAllowed(entry.view)
                    entry.view.visibility = if (vis) View.VISIBLE else View.GONE
                }
            }
            NativeLeftDrawer.syncVisibility()
        }
    }

    fun triggerInitialFetches(activePages: Map<Int, Int>, httpDriver: HttpDriver?) {
        for ((routeKey, entries) in entriesByKey) {
            val cur = activePages[routeKey] ?: 0
            for (entry in entries) {
                if (entry.matches(cur) && !entry.fetchUrl.isNullOrEmpty()) {
                    httpDriver?.executeAction("fetch:${entry.fetchUrl}")
                }
            }
        }
    }

    fun hasVisibleInParent(routeKey: Int, page: Int, parent: android.view.ViewGroup): Boolean {
        val entries = entriesByKey[routeKey] ?: return false
        return entries.any { it.view.parent == parent && it.matches(page) }
    }
}
