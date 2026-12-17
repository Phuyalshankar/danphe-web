package org.danphe.nativepro.ui

import android.view.View
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.HttpDriver

/**
 * CapabilityGateHelper.kt
 * Danphe-Native Pro
 *
 * Generic RBAC visibility gate for `can="..."` and `roles="..."` props, matching Web
 * DolphinWebEngine capability modulation. Listens to `user.modules`, `modules`,
 * `permissions`, `caps`, `user.role`, and `role` on TitanBus without JSON or regex.
 */
object CapabilityGateHelper {

    private data class GateRule(
        val view: View,
        val reqCaps: List<String>,
        val reqRoles: List<String>,
        val isRouteManaged: Boolean,
        val baseHidden: Boolean = false
    )

    private val rules = mutableListOf<GateRule>()
    private val allowedMap = mutableMapOf<View, Boolean>()
    private var activeCaps: Set<String> = emptySet()
    private var activeRole: String = ""
    private var hasSession = false
    @Volatile private var capsLoaded = false
    @Volatile private var meRequested = false
    private var wiredBus = false
    private var driverRef: HttpDriver? = null

    fun setHttpDriver(driver: HttpDriver?) {
        driverRef = driver
    }

    fun clear() {
        rules.clear()
        allowedMap.clear()
    }

    fun clearSession() {
        activeCaps = emptySet()
        activeRole = ""
        hasSession = false
        capsLoaded = false
        meRequested = false
        TitanBus.txKey(0, "user.modules", "")
        TitanBus.txKey(0, "user.role", "")
        reapplyAll()
    }

    private fun ensureBusListeners() {
        if (wiredBus) return
        wiredBus = true
        val capKeys = listOf("user.modules", "modules", "permissions", "caps")
        for (ck in capKeys) {
            TitanBus.rxKeySticky(0, ck) { raw ->
                val list = raw.split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
                if (list.isNotEmpty() || raw.isEmpty()) {
                    activeCaps = list
                    capsLoaded = list.isNotEmpty()
                    hasSession = list.isNotEmpty() || activeRole.isNotEmpty()
                    reapplyAll()
                }
            }
        }
        TitanBus.rxKeySticky(0, "user.role") { r ->
            activeRole = r.trim().lowercase()
            hasSession = activeRole.isNotEmpty() || activeCaps.isNotEmpty()
            if (activeRole.isNotEmpty() && !capsLoaded && !meRequested) {
                meRequested = true
                driverRef?.executeAction("fetch:/api/me")
            }
            reapplyAll()
        }
    }

    fun register(view: View, action: String, baseHidden: Boolean = false) {
        ensureBusListeners()
        if (!action.contains("can:") && !action.contains("roles:")) return
        val reqCaps = mutableListOf<String>()
        val reqRoles = mutableListOf<String>()
        for (seg in action.split('|')) {
            when {
                seg.startsWith("can:") -> reqCaps.addAll(seg.substring(4).split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() })
                seg.startsWith("roles:") -> reqRoles.addAll(seg.substring(6).split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() })
            }
        }
        if (reqCaps.isEmpty() && reqRoles.isEmpty()) return
        val isRouteManaged = action.startsWith("page:")
        val rule = GateRule(view, reqCaps, reqRoles, isRouteManaged, baseHidden)
        rules.add(rule)
        val ok = evaluate(rule) && !baseHidden
        allowedMap[view] = ok
        if (!ok) view.visibility = View.GONE
    }

    fun isAllowed(view: View): Boolean = allowedMap[view] ?: true

    private fun evaluate(r: GateRule): Boolean {
        if (!hasSession) return true
        if (r.reqRoles.isNotEmpty() && activeRole !in r.reqRoles) return false
        if (r.reqCaps.isNotEmpty() && capsLoaded && "*" !in activeCaps) {
            if (r.reqCaps.none { it in activeCaps }) return false
        }
        return true
    }

    fun reapplyAll() {
        for (r in rules) {
            val ok = evaluate(r) && !r.baseHidden
            allowedMap[r.view] = ok
            if (!r.isRouteManaged) {
                r.view.post { r.view.visibility = if (ok) View.VISIBLE else View.GONE }
            }
        }
        RouteLifecycleHelper.reapplyCurrent()
    }
}
