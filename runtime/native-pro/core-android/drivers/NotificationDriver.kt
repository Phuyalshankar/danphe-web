package org.danphe.nativepro.drivers

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus

/**
 * NotificationDriver.kt
 * Danphe-Native Pro — Product-Neutral Register-Driven Notification Driver (0x0600 - 0x0621)
 *
 * Upgraded from danphe-telecom tuned pipeline (zero pack symbols):
 *  - Zero Firebase: C++ Server / ESP32 / JS triggers native Android alerts via SISO registers
 *  - Multi-channel presets (1=Alerts, 2=Calls, 3=Priority/Alarm) + dynamic channels via 0x0600
 *  - Category support (message/call/alarm/progress) + BigTextStyle for rich bodies
 *  - Generic registerAlertTrigger() hook so product packs wire Call / Emergency / IoT alerts
 *    without leaking pack registers into core
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class NotificationDriver(private val context: Context) {

    companion object {
        private const val BANK = "NotificationDriver"
        const val CHANNEL_ALERTS = 1
        const val CHANNEL_CALLS = 2
        const val CHANNEL_ALARM = 3
    }

    private val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    private var pendingTitle = "Danphe Telemetry Alert"
    private var pendingBody = "Hardware event received"
    private var pendingCategory = NotificationCompat.CATEGORY_MESSAGE
    private var activeChannelId = CHANNEL_ALERTS

    fun initialize() {
        ensureChannel(CHANNEL_ALERTS, "Danphe Alerts", NotificationManager.IMPORTANCE_HIGH, true)
        ensureChannel(CHANNEL_CALLS, "Incoming Calls", NotificationManager.IMPORTANCE_HIGH, true)
        ensureChannel(CHANNEL_ALARM, "Priority & Emergency Alerts", NotificationManager.IMPORTANCE_HIGH, true)

        TitanBus.rxStringTagged(RegSymbols.NOTIF_CONTENT, 0, BANK) { title ->
            if (title.isNotEmpty()) pendingTitle = title
        }
        TitanBus.rxStringTagged(RegSymbols.NOTIF_CONTENT, 1, BANK) { body ->
            if (body.isNotEmpty()) pendingBody = body
        }
        TitanBus.rxStringTagged(RegSymbols.NOTIF_CONTENT, 2, BANK) { cat ->
            pendingCategory = when (cat.trim().lowercase()) {
                "call" -> NotificationCompat.CATEGORY_CALL
                "alarm" -> NotificationCompat.CATEGORY_ALARM
                "progress" -> NotificationCompat.CATEGORY_PROGRESS
                "status" -> NotificationCompat.CATEGORY_STATUS
                else -> NotificationCompat.CATEGORY_MESSAGE
            }
        }

        // 0x0600: Channel Control
        TitanBus.rxTagged(RegSymbols.NOTIF_CHANNEL_CTRL, 0, BANK) { cmd ->
            if (cmd == 1) {
                ensureChannel(activeChannelId, "Danphe Channel $activeChannelId", NotificationManager.IMPORTANCE_HIGH, true)
            }
        }
        TitanBus.rxTagged(RegSymbols.NOTIF_CHANNEL_CTRL, 1, BANK) { chId ->
            if (chId > 0) activeChannelId = chId
        }

        // 0x0620: Post / Cancel Notification
        TitanBus.rxTagged(RegSymbols.NOTIF_POST, 0, BANK) { cmd ->
            when (cmd) {
                1 -> postNotification(1001, activeChannelId, pendingTitle, pendingBody, pendingCategory)
                2 -> cancel(1001)
                3 -> cancelAll()
            }
        }
    }

    /**
     * Product-neutral hook allowing packs (e.g. Telecom calls, Hospital alarms, IoT alerts)
     * to bind any register trigger to a native notification without leaking pack addresses into core.
     */
    fun registerAlertTrigger(
        reg: Int,
        slot: Int = 0,
        notifId: Int,
        channelId: Int = CHANNEL_ALERTS,
        category: String = NotificationCompat.CATEGORY_MESSAGE,
        titleProvider: () -> String,
        bodyProvider: () -> String
    ): TitanBus.Subscription {
        return TitanBus.rxTagged(reg, slot, BANK) { state ->
            if (state == 1) {
                postNotification(notifId, channelId, titleProvider(), bodyProvider(), category)
            } else {
                cancel(notifId)
            }
        }
    }

    fun ensureChannel(chId: Int, name: String, importance: Int, vibrate: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel("danphe_ch_$chId", name, importance).apply {
                enableVibration(vibrate)
            }
            nm?.createNotificationChannel(ch)
        }
    }

    fun postNotification(
        notifId: Int,
        chId: Int,
        title: String,
        body: String,
        category: String = NotificationCompat.CATEGORY_MESSAGE
    ) {
        try {
            val builder = NotificationCompat.Builder(context, "danphe_ch_$chId")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setCategory(category)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
            nm?.notify(notifId, builder.build())
            SisoRingTracer.record("NOTIF", RegSymbols.NOTIF_POST, chId, title.take(24), BANK)
        } catch (t: Throwable) {
            SisoRingTracer.logBankError(BANK, RegSymbols.NOTIF_POST, chId, t)
        }
    }

    fun cancel(notifId: Int) {
        try { nm?.cancel(notifId) } catch (_: Throwable) {}
    }

    fun cancelAll() {
        try { nm?.cancelAll() } catch (_: Throwable) {}
    }
}
