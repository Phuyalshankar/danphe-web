package org.danphe.nativepro.ui

import android.view.View
import org.danphe.nativepro.app.MainActivity
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanLogicVM
import org.danphe.nativepro.bus.TitanSisoWire
import org.danphe.nativepro.layout.ComponentMeta
import org.danphe.nativepro.layout.TitanMetaLoader

/**
 * ActionHandler.kt
 * Danphe-Native Pro
 *
 * Handles click actions and gestures.
 * Extracted from MainActivity to maintain Rule-1 (<=1000 lines).
 */
class ActionHandler(private val activity: MainActivity) {

    private val toggleStates = mutableMapOf<Long, Int>()

    init {
        RegisterActionBridge.attach(activity)
    }

    fun handleClickAction(
        view: View,
        meta: ComponentMeta,
        httpDriver: org.danphe.nativepro.drivers.HttpDriver?,
        cardViewsByReg: Map<Int, android.view.ViewGroup>,
        formSlotsByReg: MutableMap<Int, MutableSet<Int>>
    ) {
        try {
            view.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY)
        } catch (_: Exception) {}

        // Live DolphinCSS theme switch (`theme::danphe`, `theme::laligurans`, `theme::light`, etc.)
        if (meta.action.startsWith("theme::") || meta.action.startsWith("theme:")) {
            org.danphe.nativepro.layout.DolphinThemeEngine.setTheme(meta.action)
        }

