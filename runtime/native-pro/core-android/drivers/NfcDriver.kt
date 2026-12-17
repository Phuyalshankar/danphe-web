package org.danphe.nativepro.drivers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.nfc.NfcAdapter
import android.os.Build
import org.danphe.nativepro.bus.TitanBus

/**
 * NfcDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven NFC Hardware Driver (0x0164).
 * Aligned with register-plan/04_HARDWARE_DEV_REGISTERS.md:
 *   Slot 0 (STATE):        0=Disabled/Unavailable, 1=Enabled
 *   Slot 1 (TAG_DETECTED): 1=Tag tapped
 *   Slot 2 (TAG_ID_HEX):   Hex UID string of tapped NFC tag
 */
class NfcDriver(private val context: Context) {

    companion object {
        @Volatile private var bound = false
        private var receiver: BroadcastReceiver? = null

        fun onTagIntent(intent: Intent?) {
            if (intent == null) return
            val action = intent.action ?: return
            if (action == NfcAdapter.ACTION_TAG_DISCOVERED ||
                action == NfcAdapter.ACTION_TECH_DISCOVERED ||
                action == NfcAdapter.ACTION_NDEF_DISCOVERED
            ) {
                val idBytes = intent.getByteArrayExtra(NfcAdapter.EXTRA_ID)
                val hex = idBytes?.joinToString("") { "%02X".format(it) } ?: ""
                TitanBus.tx(RegSymbols.NFC, 1, 1)
                if (hex.isNotEmpty()) TitanBus.txString(RegSymbols.NFC, 2, hex)
            }
        }
    }

    fun initialize() {
        val appCtx = context.applicationContext ?: context
        val adapter = try { NfcAdapter.getDefaultAdapter(appCtx) } catch (_: Throwable) { null }
        TitanBus.tx(RegSymbols.NFC, 0, if (adapter != null && adapter.isEnabled) 1 else 0)

        if (bound) return
        synchronized(NfcDriver::class.java) {
            if (bound) return
            bound = true
            val filter = IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED)
            val br = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    val state = intent?.getIntExtra(NfcAdapter.EXTRA_ADAPTER_STATE, NfcAdapter.STATE_OFF)
                    TitanBus.tx(RegSymbols.NFC, 0, if (state == NfcAdapter.STATE_ON) 1 else 0)
                }
            }
            receiver = br
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    appCtx.registerReceiver(br, filter, Context.RECEIVER_NOT_EXPORTED)
                } else {
                    @Suppress("UnspecifiedRegisterReceiverFlag")
                    appCtx.registerReceiver(br, filter)
                }
            } catch (_: Throwable) {}
        }
    }
}
