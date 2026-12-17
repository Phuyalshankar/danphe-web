package org.danphe.nativepro.drivers

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import org.danphe.nativepro.bus.TitanBus

/**
 * TelephonyDriver.kt
 * Danphe-Native Pro
 *
 * Implements 0x0165 (Hardware.Cellular) SIM & Radio details aligned with register-plan/04:
 *   Slot 0 (STATE):        0=No SIM/Absent, 1=Ready, 2=Roaming
 *   Slot 1 (SIGNAL_LEVEL): 0..4 signal bars (API 28+)
 *   Slot 2 (NETWORK_TYPE): 0=None, 1=2G, 2=3G, 3=4G LTE, 4=5G
 *   Slot 4 (CARRIER):      String network operator name
 */
class TelephonyDriver(private val context: Context) {

    fun initialize() {
        val appCtx = context.applicationContext ?: context
        val tm = appCtx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
        try {
            val simState = when {
                tm.isNetworkRoaming -> 2
                tm.simState == TelephonyManager.SIM_STATE_READY -> 1
                else -> 0
            }
            TitanBus.tx(RegSymbols.CELLULAR, 0, simState)

            val opName = tm.networkOperatorName ?: ""
            if (opName.isNotEmpty()) TitanBus.txString(RegSymbols.CELLULAR, 4, opName)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val level = tm.signalStrength?.level ?: 0
                TitanBus.tx(RegSymbols.CELLULAR, 1, level.coerceIn(0, 4))
            }

            val hasPhonePerm = ContextCompat.checkSelfPermission(
                appCtx, Manifest.permission.READ_PHONE_STATE
            ) == PackageManager.PERMISSION_GRANTED
            if (hasPhonePerm) {
                @Suppress("DEPRECATION")
                val netType = tm.dataNetworkType
                val gen = when (netType) {
                    TelephonyManager.NETWORK_TYPE_NR -> 4
                    TelephonyManager.NETWORK_TYPE_LTE -> 3
                    TelephonyManager.NETWORK_TYPE_UMTS,
                    TelephonyManager.NETWORK_TYPE_HSDPA,
                    TelephonyManager.NETWORK_TYPE_HSUPA,
                    TelephonyManager.NETWORK_TYPE_HSPA,
                    TelephonyManager.NETWORK_TYPE_HSPAP -> 2
                    TelephonyManager.NETWORK_TYPE_UNKNOWN -> 0
                    else -> 1
                }
                TitanBus.tx(RegSymbols.CELLULAR, 2, gen)
            }
        } catch (_: Throwable) {}
    }
}
