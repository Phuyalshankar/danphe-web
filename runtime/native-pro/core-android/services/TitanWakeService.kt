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
import androidx.core.app.NotificationCompat
import org.danphe.nativepro.R
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoWire
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.TitanRelayDriver
import org.danphe.nativepro.ui.WakeScreenActivity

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

        private fun trace(tag: String) {
            try { SisoRingTracer.record("WAKE", 0, 0, tag, BANK) } catch (_: Exception) {}
        }

        fun dispatchFcmToken(context: Context, token: String) {
            val clean = token.trim()
            if (clean.isEmpty()) return
            try {
                java.io.File(context.filesDir, "fcm_token.txt").writeText(clean)
            } catch (_: Exception) {}
            TitanBus.txKey(0, "fcm.token", clean)
            TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, clean)
            TitanBus.tx(RegSymbols.NOTIF_FCM_TOKEN, 1, 1)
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

        fun startIfDeclared(context: Context) {
            try {
                val i = Intent(context, TitanWakeService::class.java)
                if (context.packageManager.resolveService(i, 0) != null) start(context)
            } catch (_: Exception) {}
        }

        fun start(context: Context) {
            val i = Intent(context, TitanWakeService::class.java).setAction(ACTION_START)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(i)
                } else {
                    context.startService(i)
                }
            } catch (e: Exception) {
                trace("start_fail")
                Log.e(TAG, "start failed: ${e.message}")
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
            } catch (e: Exception) {
                trace("wake_fail")
                Log.e(TAG, "wake failed: ${e.message}")
            }
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private val powerManager by lazy { getSystemService(Context.POWER_SERVICE) as? PowerManager }
    private val keyguardManager by lazy { getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager }
    private val notifManager by lazy { getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager }
    private var screenLock: PowerManager.WakeLock? = null
    private var cpuLock: PowerManager.WakeLock? = null

    @Volatile private var lastSource = WakePolicy.SOURCE_SISO
    @Volatile private var lastTitle = ""
    @Volatile private var lastBody = ""
    @Volatile private var running = false
    private var wakeCount = 0
    private val subs = ArrayList<TitanBus.Subscription>(3)

    override fun onCreate() {
        super.onCreate()
        val nm = notifManager
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ONGOING, "Danphe wake agent", NotificationManager.IMPORTANCE_LOW)
            )
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_WAKE, "Danphe wake alerts", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        try {
            val ongoing = buildOngoing()
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(ONGOING_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(ONGOING_ID, ongoing)
            }
        } catch (e: Exception) {
            trace("fg_fail")
            Log.e(TAG, "startForeground failed: ${e.message}")
        }

        running = true
        bindRegisters()
        // Smart low-battery: NO permanent 24/7 CPU wakelock; only start local TCP relay if dev_host is configured
        if (hasConfiguredRelayHost()) {
            TitanRelayDriver.obtain(this).start()
        }
        publishStatus()
        trace("service_on")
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
        main.removeCallbacksAndMessages(null)
        for (s in subs) {
            try { s.unsubscribe() } catch (_: Exception) {}
        }
        subs.clear()
        try {
            screenLock?.let { if (it.isHeld) it.release() }
        } catch (_: Exception) {}
        try {
            cpuLock?.let { if (it.isHeld) it.release() }
        } catch (_: Exception) {}
        screenLock = null
        cpuLock = null
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 2, 0, BANK)
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, 0, BANK)
        trace("service_off")
        super.onDestroy()
    }

    private fun bindRegisters() {
        if (subs.isNotEmpty()) return
        subs.add(TitanBus.rxTagged(RegSymbols.REG_WAKE_CTRL, 0, BANK) { ctrl ->
            if (WakePolicy.isValidCommand(ctrl)) {
                val title = lastTitle.ifEmpty { WakePolicy.defaultTitle(lastSource) }
                main.post { showWake(lastSource, title, lastBody, WakePolicy.wantsKeyguardDismiss(ctrl)) }
            } else {
                main.post { releaseScreen() }
            }
        })
        subs.add(TitanBus.rxStringTagged(RegSymbols.REG_WAKE_CTRL, 2, BANK) { title -> lastTitle = title })
        subs.add(TitanBus.rxStringTagged(RegSymbols.REG_WAKE_CTRL, 3, BANK) { body -> lastBody = body })
    }

    private fun showWake(source: Int, title: String, body: String, unlock: Boolean) {
        if (!running) return
        lastSource = source
        if (title.isNotEmpty()) lastTitle = title
        if (body.isNotEmpty()) lastBody = body
        wakeCount++

        acquireShortCpu(15_000L)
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

        val n = NotificationCompat.Builder(this, CHANNEL_WAKE)
            .setSmallIcon(R.drawable.ic_danphe_launcher)
            .setContentTitle(lastTitle.ifEmpty { WakePolicy.defaultTitle(source) })
            .setContentText(lastBody)
            .setStyle(NotificationCompat.BigTextStyle().bigText(lastBody))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .setTimeoutAfter(15000L)
            .build()

        try {
            notifManager?.notify(WAKE_ID, n)
        } catch (e: Exception) {
            trace("notify_fail")
            Log.e(TAG, "notify failed: ${e.message}")
        }

        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 3, source, BANK)
        TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 4, wakeCount, BANK)
        publishStatus()
        trace("wake_" + WakePolicy.sourceName(source))
    }

    private fun releaseScreen() {
        try {
            if (screenLock?.isHeld == true) screenLock?.release()
        } catch (_: Exception) {}
        try {
            if (cpuLock?.isHeld == true) cpuLock?.release()
        } catch (_: Exception) {}
        try {
            notifManager?.cancel(WAKE_ID)
        } catch (_: Exception) {}
    }

    private fun hasConfiguredRelayHost(): Boolean = try {
        assets.open("dev_host.txt").bufferedReader().use { it.readText().trim().isNotEmpty() }
    } catch (_: Exception) {
        false
    }

    private fun acquireShortCpu(timeoutMs: Long) {
        try {
            val pm = powerManager ?: return
            val lock = cpuLock ?: pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "$packageName:WakeCpu").apply {
                setReferenceCounted(false)
            }
            cpuLock = lock
            if (lock.isHeld) lock.release()
            lock.acquire(timeoutMs)
        } catch (e: Exception) {
            try { SisoRingTracer.record("WAKE", 0, 0, "cpu_lock_fail", BANK) } catch (_: Exception) {}
        }
    }

    @Suppress("DEPRECATION")
    private fun acquireScreen() {
        try {
            val pm = powerManager ?: return
            val lock = screenLock ?: pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                    PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    PowerManager.ON_AFTER_RELEASE,
                "$packageName:WakeScreen"
            ).apply { setReferenceCounted(false) }
            screenLock = lock
            if (lock.isHeld) lock.release()
            lock.acquire(10_000L)
        } catch (e: Exception) {
            try { SisoRingTracer.record("WAKE", 0, 0, "screen_lock_fail", BANK) } catch (_: Exception) {}
        }
    }

    private fun publishStatus() {
        try {
            val pm = powerManager
            val km = keyguardManager
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 0, if (pm?.isInteractive == true) 1 else 0, BANK)
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 1, if (km?.isKeyguardLocked == true) 1 else 0, BANK)
            TitanBus.tx(RegSymbols.REG_WAKE_STATUS, 2, if (running) 1 else 0, BANK)
        } catch (e: Exception) {
            try { SisoRingTracer.record("WAKE", 0, 0, "status_fail", BANK) } catch (_: Exception) {}
        }
    }

    private fun buildOngoing(): Notification {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent(this, WakeScreenActivity::class.java)
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(
            this, ONGOING_ID, launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_danphe_launcher)
            .setContentTitle("Wake agent ready")
            .setContentText("Listening for SISO wake signals")
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setShowWhen(false)
            .setAutoCancel(false)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
    }
}
