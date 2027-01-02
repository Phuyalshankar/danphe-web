package org.danphe.nativepro.services

import android.app.Notification
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols

/**
 * NotificationForwarder.kt
 * Danphe-Native Pro
 *
 * Forwards the status-bar notifications of this device into registers
 * 0x0645 (app / title / text) and asks TitanWakeService to wake the screen.
 *
 * The user must grant notification access in system settings; without it this
 * service is simply never connected. Its own notifications are ignored so a
 * wake alert can never trigger another wake alert.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 150 lines.
 */
class NotificationForwarder : NotificationListenerService() {

    private var lastAt = 0L
    private var lastSignature = ""

    override fun onListenerConnected() {
        super.onListenerConnected()
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 5, 1, "NotifFwd")
        try { SisoRingTracer.record("NOTIF", 0, 0, "listener_on", "NotifFwd") } catch (_: Exception) {}
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 5, 0, "NotifFwd")
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val sbnValue = sbn ?: return
        val n = sbnValue.notification ?: return

        if (sbnValue.packageName == packageName) return
        if (sbnValue.isOngoing) return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (n.category == Notification.CATEGORY_TRANSPORT) return
        if (n.category == Notification.CATEGORY_PROGRESS) return

        val title = text(n, Notification.EXTRA_TITLE)
        val body = text(n, Notification.EXTRA_TEXT)
        if (title.isEmpty() && body.isEmpty()) return

        val signature = sbnValue.packageName + "|" + title + "|" + body
        val now = SystemClock.elapsedRealtime()
        if (signature == lastSignature && now - lastAt < 4000L) return
        lastSignature = signature
        lastAt = now

        TitanBus.txString(RegSymbols.REG_FORWARD_NOTIF, 0, sbnValue.packageName, "NotifFwd")
        TitanBus.txString(RegSymbols.REG_FORWARD_NOTIF, 1, title, "NotifFwd")
        TitanBus.txString(RegSymbols.REG_FORWARD_NOTIF, 2, body, "NotifFwd")

        val heading = if (title.isNotEmpty()) title else sbnValue.packageName
        TitanWakeService.wake(this, WakePolicy.SOURCE_NOTIF, heading, body, false)
        try { SisoRingTracer.record("NOTIF", 0, 0, "forward", "NotifFwd") } catch (_: Exception) {}
    }

    private fun text(n: Notification, key: String): String {
        val raw = n.extras.getCharSequence(key) ?: return ""
        val s = raw.toString().trim()
        return if (s.length > 300) s.substring(0, 300) else s
    }
}
