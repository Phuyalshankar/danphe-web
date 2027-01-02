package org.danphe.nativepro.os

import android.content.Context
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import java.lang.reflect.Proxy

/**
 * TelecomPackLoader.kt
 * Conditionally activates :telecom-pack ONLY when built with --telecom (-Ptelecom=true).
 * Standard builds have zero compile-time or runtime telecom dependency.
 */
object TelecomPackLoader {

    @Suppress("UNCHECKED_CAST")
    fun initIfPresent(context: Context) {
        try {
            val bootCls = Class.forName("org.danphe.telecom.TelecomPackBootstrap")
            val bridgeCls = Class.forName("org.danphe.telecom.TelecomBusBridge")
            val proxy = Proxy.newProxyInstance(
                bridgeCls.classLoader,
                arrayOf(bridgeCls)
            ) { _, method, args ->
                when (method.name) {
                    "tx" -> TitanBus.tx(args[0] as Int, args[1] as Int, args[2] as Int)
                    "txString" -> TitanBus.txString(args[0] as Int, args[1] as Int, args[2] as String)
                    "rx" -> {
                        val cb = args[2] as Function1<Int, Unit>
                        TitanBus.rx(args[0] as Int, args[1] as Int, cb)
                    }
                    "rxString" -> {
                        val cb = args[2] as Function1<String, Unit>
                        TitanBus.rxString(args[0] as Int, args[1] as Int, cb)
                    }
                    "sendUdpMedia" -> {
                        return@newProxyInstance if (TitanCppDiskBridge.isAvailable()) {
                            TitanCppDiskBridge.nativeUnifiedBusSendUdpMedia(
                                args[0] as Int,
                                args[1] as Int,
                                args[2] as Int,
                                0x03,
                                args[3] as ByteArray
                            )
                        } else -1
                    }
                }
                Unit
            }
            val initMethod = bootCls.getMethod("initialize", Context::class.java, bridgeCls)
            initMethod.invoke(null, context, proxy)
            android.util.Log.i("TelecomPackLoader", "Telecom pack initialized cleanly")
        } catch (_: ClassNotFoundException) {
            // Standard build without --telecom: no-op
        } catch (t: Throwable) {
            android.util.Log.e("TelecomPackLoader", "Telecom pack init failed: ${t.message}", t)
        }
    }
}
