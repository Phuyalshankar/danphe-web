package org.danphe.nativepro.drivers

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.danphe.nativepro.bus.TitanBus

/**
 * PermissionDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Android Runtime Permission Manager.
 * Listens on Registers 0x0200 - 0x020F (16 Permissions).
 * ZERO METHOD CHANNELS, ZERO STRING GLUE.
 * Kept strictly under 95 lines.
 */
class PermissionDriver(private val context: Context) {

    private val permissionMap = mapOf(
        0x0200 to "android.permission.CAMERA",
        0x0201 to "android.permission.RECORD_AUDIO",
        0x0202 to "android.permission.ACCESS_FINE_LOCATION",
        0x0203 to "android.permission.ACCESS_COARSE_LOCATION",
        0x0204 to "android.permission.POST_NOTIFICATIONS",
        0x0205 to "android.permission.READ_MEDIA_IMAGES",
        0x0206 to "android.permission.READ_MEDIA_VIDEO",
        0x0207 to "android.permission.READ_MEDIA_AUDIO",
        0x0208 to "android.permission.READ_EXTERNAL_STORAGE",
        0x0209 to "android.permission.WRITE_EXTERNAL_STORAGE",
        0x020A to "android.permission.BLUETOOTH_SCAN",
        0x020B to "android.permission.BLUETOOTH_CONNECT",
        0x020C to "android.permission.READ_CONTACTS",
        0x020D to "android.permission.BODY_SENSORS",
        0x020E to "android.permission.ACTIVITY_RECOGNITION",
        0x020F to "android.permission.READ_PHONE_STATE",
        0x0210 to "android.permission.CALL_PHONE",
        0x0211 to "android.permission.SEND_SMS",
        0x0212 to "android.permission.RECEIVE_SMS",
        0x0213 to "android.permission.READ_SMS",
        0x0214 to "android.permission.USE_BIOMETRIC",
        0x0215 to "android.permission.USE_FULL_SCREEN_INTENT",
        0x0216 to "android.permission.SCHEDULE_EXACT_ALARM",
        0x0217 to "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"
    )

    fun initialize() {
        for ((reg, manifestPerm) in permissionMap) {
            // Initial check status on Slot 0 (0 = Denied, 1 = Granted)
            val isGranted = ContextCompat.checkSelfPermission(context, manifestPerm) == PackageManager.PERMISSION_GRANTED
            TitanBus.tx(reg, 0, if (isGranted) 1 else 0)

            // Slot 1: Request Permission Trigger
            TitanBus.rx(reg, 1) { trigger ->
                if (trigger == 1) {
                    val act = context as? Activity
                    if (act != null) {
                        ActivityCompat.requestPermissions(act, arrayOf(manifestPerm), reg)
                    }
                }
            }
        }
    }

    /**
     * Called by MainActivity.onRequestPermissionsResult
     */
    fun onPermissionResult(requestCode: Int, grantResults: IntArray) {
        if (permissionMap.containsKey(requestCode)) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            val state = if (granted) 1 else 0
            TitanBus.tx(requestCode, 0, state) // Slot 0: status
            TitanBus.tx(requestCode, 2, state) // Slot 2: result
        }
    }
}
