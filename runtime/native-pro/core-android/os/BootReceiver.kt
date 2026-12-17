package org.danphe.nativepro.os

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * BootReceiver.kt
 * Auto-launches the Panel HMI on BOOT_COMPLETED only when Kiosk Boot mode is explicitly enabled.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED && PanelKioskController.isBootEnabled(context)) {
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            context.startActivity(launch)
        }
    }
}
