package org.danphe.nativepro.drivers

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import org.danphe.nativepro.bus.TitanBus

/**
 * AlarmDriver.kt
 * Danphe-Native Pro
 *
 * Implements 0x0630 (REG_ALARM_SCHEDULER) aligned with register-plan/11:
 *   Slot 0 (CMD):      1=ScheduleInMs, 2=CancelAlarm
 *   Slot 1 (DELAY_MS): Delay in milliseconds
 *   Slot 2 (ALARM_ID): Alarm request code
 *   Slot 3 (STATE):    0=Idle/Canceled, 1=Scheduled, 2=Fired, 3=Error
 */
class AlarmDriver(private val context: Context) {

    companion object {
        private const val ACTION_ALARM_FIRED = "org.danphe.nativepro.ACTION_ALARM_FIRED"
        @Volatile private var bound = false
        @Volatile private var delayMs = 5000
        @Volatile private var alarmId = 1
        private var receiver: BroadcastReceiver? = null
    }

    fun initialize() {
        val appCtx = context.applicationContext ?: context
        if (bound) return
        synchronized(AlarmDriver::class.java) {
            if (bound) return
            bound = true
            TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 0)

            val filter = IntentFilter(ACTION_ALARM_FIRED)
            val br = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    val id = intent?.getIntExtra("alarmId", alarmId) ?: alarmId
                    TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 2, id)
                    TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 2)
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

            TitanBus.rx(RegSymbols.ALARM_SCHEDULER, 1) { ms -> if (ms > 0) delayMs = ms }
            TitanBus.rx(RegSymbols.ALARM_SCHEDULER, 2) { id -> if (id > 0) alarmId = id }
            TitanBus.rx(RegSymbols.ALARM_SCHEDULER, 0) { cmd ->
                when (cmd) {
                    1 -> scheduleAlarm(appCtx, alarmId, delayMs)
                    2 -> cancelAlarm(appCtx, alarmId)
                }
            }
        }
    }

    private fun buildPendingIntent(appCtx: Context, id: Int): PendingIntent {
        val intent = Intent(ACTION_ALARM_FIRED).setPackage(appCtx.packageName).putExtra("alarmId", id)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(appCtx, id, intent, flags)
    }

    private fun scheduleAlarm(appCtx: Context, id: Int, ms: Int) {
        try {
            val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: run {
                TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 3)
                return
            }
            val triggerAt = System.currentTimeMillis() + ms.toLong()
            val pi = buildPendingIntent(appCtx, id)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            }
            TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 1)
        } catch (_: Throwable) {
            TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 3)
        }
    }

    private fun cancelAlarm(appCtx: Context, id: Int) {
        try {
            val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            am.cancel(buildPendingIntent(appCtx, id))
            TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 0)
        } catch (_: Throwable) {
            TitanBus.tx(RegSymbols.ALARM_SCHEDULER, 3, 3)
        }
    }
}