        // Action routing
        when {
            meta.action == "TOGGLE" || meta.action == "FLIP" -> {
                if (meta.targetReg > 0) {
                    val key = (meta.targetReg.toLong() shl 16) or (meta.targetSlot.toLong() and 0xFFFFL)
                    val next = if ((toggleStates[key] ?: 0) == 0) 1 else 0
                    toggleStates[key] = next
                    TitanBus.tx(meta.targetReg, meta.targetSlot, next)
                }
            }
            meta.action.startsWith("card:flip:") -> {
                var p: android.view.ViewParent? = view.parent
                while (p is android.view.ViewGroup) {
                    if (p.childCount == 2) {
                        val c0 = p.getChildAt(0)
                        val c1 = p.getChildAt(1)
                        if (c0 != null && c1 != null && (c0.tag == "danphe_flip_back" || c1.tag == "danphe_flip_back")) {
                            val showBack = c1.visibility != View.VISIBLE
                            c0.visibility = if (showBack) View.GONE else View.VISIBLE
                            c1.visibility = if (showBack) View.VISIBLE else View.GONE
                            return
                        }
                    }
                    p = p.parent
                }
            }
            meta.action.startsWith("fetchlist:") || meta.action.startsWith("fetch:") ||
            meta.action.startsWith("post:") || meta.action.startsWith("stream:") -> {
                val baseAction = meta.action.substringBefore('|')
                val bodySeg = meta.action.split('|').firstOrNull { it.startsWith("body:") }
                if (bodySeg != null) {
                    val payload = TitanSisoWire.kvPairsToSiso(bodySeg.substring(5))
                    httpDriver?.executeAction(baseAction, payload) { code, _ ->
                        if (code in 200..299) {
                            view.post { dispatchWireTargets(meta) }
                        }
                    }
                    return
                } else {
                    httpDriver?.executeAction(baseAction)
                }
            }
            meta.action.startsWith("card:") -> {
                activity.handleCardCrudAction(meta.action)
            }
            meta.action.startsWith("calc:") -> {
                TitanLogicVM.executeCalc(meta.action)
            }
            meta.action.startsWith("vdisk:") -> {
                val parts = meta.action.split(":")
                val verb = parts.getOrNull(1)?.lowercase() ?: ""
                val tail = parts.getOrNull(2)?.ifEmpty { "media" } ?: "media"
                val scope = org.danphe.nativepro.drivers.TitanVdiskManager.parseScope(parts.getOrNull(3))
                val mediaType = parts.getOrNull(4)?.ifEmpty { "image" } ?: "image"
                when (verb) {
                    "pick" -> org.danphe.nativepro.drivers.TitanVdiskManager.openPicker(
                        activity, tail, scope, mediaType, meta.targetReg, meta.targetSlot
                    )
                    "publish" -> org.danphe.nativepro.drivers.TitanVdiskManager.setLatestScope(
                        activity, tail, org.danphe.nativepro.drivers.TitanVdiskManager.VIS_PUBLIC
                    )
                    "unpublish" -> org.danphe.nativepro.drivers.TitanVdiskManager.setLatestScope(
                        activity, tail, org.danphe.nativepro.drivers.TitanVdiskManager.VIS_PRIVATE
                    )
                    "sync", "share" -> org.danphe.nativepro.drivers.TitanVdiskManager.broadcastDeltaBeacon(
                        tail, scope == org.danphe.nativepro.drivers.TitanVdiskManager.VIS_DIRECT
                    )
                }
            }
            meta.action.startsWith("dial:") && meta.targetReg > 0 -> {
                val key = meta.action.substring(5)
                val cur = TitanBus.getLastString(meta.targetReg, meta.targetSlot) ?: ""
                val next = when (key) {
                    "del" -> if (cur.isNotEmpty()) cur.dropLast(1) else ""
                    "clear" -> ""
                    else -> cur + key
                }
                TitanBus.txString(meta.targetReg, meta.targetSlot, next)
            }
            meta.action.startsWith("qr:generate:") -> {
                val ctx = view.context
                val custom = meta.action.substringAfter("qr:generate:", "")
                val payload = custom.ifEmpty {
                    meta.text.ifEmpty { org.danphe.nativepro.drivers.TitanQrEngine.buildDynamicPairPayload(ctx) }
                }
                org.danphe.nativepro.drivers.TitanQrEngine.showQrDialog(ctx, payload, "Danphe QR")
            }
            meta.action == "dolp:paste" -> {
                DolpPasteLoader.showDialog(activity)
            }
            meta.action == "dolp:reset" -> {
                DolpPasteLoader.resetToBuiltIn(activity)
            }
            meta.action.startsWith("db:") -> {
                TitanMetaLoader.handleFormDbAction(activity, meta.action, meta.targetReg, formSlotsByReg)
            }
            meta.targetReg > 0 && !meta.action.startsWith("gesture:") -> {
                // -1 is the bundler's "unset" sentinel; legit negative values
                // (e.g. signed ARGB colors) must pass through untouched.
                val value = if (meta.targetVal != -1) meta.targetVal else 1
                TitanBus.tx(meta.targetReg, meta.targetSlot, value)
                if (meta.targetReg == org.danphe.nativepro.drivers.RegSymbols.REG_PROF_SYNC) {
                    var p: android.view.ViewParent? = view.parent
                    while (p is android.view.ViewGroup) {
                        if (p.childCount == 2) {
                            val c0 = p.getChildAt(0)
                            val c1 = p.getChildAt(1)
                            if (c0 != null && c1 != null && (c0.tag == "danphe_flip_back" || c1.tag == "danphe_flip_back")) {
                                c0.visibility = View.VISIBLE
                                c1.visibility = View.GONE
                                break
                            }
                        }
                        p = p.parent
                    }
                }
                if (meta.targetReg == org.danphe.nativepro.drivers.RegSymbols.REG_TAB_CTRL && meta.targetSlot == 0) {
                    TitanBus.tx(org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE, 0, value)
                } else if (meta.targetReg == org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE && meta.targetSlot != 0) {
                    TitanBus.tx(org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE, 0, value)
                }
            }
            meta.action.isNotEmpty() && !meta.action.startsWith("gesture:") && !meta.action.startsWith("url:http", ignoreCase = true) -> {
                TitanBus.txString(org.danphe.nativepro.drivers.RegSymbols.GATEWAY_CMD, 10, meta.action)
            }
        }
        dispatchSecondaryTx(meta.action)
    }

    private fun dispatchWireTargets(meta: ComponentMeta) {
        if (meta.targetReg > 0 && !meta.action.startsWith("gesture:")) {
            val value = if (meta.targetVal != -1) meta.targetVal else 1
            TitanBus.tx(meta.targetReg, meta.targetSlot, value)
            if (meta.targetReg == org.danphe.nativepro.drivers.RegSymbols.REG_TAB_CTRL && meta.targetSlot == 0) {
                TitanBus.tx(org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE, 0, value)
            } else if (meta.targetReg == org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE && meta.targetSlot != 0) {
                TitanBus.tx(org.danphe.nativepro.drivers.RegSymbols.REG_PRIMARY_ROUTE, 0, value)
            }
        }
        dispatchSecondaryTx(meta.action)
    }

    private fun dispatchSecondaryTx(action: String) {
        if (action.isEmpty()) return
        val hasTx = action.startsWith("tx:") || action.contains("|tx:")
        val hasUrl = action.startsWith("url:http", ignoreCase = true) || action.contains("|url:http", ignoreCase = true)
        if (!hasTx && !hasUrl) return
        for (seg in action.split('|')) {
            if (seg.startsWith("url:http", ignoreCase = true)) {
                val url = seg.substring(4).trim()
                if (url.isNotEmpty()) TitanBus.txString(org.danphe.nativepro.drivers.RegSymbols.REG_WEBVIEW_URL, 0, url)
            } else if (seg.startsWith("tx:")) {
                val tp = seg.split(':')
                val r = tp.getOrNull(1)?.toIntOrNull() ?: 0
                val slot = if (tp.size >= 4) (tp.getOrNull(2)?.toIntOrNull() ?: 0) else 0
                val v = if (tp.size >= 4) (tp.getOrNull(3)?.toIntOrNull() ?: 0) else (tp.getOrNull(2)?.toIntOrNull() ?: 0)
                if (r > 0) TitanBus.tx(r, slot, v)
            }
        }
    }
}
