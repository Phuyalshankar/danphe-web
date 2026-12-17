package org.danphe.nativepro.drivers

import android.content.Context
import android.hardware.camera2.CameraManager
import org.danphe.nativepro.bus.TitanBus

/**
 * TorchDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Flashlight Hardware Driver.
 * ZERO STRING ACTIONS: Listens directly to register 0x0103 Slot 0.
 * Kept strictly under 60 lines.
 */
class TorchDriver(private val context: Context) {
    private val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
    private var cameraId: String? = null
    private var isTorchOn = false

    fun initialize() {
        try {
            cameraId = cameraManager?.cameraIdList?.firstOrNull()
        } catch (_: Exception) {}

        // Listen for Torch State (0 = OFF, 1 = ON/TOGGLE)
        TitanBus.rx(RegSymbols.TORCH, RegSymbols.SLOT_STATE) { state ->
            isTorchOn = if (state == 0) false else !isTorchOn
            setTorch(isTorchOn)
        }
    }

    private fun setTorch(enabled: Boolean) {
        val id = cameraId ?: return
        try {
            cameraManager?.setTorchMode(id, enabled)
        } catch (_: Exception) {}
    }
}
