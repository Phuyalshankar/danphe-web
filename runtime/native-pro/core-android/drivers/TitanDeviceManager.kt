package org.danphe.nativepro.drivers

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanHotpatchReceiver
import org.danphe.nativepro.bus.TitanSisoWire
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * TitanDeviceManager.kt
 * Danphe-Native Pro
 *
 * Unified Device Identity & Data Share Manager (aligned 1:1 with danphe-native 0x00A0).
 * Publishes 8 standard SISO slots on RegSymbols.REG_DEVICE_INFO (0x00A0),
 * persists deduplicated deviceInfo in TitanCppDiskBridge, and shares identity on SISO.
 */
object TitanDeviceManager {
    private const val TAG = "TitanDeviceManager"
    private const val KEY_DEVICE_INFO = "sys:deviceInfo"

    @Volatile var deviceId: String = "node_1"
    @Volatile var localIp: String = "0.0.0.0"
    @Volatile var model: String = "Android"

    data class DeviceInfo(
        val id: String,
        val ip: String,
        val model: String,
        val username: String,
        val status: String
    )

    fun getDeviceInfo(context: Context, targetReg: Int = 0): DeviceInfo {
        initialize(context.applicationContext ?: context)
        val uname = "Terminal-$model"
        val info = DeviceInfo(deviceId, localIp, model, uname, "ONLINE")
        if (targetReg > 0 && targetReg != RegSymbols.REG_DEVICE_INFO) {
            TitanBus.txString(targetReg, 1, info.id)
            TitanBus.txString(targetReg, 2, info.ip)
            TitanBus.txString(targetReg, 3, info.ip)
            TitanBus.txString(targetReg, 4, info.model)
            TitanBus.txString(targetReg, 6, info.username)
            TitanBus.txString(targetReg, 8, info.status)
        }
        return info
    }

    fun initialize(context: Context) {
        try {
            val appCtx = context.applicationContext
            val androidId = Settings.Secure.getString(appCtx.contentResolver, Settings.Secure.ANDROID_ID) ?: "node_1"
            deviceId = androidId
            model = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
            localIp = resolveLocalIp()

            TitanCppDiskBridge.initDisk(appCtx)
            val existingRaw = try { TitanCppDiskBridge.nativeGetKV(KEY_DEVICE_INFO) ?: "" } catch (_: Throwable) { "" }

            var savedPhone = ""
            var savedUser = "Terminal-$model"
            var savedLoc = ""
            var savedIspIp = localIp
            val otherLines = ArrayList<String>()

            if (existingRaw.isNotEmpty() && !existingRaw.trimStart().startsWith("[")) {
                for (line in existingRaw.split('\n')) {
                    if (line.isBlank()) continue
                    val f = TitanSisoWire.splitLine(line)
                    if (f.size >= 8 && f[0] == "D") {
                        val id = f[1]
                        val ip = f[2]
                        if (id == androidId || ip == localIp) {
                            if (f[3].isNotEmpty()) savedIspIp = f[3]
                            if (f[5].isNotEmpty()) savedPhone = f[5]
                            if (f[6].isNotEmpty()) savedUser = f[6]
                            if (f[7].isNotEmpty()) savedLoc = f[7]
                        } else if (id.isNotEmpty()) {
                            otherLines.add(line)
                        }
                    }
                }
            }

            val selfLine = "D|" + listOf(
                androidId, localIp, savedIspIp, model, savedPhone, savedUser, savedLoc, "ONLINE"
            ).joinToString("|") { TitanSisoWire.escape(it) }

            val finalSiso = (listOf(selfLine) + otherLines).joinToString("\n")
            try {
                TitanCppDiskBridge.nativePutKV(KEY_DEVICE_INFO, finalSiso, RegSymbols.REG_DEVICE_INFO, 0, 0)
            } catch (_: Throwable) {}

            // Publish 8 standard 0x00A0 SISO slots
            val reg = RegSymbols.REG_DEVICE_INFO
            TitanBus.txString(reg, 1, androidId)
            TitanBus.txString(reg, 2, localIp)
            TitanBus.txString(reg, 3, savedIspIp)
            TitanBus.txString(reg, 4, model)
            TitanBus.txString(reg, 5, savedPhone)
            TitanBus.txString(reg, 6, savedUser)
            if (savedLoc.isNotEmpty()) TitanBus.txString(reg, 7, savedLoc)
            TitanBus.txString(reg, 8, "ONLINE")

            // Share self device info over SISO wire when connected
            TitanHotpatchReceiver.sendSisoString(reg, 1, androidId)
            TitanHotpatchReceiver.sendSisoString(reg, 2, localIp)
            TitanHotpatchReceiver.sendSisoString(reg, 4, model)
            TitanHotpatchReceiver.sendSisoString(reg, 6, savedUser)
            TitanHotpatchReceiver.sendSisoString(reg, 8, "ONLINE")

            Log.i(TAG, "Device identity initialized: $androidId ($model @ $localIp)")
        } catch (t: Throwable) {
            Log.w(TAG, "Device identity init notice: ${t.message}")
        }
    }

    private fun resolveLocalIp(): String {
        return try {
            var fallback = "0.0.0.0"
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val name = iface.name.lowercase()
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val host = addr.hostAddress ?: continue
                        if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("eth")) return host
                        if (fallback == "0.0.0.0") fallback = host
                    }
                }
            }
            fallback
        } catch (_: Throwable) {
            "0.0.0.0"
        }
    }
}
