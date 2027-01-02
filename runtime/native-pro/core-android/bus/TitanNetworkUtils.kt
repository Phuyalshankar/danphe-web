package org.danphe.nativepro.bus

import android.content.Context
import android.net.wifi.WifiManager
import android.util.Log
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * TitanNetworkUtils.kt
 * Danphe-Native Pro
 *
 * Dynamic IP & Host Resolution Engine for Hotpatch (9091) and Relay (9092).
 * 100% REGEX-FREE, 100% ZERO-JSON.
 * Dynamically resolves device IP and prioritizes host PC LAN candidates.
 * STRICTLY <= 1200 LINES.
 */
object TitanNetworkUtils {
    private const val TAG = "TitanNetUtils"

    /**
     * Get dynamic device IPv4 address.
     */
    fun getIp(context: Context): String {
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val ip = addr.hostAddress ?: "127.0.0.1"
                        Log.i(TAG, "Detected local device IP: $ip")
                        return ip
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error resolving device IP: ${e.message}")
        }
        return "127.0.0.1"
    }

    /**
     * Get prioritized list of candidate host IPs:
     * 1. Dynamic host IP from assets/dev_host.txt (written by JS build/dev server)
     * 2. WiFi DHCP Gateway IP (host PC when phone tethered or on AP)
     * 3. 10.0.2.2 (Android Emulator host gateway)
     * 4. 127.0.0.1 (ADB reverse / local loopback)
     */
    fun getHostIps(context: Context): List<String> {
        val candidates = linkedSetOf<String>()

        // 1. Read dev_host.txt from assets (dynamic host IP or IP:PORT from JS)
        try {
            val raw = context.assets.open("dev_host.txt").bufferedReader().use { it.readText().trim() }
            val host = raw.substringBefore(':').trim()
            if (host.isNotEmpty() && host != "127.0.0.1") {
                candidates.add(host)
            }
        } catch (_: Exception) {}

        // 2. WiFi DHCP Gateway IP
        try {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val dhcp = wm?.dhcpInfo
            val gw = dhcp?.gateway ?: 0
            if (gw != 0) {
                val gwIp = String.format(
                    java.util.Locale.US,
                    "%d.%d.%d.%d",
                    gw and 0xFF,
                    (gw shr 8) and 0xFF,
                    (gw shr 16) and 0xFF,
                    (gw shr 24) and 0xFF
                )
                if (gwIp != "0.0.0.0") candidates.add(gwIp)
            }
        } catch (_: Exception) {}

        // 3. Android Emulator host
        candidates.add("10.0.2.2")

        // 4. Local loopback / adb reverse
        candidates.add("127.0.0.1")

        Log.i(TAG, "Resolved dynamic host candidates: $candidates")
        return candidates.toList()
    }

    /**
     * Resolve optional hotpatch TCP port from assets/hotpatch_port.txt (preferred)
     * or assets/dev_host.txt ("IP:PORT", e.g. "192.168.1.9:8081").
     */
    fun getHotpatchPort(context: Context, defaultPort: Int = 9091): Int {
        try {
            val portStr = context.assets.open("hotpatch_port.txt").bufferedReader().use { it.readText().trim() }
            val parsed = portStr.toIntOrNull()
            if (parsed != null && parsed in 1..65535) return parsed
        } catch (_: Exception) {}
        try {
            val raw = context.assets.open("dev_host.txt").bufferedReader().use { it.readText().trim() }
            val colon = raw.indexOf(':')
            if (colon > 0 && colon + 1 < raw.length) {
                val parsed = raw.substring(colon + 1).trim().toIntOrNull()
                if (parsed != null && parsed in 1..65535) return parsed
            }
        } catch (_: Exception) {}
        return defaultPort
    }

    /**
     * Resolve dev HTTP dashboard/log/API port matching hotpatch_port.txt - 1 (default 9090).
     */
    fun getHttpPort(context: Context, defaultPort: Int = 9090): Int {
        val hp = getHotpatchPort(context, defaultPort + 1)
        return if (hp > 1) hp - 1 else defaultPort
    }
}
