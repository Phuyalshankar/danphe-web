package org.danphe.nativepro.drivers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import org.danphe.nativepro.bus.TitanBus

/**
 * BatteryDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Battery Telemetry Driver.
 * Transmits battery percentage, charging state, health, temp and voltage
 * directly onto 0x0106 Slots 0..4 and 0x4401.
 * ZERO JSON, Instant Sticky Intent Boot.
 * Kept strictly under 70 lines.
 */
class BatteryDriver(private val context: Context) {
    private val batteryReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            intent ?: return
            val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
            val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            val health = intent.getIntExtra(BatteryManager.EXTRA_HEALTH, BatteryManager.BATTERY_HEALTH_GOOD)
            val temp = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 290) // deci-celsius (29.0 C)
            val voltage = intent.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 4120) // mV

            val batteryPct = if (level >= 0 && scale > 0) ((level / scale.toFloat()) * 100).toInt() else 85
            val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                             status == BatteryManager.BATTERY_STATUS_FULL

            // Direct Register Transmission (04_HARDWARE_DEV_REGISTERS.md)
            // Slot 0: Health (1 = Good, 2 = Overheat)
            // Slot 1: Level (0..100 %)
            // Slot 2: Charging (0 = Discharging, 1 = Charging)
            // Slot 3: Temperature (deci-Celsius)
            // Slot 4: Voltage (mV)
            TitanBus.tx(RegSymbols.BATTERY, 0, health)
            TitanBus.tx(RegSymbols.BATTERY, RegSymbols.SLOT_PRIMARY, batteryPct)
            TitanBus.tx(RegSymbols.BATTERY, RegSymbols.SLOT_SECONDARY, if (isCharging) 1 else 0)
            TitanBus.tx(RegSymbols.BATTERY, 3, temp)
            TitanBus.tx(RegSymbols.BATTERY, 4, voltage)

            // Analog gauge register 0x4401 (Battery Level %)
            TitanBus.tx(0x4401, 0, batteryPct)
        }
    }

    fun start() {
        val filter = IntentFilter(Intent.ACTION_BATTERY_CHANGED)
        val stickyIntent = context.registerReceiver(batteryReceiver, filter)
        // Immediate instant boot telemetry from sticky intent
        if (stickyIntent != null) {
            batteryReceiver.onReceive(context, stickyIntent)
        }
    }

    fun stop() {
        try {
            context.unregisterReceiver(batteryReceiver)
        } catch (_: Exception) {}
    }
}
