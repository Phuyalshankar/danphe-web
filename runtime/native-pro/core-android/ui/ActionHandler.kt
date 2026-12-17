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
            meta.action.startsWith("bulk:") -> {
                BulkSelectionManager.handleBulkAction(view.context, meta.action)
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
            meta.action.startsWith("device:find") -> {
                val explicitReg = meta.action.substringAfter("device:find:", "").toIntOrNull() ?: 0
                val targetListReg = if (explicitReg > 0) explicitReg else meta.targetReg
                org.danphe.nativepro.drivers.TitanDeviceFinder.getDevice(view.context, targetListReg)
            }
            meta.action.startsWith("device:info") -> {
                val explicitReg = meta.action.substringAfter("device:info:", "").toIntOrNull() ?: 0
                val targetReg = if (explicitReg > 0) explicitReg else meta.targetReg
                org.danphe.nativepro.drivers.TitanDeviceManager.getDeviceInfo(view.context, targetReg)
            }
            meta.action.startsWith("qr:") -> {
                val ctx = view.context
                when {
                    meta.action == "qr:scan" -> org.danphe.nativepro.drivers.TitanQrEngine.launchScanner(ctx)
                    meta.action == "qr:pair" -> {
                        val payload = org.danphe.nativepro.drivers.TitanQrEngine.buildDynamicPairPayload(ctx)
                        org.danphe.nativepro.drivers.TitanQrEngine.showQrDialog(ctx, payload, "Danphe Pair QR")
                    }
                    meta.action.startsWith("qr:generate") -> {
                        val custom = meta.action.substringAfter("qr:generate:", "")
                        val payload = custom.ifEmpty {
                            meta.text.ifEmpty { org.danphe.nativepro.drivers.TitanQrEngine.buildDynamicPairPayload(ctx) }
                        }
                        org.danphe.nativepro.drivers.TitanQrEngine.showQrDialog(ctx, payload, "Danphe QR")
                    }
                }
            }
            meta.action == "dolp:paste" -> {
                DolpPasteLoader.showDialog(activity)
            }
            meta.action == "dolp:reset" -> {
                DolpPasteLoader.resetToBuiltIn(activity)
            }
            meta.action.startsWith("rail:") -> {
                NativeRightRail.handleAction(activity, meta.action)
            }
            meta.action.startsWith("sheet:") -> {
                NativeBottomSheet.handleAction(meta.action)
            }
            meta.action.startsWith("toprail:") -> {
                NativeTopRail.handleAction(meta.action)
            }
            meta.action.startsWith("drawer:") || meta.action.startsWith("aside:") -> {
                NativeLeftDrawer.handleAction(meta.action)
            }
            meta.action.startsWith("modal:") -> {
                ModalManager.handleAction(meta.action)
            }
            meta.action == "nav:back" -> {
                TitanBus.tx(org.danphe.nativepro.drivers.RegSymbols.REG_NAV_CTRL, 0, 2)
            }
            meta.action.startsWith("auth:logout") -> {
                org.danphe.nativepro.drivers.HttpDriver.saveAuthToken("")
                CapabilityGateHelper.clearSession()
                TitanBus.tx(10, 0, 0)
            }
            meta.action.startsWith("db:") -> {
                TitanMetaLoader.handleFormDbAction(activity, meta.action, meta.targetReg, formSlotsByReg)
            }
            meta.targetReg > 0 && !meta.action.startsWith("gesture:") -> {
                // -1 is the bundler's "unset" sentinel; legit negative values
                // (e.g. signed ARGB colors) must pass through untouched.
                val value = if (meta.targetVal != -1) meta.targetVal else 1
                TitanBus.tx(meta.targetReg, meta.targetSlot, value)
                if (meta.targetReg == 0x0540 && meta.targetSlot == 0) {
                    TitanBus.tx(10, 0, value)
                } else if (meta.targetReg == 10 && meta.targetSlot != 0) {
                    TitanBus.tx(10, 0, value)
                }
            }
            meta.action.isNotEmpty() && !meta.action.startsWith("gesture:") -> {
                TitanBus.txString(org.danphe.nativepro.drivers.RegSymbols.GATEWAY_CMD, 10, meta.action)
            }
        }
        dispatchSecondaryTx(meta.action)
    }

    private fun dispatchWireTargets(meta: ComponentMeta) {
        if (meta.targetReg > 0 && !meta.action.startsWith("gesture:")) {
            val value = if (meta.targetVal != -1) meta.targetVal else 1
            TitanBus.tx(meta.targetReg, meta.targetSlot, value)
            if (meta.targetReg == 0x0540 && meta.targetSlot == 0) {
                TitanBus.tx(10, 0, value)
            } else if (meta.targetReg == 10 && meta.targetSlot != 0) {
                TitanBus.tx(10, 0, value)
            }
        }
        dispatchSecondaryTx(meta.action)
    }

    private fun dispatchSecondaryTx(action: String) {
        if (action.startsWith("tx:") || action.contains("|tx:")) {
            for (seg in action.split('|')) {
                if (seg.startsWith("tx:")) {
                    val tp = seg.split(':')
                    val r = tp.getOrNull(1)?.toIntOrNull() ?: 0
                    val v = tp.getOrNull(2)?.toIntOrNull() ?: 0
                    if (r > 0) TitanBus.tx(r, 0, v)
                }
            }
        }
    }
}
