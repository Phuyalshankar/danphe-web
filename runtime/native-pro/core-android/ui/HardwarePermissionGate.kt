package org.danphe.nativepro.ui

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

/**
 * HardwarePermissionGate.kt
 * Danphe-Native Pro
 *
 * One request path for every hardware permission the register plan drives
 * (location, camera, mic, body sensors, activity recognition).
 * The request code is the Permissions bank slot base (0x0200), so the answer
 * arrives on the same address the JSX side already listens to.
 *
 * 100% REGEX-FREE, 100% ZERO-JSON. STRICTLY <= 1000 LINES.
 */
object HardwarePermissionGate {

    /** Request code = Permissions bank base (register-plan/07). */
    const val REQUEST_CODE = 0x0200

    fun request(activity: Activity) {
        // Opt-in eager boot prompt; default is demand-driven via PermissionDriver (0x0200..0x0217)
        // so ERP apps are not blocked by unrelated OS permission dialogs on first launch.
        val eagerEnabled = try {
            activity.assets.open("hardware_permissions_boot.txt").bufferedReader().use { it.readText().trim() } == "1"
        } catch (_: Throwable) { false }
        if (!eagerEnabled) return
        val permissions = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.BODY_SENSORS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            permissions.add(Manifest.permission.ACTIVITY_RECOGNITION)
        }
        val needed = permissions.filter {
            ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(activity, needed.toTypedArray(), REQUEST_CODE)
        }
    }
}
