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
    @Volatile var savedUsername: String = ""
    @Volatile var savedAvatar: String = ""
    @Volatile private var profSyncBound = false

    data class DeviceInfo(
        val id: String,
        val ip: String,
        val model: String,
        val username: String,
        val location: String,
        val status: String
    )

    fun getDeviceInfo(context: Context, targetReg: Int = 0): DeviceInfo {
        val appCtx = context.applicationContext ?: context
        initialize(appCtx)
        val uname = savedUsername.ifBlank { "Terminal-$model" }
        val lat = TitanBus.getLastInt(RegSymbols.LOCATION, 1)
        val lng = TitanBus.getLastInt(RegSymbols.LOCATION, 2)
        val acc = TitanBus.getLastInt(RegSymbols.LOCATION, 5)
        val loc = if (lat != 0 || lng != 0) String.format(java.util.Locale.US, "%.6f,%.6f (±%dm)", lat / 1_000_000.0, lng / 1_000_000.0, acc) else ""
        val info = DeviceInfo(deviceId, localIp, model, uname, loc, "ONLINE")
        if (targetReg > 0 && targetReg != RegSymbols.REG_DEVICE_INFO) {
            TitanBus.txString(targetReg, 1, info.id)
            TitanBus.txString(targetReg, 2, info.ip)
            TitanBus.txString(targetReg, 3, info.ip)
            TitanBus.txString(targetReg, 4, info.model)
            TitanBus.txString(targetReg, 6, info.username)
            TitanBus.txString(targetReg, 7, info.location.ifEmpty { "NO_GPS" })
            TitanBus.txString(targetReg, 8, info.status)
        }
        // Sync parent `devices` row with exact canonical PK `_id = deviceId` + relational child `device_info` (FK: `deviceId`)
        val safeId = info.id.replace("\\", "\\\\").replace("\"", "\\\"")
        val safeModel = info.model.replace("\\", "\\\\").replace("\"", "\\\"")
        val safeIp = info.ip.replace("\\", "\\\\").replace("\"", "\\\"")
        TitanHotpatchReceiver.sendTitanCrud(
            0x2A,
            "devices",
            "{\"_id\":\"$safeId\",\"deviceId\":\"$safeId\",\"name\":\"$safeModel\",\"ip\":\"$safeIp\",\"source\":\"SISO\",\"status\":\"ONLINE\"}"
        )
        // Send ONE single relational `device_info` frame (instead of 6 separate 0x2A spam frames)
        val pk = "info_$safeId"
        val locPart = if (info.location.isNotEmpty()) {
            TitanBus.txString(RegSymbols.REG_DEVICE_INFO, 7, info.location)
            val safeLoc = info.location.replace("\\", "\\\\").replace("\"", "\\\"")
            ",\"location\":\"$safeLoc\""
        } else ""
        val userPart = if (savedUsername.isNotBlank()) {
            val safeUser = savedUsername.replace("\\", "\\\\").replace("\"", "\\\"")
            ",\"username\":\"$safeUser\""
        } else ""
        val avatarPart = if (savedAvatar.isNotBlank()) {
            val safeAv = savedAvatar.replace("\\", "\\\\").replace("\"", "\\\"")
            ",\"avatar\":\"$safeAv\""
        } else ""
        TitanHotpatchReceiver.sendTitanCrud(
            0x2A,
            "device_info",
            "{\"_id\":\"$pk\",\"deviceId\":\"$safeId\",\"id\":\"$safeId\",\"ip\":\"$safeIp\",\"model\":\"$safeModel\",\"status\":\"ONLINE\"$locPart$userPart$avatarPart}"
        )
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
            TitanVdiskManager.ensureSyncLoopBound()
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
            if (savedUser.isNotBlank() && savedUser != "Terminal-$model") {
                savedUsername = savedUser
            }
            if (savedAvatar.isBlank()) {
                savedAvatar = TitanVdiskManager.resolveLatestUriForOwner(appCtx, "profile", deviceId).orEmpty()
                    .ifBlank { try { TitanCppDiskBridge.nativeGetKV("sys:ownAvatar")?.trim().orEmpty() } catch (_: Exception) { "" } }
            }
            if (savedAvatar.isNotBlank()) {
                TitanBus.txString(RegSymbols.REG_PROFILE_VIEW_IMG, 0, savedAvatar)
                TitanVdiskManager.notifyOwnTail("profile", savedAvatar)
            }
            bindProfileSyncRegister(appCtx)

            val finalSiso = (listOf(selfLine) + otherLines).joinToString("\n")
            try {
                TitanCppDiskBridge.nativePutKV(KEY_DEVICE_INFO, finalSiso, RegSymbols.REG_DEVICE_INFO, 0, 0)
            } catch (_: Throwable) {}

            // Publish 8 standard 0x00A0 SISO slots locally (wire sync happens once in getDeviceInfo())
            val reg = RegSymbols.REG_DEVICE_INFO
            TitanBus.txString(reg, 1, androidId)
            TitanBus.txString(reg, 2, localIp)
            TitanBus.txString(reg, 3, savedIspIp)
            TitanBus.txString(reg, 4, model)
            TitanBus.txString(reg, 5, savedPhone)
            TitanBus.txString(reg, 6, savedUser)
            if (savedLoc.isNotEmpty()) TitanBus.txString(reg, 7, savedLoc)
            TitanBus.txString(reg, 8, "ONLINE")

            Log.i(TAG, "Device identity initialized: $androidId ($model @ $localIp)")
        } catch (t: Throwable) {
            Log.w(TAG, "Device identity init notice: ${t.message}")
        }
    }

    /**
     * Official REG_PROF_SYNC (0x0393) handler — 18_TITAN_DATAIO_DB_PLAN.md §4.
     * Commits own REG_DEVICE_INFO (0x00A0) edits (`phone`=slot 5, `username`=slot 6)
     * as one official titan-bus 'TB' + 0x2C frame and preserves `savedUsername`.
     */
    private fun bindProfileSyncRegister(appCtx: Context) {
        if (profSyncBound) return
        profSyncBound = true
        val commitOwnProfile: (Int) -> Unit = { v ->
            if (v > 0) {
                val safeId = deviceId.replace("\\", "\\\\").replace("\"", "\\\"")
                val newUser = (TitanBus.getLastString(RegSymbols.REG_DEVICE_INFO, 6) ?: "").trim()
                val newPhone = (TitanBus.getLastString(RegSymbols.REG_DEVICE_INFO, 5) ?: "").trim()
                val sb = StringBuilder(128)
                sb.append("{\"_id\":\"info_").append(safeId).append("\",\"deviceId\":\"").append(safeId).append('"')
                if (newUser.isNotEmpty()) {
                    savedUsername = newUser
                    val safeU = newUser.replace("\\", "\\\\").replace("\"", "\\\"")
                    sb.append(",\"username\":\"").append(safeU).append('"')
                }
                val safeP = newPhone.replace("\\", "\\\\").replace("\"", "\\\"")
                sb.append(",\"phone\":\"").append(safeP).append("\"}")
                TitanHotpatchReceiver.sendTitanCrud(0x2C, "device_info", sb.toString())
            }
        }
        TitanBus.rx(RegSymbols.REG_PROF_SYNC, 0, commitOwnProfile)
        TitanBus.rx(RegSymbols.REG_PROF_SYNC, 1, commitOwnProfile)
        TitanBus.rx(RegSymbols.REG_ROLE_IS_SELF, 1) { isSelf ->
            if (isSelf == 1) {
                val ownUri = savedAvatar.ifBlank { TitanVdiskManager.resolveLatestUriForOwner(appCtx, "profile", deviceId).orEmpty() }
                if (ownUri.isNotBlank()) TitanBus.txString(RegSymbols.REG_PROFILE_VIEW_IMG, 0, ownUri)
            }
        }
        TitanBus.rxString(RegSymbols.REG_ASSET_DISK, 1) { uri ->
            val safeId = deviceId.replace("\\", "\\\\").replace("\"", "\\\"")
            val isOwnAsset = safeId.isNotEmpty() && uri.startsWith("disk://") && uri.contains("-profile") && uri.contains("/$safeId/")
            if (isOwnAsset) {
                savedAvatar = uri
                try { TitanCppDiskBridge.nativePutKV("sys:ownAvatar", uri, RegSymbols.REG_PROFILE_VIEW_IMG, 0, 0) } catch (_: Exception) {}
                TitanBus.txString(RegSymbols.REG_PROFILE_VIEW_IMG, 0, uri)
                getDeviceInfo(appCtx)
            }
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
