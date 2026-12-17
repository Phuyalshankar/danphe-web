package org.danphe.nativepro.drivers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.danphe.nativepro.bus.TitanBus
import java.util.Locale

/**
 * IntentSettingsBroadcasts.kt
 * Danphe-Native Pro
 *
 * Implements 0x0182 (REG_INTENT_SETTINGS slots 1..14) and
 * 0x0183 (REG_INTENT_BROADCASTS slots 1..9) aligned with register-plan/05.
 */
object IntentSettingsBroadcasts {

    @Volatile private var bound = false
    private var receiver: BroadcastReceiver? = null

    private val settingsActionMap = mapOf(
        1 to Settings.ACTION_SETTINGS,
        2 to Settings.ACTION_WIFI_SETTINGS,
        3 to Settings.ACTION_BLUETOOTH_SETTINGS,
        4 to Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        5 to Settings.ACTION_LOCATION_SOURCE_SETTINGS,
        6 to Settings.ACTION_DATE_SETTINGS,
        7 to Settings.ACTION_APP_NOTIFICATION_SETTINGS,
        8 to Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        9 to Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
        10 to Settings.ACTION_NFC_SETTINGS,
        11 to Settings.ACTION_SOUND_SETTINGS,
        12 to Settings.ACTION_DISPLAY_SETTINGS,
        13 to Settings.ACTION_AIRPLANE_MODE_SETTINGS
    )

    fun initialize(appContext: Context) {
        if (bound) return
        synchronized(this) {
            if (bound) return
            bound = true
            bindSettings(appContext)
            bindBroadcasts(appContext)
        }
    }

    private fun bindSettings(appContext: Context) {
        for ((slot, action) in settingsActionMap) {
            TitanBus.rx(RegSymbols.INTENT_SETTINGS, slot) {
                launchSettings(appContext, slot, action)
            }
        }
        TitanBus.rx(RegSymbols.INTENT_SETTINGS, 14) {
            val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Settings.ACTION_BIOMETRIC_ENROLL
            } else {
                Settings.ACTION_SECURITY_SETTINGS
            }
            launchSettings(appContext, 14, action)
        }
    }

    private fun launchSettings(appContext: Context, slot: Int, action: String) {
        try {
            val intent = Intent(action).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                when (slot) {
                    4, 8, 9 -> data = Uri.fromParts("package", appContext.packageName, null)
                    7 -> putExtra(Settings.EXTRA_APP_PACKAGE, appContext.packageName)
                }
            }
            appContext.startActivity(intent)
        } catch (_: Throwable) {
            try {
                appContext.startActivity(
                    Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            } catch (_: Throwable) {}
        }
    }

    private fun bindBroadcasts(appContext: Context) {
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
            addAction(Intent.ACTION_BATTERY_LOW)
            addAction(Intent.ACTION_AIRPLANE_MODE_CHANGED)
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_HEADSET_PLUG)
            addAction(Intent.ACTION_LOCALE_CHANGED)
        }
        val br = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                when (intent?.action) {
                    Intent.ACTION_SCREEN_ON -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 1, 1)
                    Intent.ACTION_SCREEN_OFF -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 2, 0)
                    Intent.ACTION_POWER_CONNECTED -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 3, 1)
                    Intent.ACTION_POWER_DISCONNECTED -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 4, 0)
                    Intent.ACTION_BATTERY_LOW -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 5, 1)
                    Intent.ACTION_AIRPLANE_MODE_CHANGED -> {
                        val on = if (intent.getBooleanExtra("state", false)) 1 else 0
                        TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 6, on)
                    }
                    Intent.ACTION_USER_PRESENT -> TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 7, 1)
                    Intent.ACTION_HEADSET_PLUG -> {
                        val plugged = intent.getIntExtra("state", 0)
                        TitanBus.tx(RegSymbols.INTENT_BROADCASTS, 8, plugged)
                    }
                    Intent.ACTION_LOCALE_CHANGED -> {
                        TitanBus.txString(RegSymbols.INTENT_BROADCASTS, 9, Locale.getDefault().toLanguageTag())
                    }
                }
            }
        }
        receiver = br
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            appContext.registerReceiver(br, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            appContext.registerReceiver(br, filter)
        }
    }
}
