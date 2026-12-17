package org.danphe.nativepro.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoWire
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.TitanRelayDriver
import org.danphe.nativepro.ui.WakeScreenActivity
import java.util.concurrent.atomic.AtomicBoolean

/**
 * TitanWakeService.kt
 * Danphe-Native Pro
 *
 * Small always-on wake agent: it keeps NO user interface alive, listens on the
 * SISO/register highway (0x0641) and wakes the screen with a tiny
 * WakeScreenActivity when a message, call, notification or raw SISO frame asks
 * for it. SMS / call / notification forwarders write 0x0643-0x0645 and ask the
 * same service to wake the device.
 *
 * Honest platform limits:
 *  - Android needs an Activity to switch the screen on; a Service alone cannot.
 *  - Full-screen intents on Android 14+ need the user to allow them.
 *  - A secure lock screen (PIN/biometric) is never bypassed; the activity is
 *    only shown over the keyguard and `requestDismissKeyguard()` may fail.
 *  - A foreground service is alive by definition: the process is not "asleep",
 *    only its UI is. That is the price of reliable wake-ups.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class TitanWakeService : Service() {

    companion object {
        private const val TAG = "TitanWake"
        private const val BANK = "TitanWake"
        private const val CHANNEL_ONGOING = "danphe_wake_agent"
        private const val CHANNEL_WAKE = "danphe_wake_alert"
        private const val ONGOING_ID = 0x0640
        private const val WAKE_ID = 0x0641

        const val ACTION_START = "org.danphe.nativepro.WAKE_START"
        const val ACTION_WAKE = "org.danphe.nativepro.WAKE_NOW"
        const val ACTION_STOP = "org.danphe.nativepro.WAKE_STOP"
        const val ACTION_FCM_WAKE = "org.danphe.nativepro.FCM_SISO_WAKE"
        const val ACTION_FCM_TOKEN = "org.danphe.nativepro.FCM_SISO_TOKEN"
        const val EXTRA_SOURCE = "source"
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_UNLOCK = "unlock"
        const val EXTRA_WIRE = "wire"
        const val EXTRA_TOKEN = "token"

        private val bound = AtomicBoolean(false)

        fun dispatchFcmToken(context: Context, token: String) {
            val clean = token.trim()
            if (clean.isEmpty()) return
            try {
                java.io.File(context.filesDir, "fcm_token.txt").writeText(clean)
            } catch (_: Throwable) {}
            TitanBus.txKey(0, "fcm.token", clean)
            TitanBus.txString(RegSymbols.REG_WAKE_STATUS, 5, clean)
        }

        fun dispatchSisoWire(
            context: Context,
            wireStr: String,
            fallbackTitle: String = "",
            fallbackBody: String = "",
            unlock: Boolean = true
        ) {
            if (wireStr.isNotEmpty()) {
                val resp = TitanSisoWire.decodeResponse(wireStr)
                TitanSisoWire.dispatchToBus(resp, RegSymbols.NOTIF_CONTENT)
                val title = resp.kv["title"] ?: fallbackTitle
                val body = resp.kv["body"] ?: fallbackBody
                if (title.isNotEmpty()) TitanBus.txString(RegSymbols.NOTIF_CONTENT, 0, title)
                if (body.isNotEmpty()) TitanBus.txString(RegSymbols.NOTIF_CONTENT, 1, body)
                if (title.isNotEmpty() || body.isNotEmpty()) {
                    TitanBus.tx(RegSymbols.NOTIF_POST, 0, 1)
                }
                if (unlock) {
                    wake(context, WakePolicy.SOURCE_FCM, title.ifEmpty { "Danphe Alert" }, body, true)
                }
            } else if (fallbackTitle.isNotEmpty() || fallbackBody.isNotEmpty()) {
                TitanBus.txString(RegSymbols.NOTIF_CONTENT, 0, fallbackTitle.ifEmpty { "Danphe Alert" })
                TitanBus.txString(RegSymbols.NOTIF_CONTENT, 1, fallbackBody)
                TitanBus.tx(RegSymbols.NOTIF_POST, 0, 1)
                if (unlock) wake(context, WakePolicy.SOURCE_FCM, fallbackTitle.ifEmpty { "Danphe Alert" }, fallbackBody, true)
            }
        }

        fun start(context: Context) {
            val i = Intent(context, TitanWakeService::class.java).setAction(ACTION_START)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(i)
                } else {
                    context.startService(i)
                }
            } catch (t: Throwable) {
                SisoRingTracer.record("WAKE", 0, 0, "start_fail", BANK)
                Log.e(TAG, "start failed: ${t.message}")
            }
        }

        fun wake(context: Context, source: Int, title: String, body: String, unlock: Boolean) {
            val i = Intent(context, TitanWakeService::class.java)
                .setAction(ACTION_WAKE)
                .putExtra(EXTRA_SOURCE, source)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_BODY, body)
                .putExtra(EXTRA_UNLOCK, unlock)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(i)
                } else {
                    context.startService(i)
                }
            } catch (t: Throwable) {
                SisoRingTracer.record("WAKE", 0, 0, "wake_fail", BANK)
                Log.e(TAG, "wake failed: ${t.message}")
            }
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private var screenLock: PowerManager.WakeLock? = null
    private var cpuLock: PowerManager.WakeLock? = null

    @Volatile private var lastSource = WakePolicy.SOURCE_SISO
    @Volatile private var lastTitle = ""
    @Volatile private var lastBody = ""
    @Volatile private var running = false
    private var wakeCount = 0

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (nm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                nm.createNotificationChannel(
                    NotificationChannel(CHANNEL_ONGOING, "Danphe wake agent", NotificationManager.IMPORTANCE_LOW)
                )
                nm.createNotificationChannel(
                    NotificationChannel(CHANNEL_WAKE, "Danphe wake alerts", NotificationManager.IMPORTANCE_HIGH)
                )
            }
        }
        try {
            val ongoing = buildOngoing()
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(ONGOING_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(ONGOING_ID, ongoing)
            }
        } catch (t: Throwable) {
            SisoRingTracer.record("WAKE", 0, 0, "fg_fail", BANK)
            Log.e(TAG, "startForeground failed: ${t.message}")
        }

        running = true
        bindRegisters()
        acquireCpu()
        TitanRelayDriver.obtain(this).start()
        publishStatus()
        SisoRingTracer.record("WAKE", 0, 0, "service_on", BANK)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_WAKE -> {
                val source = intent.getIntExtra(EXTRA_SOURCE, WakePolicy.SOURCE_SISO)
                val title = intent.getStringExtra(EXTRA_TITLE) ?: WakePolicy.defaultTitle(source)
                val body = intent.getStringExtra(EXTRA_BODY) ?: ""
                val unlock = intent.getBooleanExtra(EXTRA_UNLOCK, false)
                main.post { showWake(source, title, body, unlock) }
            }
            ACTION_FCM_WAKE -> {
                val wire = intent.getStringExtra(EXTRA_WIRE) ?: ""
                val title = intent.getStringExtra(EXTRA_TITLE) ?: ""
                val body = intent.getStringExtra(EXTRA_BODY) ?: ""
                dispatchSisoWire(this, wire, title, body, unlock = true)
            }
            ACTION_FCM_TOKEN -> {
                val tok = intent.getStringExtra(EXTRA_TOKEN) ?: ""
                if (tok.isNotEmpty()) dispatchFcmToken(this, tok)
            }
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        running = false
        try {
            screenLock?.let { if (it.isHeld) it.release() }
        } catch (_: Throwable) {}
        try {
            cpuLock?.let { if (it.isHeld) it.release() }
        } catch (_: Throwable) {}
        screenLock = null
        cpuLock = null
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 2, 0, BANK)
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, 0, BANK)
        SisoRingTracer.record("WAKE", 0, 0, "service_off", BANK)
        super.onDestroy()
    }

    private fun bindRegisters() {
        if (!bound.compareAndSet(false, true)) return
        TitanBus.rxTagged(RegSymbols.REG_WAKE_CTRL, 0, BANK) { ctrl ->
            if (WakePolicy.isValidCommand(ctrl)) {
                val title = lastTitle.ifEmpty { WakePolicy.defaultTitle(lastSource) }
                main.post { showWake(lastSource, title, lastBody, WakePolicy.wantsKeyguardDismiss(ctrl)) }
            } else {
                main.post { releaseScreen() }
            }
        }
        TitanBus.rxStringTagged(RegSymbols.REG_WAKE_CTRL, 2, BANK) { title -> lastTitle = title }
        TitanBus.rxStringTagged(RegSymbols.REG_WAKE_CTRL, 3, BANK) { body -> lastBody = body }
    }

    private fun showWake(source: Int, title: String, body: String, unlock: Boolean) {
        if (!running) return
        lastSource = source
        if (title.isNotEmpty()) lastTitle = title
        if (body.isNotEmpty()) lastBody = body
        wakeCount++

        acquireScreen()

        val i = Intent(this, WakeScreenActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_SOURCE, source)
            .putExtra(EXTRA_TITLE, lastTitle.ifEmpty { WakePolicy.defaultTitle(source) })
            .putExtra(EXTRA_BODY, lastBody)
            .putExtra(EXTRA_UNLOCK, unlock)
        val pi = PendingIntent.getActivity(
            this, WAKE_ID, i,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val n = Notification.Builder(this, CHANNEL_WAKE)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(lastTitle.ifEmpty { WakePolicy.defaultTitle(source) })
            .setContentText(lastBody)
            .setStyle(Notification.BigTextStyle().bigText(lastBody))
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setPriority(Notification.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .setTimeoutAfter(15000L)
            .build()

        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.notify(WAKE_ID, n)
        } catch (t: Throwable) {
            SisoRingTracer.record("WAKE", 0, 0, "notify_fail", BANK)
            Log.e(TAG, "notify failed: ${t.message}")
        }

        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 3, source, BANK)
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 4, wakeCount, BANK)
        publishStatus()
        SisoRingTracer.record("WAKE", 0, 0, "wake_" + WakePolicy.sourceName(source), BANK)
    }

    private fun releaseScreen() {
        try {
            if (screenLock?.isHeld == true) screenLock?.release()
        } catch (_: Throwable) {}
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        try {
            nm?.cancel(WAKE_ID)
        } catch (_: Throwable) {}
    }

    private fun acquireCpu() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            cpuLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Danphe::WakeCpu").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (t: Throwable) {
            SisoRingTracer.record("WAKE", 0, 0, "cpu_lock_fail", BANK)
        }
    }

    @Suppress("DEPRECATION")
    private fun acquireScreen() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            val lock = screenLock ?: pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                    PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    PowerManager.ON_AFTER_RELEASE,
                "Danphe::WakeScreen"
            ).apply { setReferenceCounted(false) }
            screenLock = lock
            if (lock.isHeld) lock.release()
            lock.acquire(10000L)
        } catch (t: Throwable) {
            SisoRingTracer.record("WAKE", 0, 0, "screen_lock_fail", BANK)
        }
    }

    private fun publishStatus() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val km = getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, if (pm?.isInteractive == true) 1 else 0, BANK)
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 1, if (km?.isKeyguardLocked == true) 1 else 0, BANK)
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 2, if (running) 1 else 0, BANK)
        } catch (t: Throwable) {
            SisoRingTracer.record("WAKE", 0, 0, "status_fail", BANK)
        }
    }

    private fun buildOngoing(): Notification {
        val pi = PendingIntent.getActivity(
            this, ONGOING_ID,
            Intent(this, WakeScreenActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(EXTRA_TITLE, "Wake agent ready")
                .putExtra(EXTRA_BODY, "Listening for SISO wake signals"),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("Wake agent ready")
            .setContentText("Listening for SISO wake signals")
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
    }
}
