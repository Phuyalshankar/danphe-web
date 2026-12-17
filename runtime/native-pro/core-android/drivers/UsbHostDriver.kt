package org.danphe.nativepro.drivers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import org.danphe.nativepro.bus.TitanBus

/**
 * UsbHostDriver.kt
 * Danphe-Native Pro
 *
 * Implements 0x016A (Hardware.UsbHost) aligned with register-plan/04:
 *   Slot 0 (ATTACHED_COUNT): Connected USB OTG devices count
 *   Slot 1 (EVENT):          0=Detached, 1=Attached
 *   Slot 2 (DEVICE_NAME):    String product/device name of latest USB device
 */
class UsbHostDriver(private val context: Context) {

    companion object {
        @Volatile private var bound = false
        private var receiver: BroadcastReceiver? = null
    }

    fun initialize() {
        val appCtx = context.applicationContext ?: context
        val usbMgr = appCtx.getSystemService(Context.USB_SERVICE) as? UsbManager
        TitanBus.tx(RegSymbols.USB_HOST, 0, usbMgr?.deviceList?.size ?: 0)

        if (bound) return
        synchronized(UsbHostDriver::class.java) {
            if (bound) return
            bound = true
            val filter = IntentFilter().apply {
                addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
                addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
            }
            val br = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    val count = usbMgr?.deviceList?.size ?: 0
                    TitanBus.tx(RegSymbols.USB_HOST, 0, count)
                    val attached = intent?.action == UsbManager.ACTION_USB_DEVICE_ATTACHED
                    TitanBus.tx(RegSymbols.USB_HOST, 1, if (attached) 1 else 0)
                    @Suppress("DEPRECATION")
                    val dev = intent?.getParcelableExtra<UsbDevice>(UsbManager.EXTRA_DEVICE)
                    val name = dev?.productName ?: dev?.deviceName ?: ""
                    if (name.isNotEmpty()) TitanBus.txString(RegSymbols.USB_HOST, 2, name)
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
        }
    }
}
