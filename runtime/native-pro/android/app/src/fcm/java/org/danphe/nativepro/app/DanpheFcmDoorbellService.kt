package org.danphe.nativepro.app

import android.content.Context
import android.content.Intent
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.services.TitanWakeService
import java.util.concurrent.atomic.AtomicBoolean

/**
 * DanpheFcmDoorbellService.kt
 * Zero-JSON, Zero-Regex Firebase Messaging Doorbell & 0x0650 Push Transport Driver.
 *
 * Single-line JSX binding:
 *   const push = reg('push { token, provider, topic, cmd, wire }');
 *
 * Slots on 0x0650 (NOTIF_FCM_TOKEN):
 *   0 = PUSH_TOKEN (String RX/TX)
 *   1 = PROVIDER   (Int RX: 1 = Google FCM)
 *   2 = TOPIC      (String TX: "alerts" to subscribe, "-alerts" to unsubscribe)
 *   3 = CMD        (Int TX: 1 = refresh token, 2 = delete token)
 *   4 = WIRE       (String RX: last FCM data["wire"] SISO frame)
 */
class DanpheFcmDoorbellService : FirebaseMessagingService() {

    companion object {
        private val bootstrapped = AtomicBoolean(false)

        @JvmStatic
        fun bootstrap(context: Context) {
            if (!bootstrapped.compareAndSet(false, true)) return
            val appCtx = context.applicationContext
            TitanBus.tx(RegSymbols.NOTIF_FCM_TOKEN, 1, 1)
            fetchToken(appCtx)

            TitanBus.rxString(RegSymbols.NOTIF_FCM_TOKEN, 2) { raw ->
                val topic = raw.trim()
                if (topic.isEmpty()) return@rxString
                try {
                    val fm = FirebaseMessaging.getInstance()
                    if (topic.startsWith("-") && topic.length > 1) {
                        fm.unsubscribeFromTopic(topic.substring(1))
                    } else {
                        fm.subscribeToTopic(topic)
                    }
                } catch (_: Throwable) {}
            }

            TitanBus.rx(RegSymbols.NOTIF_FCM_TOKEN, 3) { cmd ->
                when (cmd) {
                    1 -> fetchToken(appCtx)
                    2 -> {
                        try {
                            FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener {
                                TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, "")
                            }
                        } catch (_: Throwable) {}
                    }
                }
            }
        }

        private fun fetchToken(context: Context) {
            try {
                FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                    if (!token.isNullOrBlank()) {
                        publishToken(context, token)
                    }
                }
            } catch (_: Throwable) {}
        }

        private fun publishToken(context: Context, token: String) {
            val clean = token.trim()
            if (clean.isEmpty()) return
            TitanBus.tx(RegSymbols.NOTIF_FCM_TOKEN, 1, 1)
            TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, clean)
            org.danphe.nativepro.drivers.PushNotificationBridge.onNewPushToken(context, clean)
            TitanWakeService.dispatchFcmToken(context, clean)
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        publishToken(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val wire = data["wire"].orEmpty()
        val title = data["title"] ?: message.notification?.title.orEmpty()
        val body = data["body"] ?: message.notification?.body.orEmpty()
        if (wire.isEmpty() && title.isEmpty() && body.isEmpty()) return

        if (wire.isNotEmpty()) {
            TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 4, wire)
        }

        try {
            TitanWakeService.dispatchSisoWire(applicationContext, wire, title, body, unlock = true)
        } catch (_: Throwable) {
            val i = Intent(applicationContext, TitanWakeService::class.java).apply {
                action = TitanWakeService.ACTION_FCM_WAKE
                putExtra(TitanWakeService.EXTRA_WIRE, wire)
                putExtra(TitanWakeService.EXTRA_TITLE, title)
                putExtra(TitanWakeService.EXTRA_BODY, body)
            }
            try { applicationContext.startForegroundService(i) } catch (_: Throwable) {}
        }
    }
}
