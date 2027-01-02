package org.danphe.nativepro.os

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols

/**
 * Modular Android OS & Universal Register Bridge (0x0190 - 0x0195, 0x1100 - 0x1120).
 * Keeps Android 100% symmetric with Desktop TitanWinOsBridge / TitanInputManager.
 */
object TitanUniversalBridge {
    private var wired = false
    private var lastClipText = ""

    fun init(context: Context) {
        if (wired) return
        wired = true
        val appCtx = context.applicationContext

        TitanBus.rxStringSticky(RegSymbols.REG_CLIPBOARD, 1) { txt ->
            lastClipText = txt
        }

        TitanBus.rx(RegSymbols.REG_CLIPBOARD, 0) { cmd ->
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                val cm = appCtx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return@post
                if (cmd == 1) {
                    cm.setPrimaryClip(ClipData.newPlainText("Danphe", lastClipText))
                    android.widget.Toast.makeText(appCtx, "📋 Copied!", android.widget.Toast.LENGTH_SHORT).show()
                } else if (cmd == 2) {
                    val clip = cm.primaryClip?.getItemAt(0)?.coerceToText(appCtx)?.toString() ?: ""
                    TitanBus.txString(RegSymbols.REG_CLIPBOARD, 1, clip)
                }
            }
        }
    }
}
