package org.danphe.nativepro.app

import android.content.Intent
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.danphe.nativepro.services.TitanWakeService

/**
 * DanpheFcmDoorbellService.kt
 * Zero-JSON Firebase Messaging Doorbell:
 * Delivers `RemoteMessage.data["wire"]` (SISO1 / W| wire frame) straight to
 * TitanWakeService / TitanBus without touching JSON or waking MainActivity prematurely.
 */
class DanpheFcmDoorbellService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        TitanWakeService.dispatchFcmToken(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val wire = data["wire"].orEmpty()
        val title = data["title"] ?: message.notification?.title.orEmpty()
        val body = data["body"] ?: message.notification?.body.orEmpty()
        if (wire.isEmpty() && title.isEmpty() && body.isEmpty()) return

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
