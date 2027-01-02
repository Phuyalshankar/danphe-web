package org.danphe.nativepro.services

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.telephony.TelephonyManager
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols

/**
 * WakeTelephony.kt
 * Danphe-Native Pro
 *
 * Two tiny manifest receivers for the wake agent:
 *   - SmsForwardReceiver: incoming SMS -> 0x0643 (sender, body) + screen wake
 *   - CallStateReceiver:  ringing call -> 0x0644 (state, number) + screen wake
 *
 * Both need runtime permissions (RECEIVE_SMS / READ_PHONE_STATE) granted by the
 * user. On Android 10+ answering or rejecting a call still requires the default
 * dialer role; this file only observes and forwards.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 200 lines.
 */
class SmsForwardReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val parts = try {
            Telephony.Sms.Intents.getMessagesFromIntent(intent)
        } catch (_: Exception) {
            try { SisoRingTracer.record("SMS", 0, 0, "parse_fail", "SmsFwd") } catch (_: Exception) {}
            null
        } ?: return
        if (parts.isEmpty()) return

        val sender = parts[0].originatingAddress ?: ""
        val body = buildString {
            for (p in parts) append(p.messageBody ?: "")
        }
        if (body.isEmpty()) return

        TitanBus.txString(RegSymbols.REG_FORWARD_SMS, 0, sender, "SmsFwd")
        TitanBus.txString(RegSymbols.REG_FORWARD_SMS, 1, body, "SmsFwd")
        TitanWakeService.wake(context, WakePolicy.SOURCE_SMS, sender, body, false)
        try { SisoRingTracer.record("SMS", 0, 0, "forward", "SmsFwd") } catch (_: Exception) {}
    }
}

class CallStateReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        val code = when (state) {
            TelephonyManager.EXTRA_STATE_RINGING -> 1
            TelephonyManager.EXTRA_STATE_OFFHOOK -> 2
            TelephonyManager.EXTRA_STATE_IDLE -> 0
            else -> 0
        }
        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) ?: ""

        TitanBus.tx(RegSymbols.REG_FORWARD_CALL, 0, code, "CallFwd")
        if (number.isNotEmpty()) {
            TitanBus.txString(RegSymbols.REG_FORWARD_CALL, 1, number, "CallFwd")
        }
        if (code == 1) {
            val title = if (number.isNotEmpty()) number else WakePolicy.defaultTitle(WakePolicy.SOURCE_CALL)
            TitanWakeService.wake(context, WakePolicy.SOURCE_CALL, title, "Incoming call", false)
            try { SisoRingTracer.record("CALL", 0, 0, "ringing", "CallFwd") } catch (_: Exception) {}
        }
    }
}
