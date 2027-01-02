package org.danphe.nativepro.drivers

import android.content.Context
import android.hardware.usb.UsbManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanNetworkUtils
import java.io.File
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * TitanDeviceFinder.kt
 * Universal Zero-JSON Device Discovery (getDevice()) across LAN, Hotspot, QR/HTTP, Serial & Relay:
 *  1) C++ Binary UDP Broadcast + Multicast ('DF' on port 9094)
 *  2) Android NsdManager (mDNS _danphe._tcp.)
 *  3) TCP Host/Relay Probe (ports 9091/9092)
 *  4) QR-paired & HTTP Host Probe (port 9090 / custom QR URLs)
 *  5) USB OTG & Serial Port Scanner (UsbManager + /dev/ttyUSB* / ttyACM*)
 */
object TitanDeviceFinder {
    private const val TAG = "TitanDeviceFinder"
    private const val FINDER_PORT = 9094
    private const val SERVICE_TYPE = "_danphe._tcp."
    private const val KEY_PEERS = "sys:peers"
    private const val KEY_QR_HOSTS = "sys:qr_hosts"
    private const val KEY_ACTIVE_URL = "sys:active_dev_url"
    private const val KEY_ACTIVE_ID = "sys:active_dev_id"

    data class DiscoveredDevice(
        val id: String,
        val name: String,
        val ip: String,
        val tcpPort: Int,
        val udpPort: Int,
        val source: String
    )

    private val peers = ConcurrentHashMap<String, DiscoveredDevice>()
    private val executor = Executors.newSingleThreadExecutor()
    private var nsdManager: NsdManager? = null
    private var regListener: NsdManager.RegistrationListener? = null
    private var discListener: NsdManager.DiscoveryListener? = null
    @Volatile private var started = false

    fun start(context: Context, tcpPort: Int = 9091, udpPort: Int = 9093) {
        if (started) return
        started = true
        val appCtx = context.applicationContext
        TitanDeviceManager.initialize(appCtx)
        val selfId = TitanDeviceManager.deviceId
        val selfName = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        val selfIp = TitanDeviceManager.localIp

        if (TitanCppDiskBridge.isAvailable()) {
            try {
                TitanCppDiskBridge.nativeDeviceFinderStart(
                    FINDER_PORT, 0x03, tcpPort, udpPort, selfId, selfName, selfIp
                )
                TitanCppDiskBridge.nativeDeviceFinderProbe(FINDER_PORT)
            } catch (t: Throwable) {
                Log.w(TAG, "Native UDP finder start notice: ${t.message}")
            }
        }
        startNsd(appCtx, selfId, tcpPort)
        if (TitanCppDiskBridge.isAvailable()) {
            val savedUrl = try { TitanCppDiskBridge.nativeGetKV(KEY_ACTIVE_URL)?.trim().orEmpty() } catch (_: Throwable) { "" }
            if (savedUrl.startsWith("http://") || savedUrl.startsWith("https://")) {
                TitanBus.txString(RegSymbols.REG_DEV_DEVICES, 1, savedUrl)
                TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 0, savedUrl)
            }
        }
        getDevice(appCtx)
    }

    fun setActiveDeviceUrl(url: String, deviceId: String = "") {
        val clean = url.trim().trimEnd('/')
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) return
        if (TitanCppDiskBridge.isAvailable()) {
            try {
                TitanCppDiskBridge.nativePutKV(KEY_ACTIVE_URL, clean, RegSymbols.REG_DEV_DEVICES, 1, 0)
                if (deviceId.isNotBlank()) {
                    TitanCppDiskBridge.nativePutKV(KEY_ACTIVE_ID, deviceId.trim(), RegSymbols.REG_DEV_DEVICES, 1, 0)
                }
            } catch (_: Throwable) {}
        }
        TitanBus.txString(RegSymbols.REG_DEV_DEVICES, 1, clean)
        TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 0, clean)
    }

    private fun formatBaseUrl(d: DiscoveredDevice): String {
        if (d.ip.isBlank() || d.source == "SERIAL") return ""
        return if (d.tcpPort <= 0 || d.tcpPort == 80) "http://${d.ip}" else "http://${d.ip}:${d.tcpPort}"
    }

    fun getDevice(
        context: Context,
        targetListReg: Int = 0,
        onResult: ((List<DiscoveredDevice>) -> Unit)? = null
    ) {
        val appCtx = context.applicationContext
        if (!started) start(appCtx)
        executor.execute {
            if (TitanCppDiskBridge.isAvailable()) {
                try {
                    TitanCppDiskBridge.nativeDeviceFinderProbe(FINDER_PORT)
                } catch (_: Throwable) {}
            }
            probeTcpHosts(appCtx)
            probeHttpAndQrHosts(appCtx)
            probeSerialPorts(appCtx)
            try { Thread.sleep(450) } catch (_: InterruptedException) {}
            collectNativePeers()

            val list = peers.values.sortedBy { it.name }
            persistPeers(list)
            for (d in list) {
                val canonicalId = d.id
                    .removePrefix("danphe-")
                    .replace(Regex("\\s*\\(\\d+\\)$"), "")
                    .trim()
                    .ifBlank { d.id }
                val safeId = canonicalId.replace("\\", "\\\\").replace("\"", "\\\"")
                val safeName = d.name.replace("\\", "\\\\").replace("\"", "\\\"")
                val safeIp = d.ip.replace("\\", "\\\\").replace("\"", "\\\"")
                val safeSrc = d.source.replace("\\", "\\\\").replace("\"", "\\\"")
                val dataJson = "{\"_id\":\"$safeId\",\"deviceId\":\"$safeId\",\"name\":\"$safeName\",\"ip\":\"$safeIp\",\"source\":\"$safeSrc\",\"status\":\"ONLINE\"}"
                org.danphe.nativepro.bus.TitanHotpatchReceiver.sendTitanCrud(0x2A, "devices", dataJson)
            }
            if (targetListReg > 0) {
                populateListRows(targetListReg, list)
            }
            val curActiveUrl = TitanBus.getLastString(RegSymbols.REG_DEV_DEVICES, 1)?.trim().orEmpty()
            val curActiveId = if (TitanCppDiskBridge.isAvailable()) {
                try { TitanCppDiskBridge.nativeGetKV(KEY_ACTIVE_ID)?.trim().orEmpty() } catch (_: Throwable) { "" }
            } else ""
            val primary = list.firstOrNull { curActiveId.isNotEmpty() && it.id == curActiveId && it.source != "SERIAL" }
                ?: list.firstOrNull { it.source == "UDP" && it.tcpPort == 80 }
                ?: list.firstOrNull { it.source == "UDP" }
                ?: list.firstOrNull { it.source == "QR-HTTP" }
            if (primary != null) {
                val baseUrl = formatBaseUrl(primary)
                if (baseUrl.isNotEmpty() && (curActiveUrl.isEmpty() || baseUrl != curActiveUrl)) {
                    setActiveDeviceUrl(baseUrl, primary.id)
                }
            }
            TitanBus.tx(RegSymbols.REG_DEV_DEVICES, 0, list.size)
            onResult?.invoke(list)
        }
    }

    private fun populateListRows(targetListReg: Int, list: List<DiscoveredDevice>) {
        if (!TitanCppDiskBridge.isAvailable() || targetListReg <= 0) return
        try {
            TitanCppDiskBridge.nativeClearRows(targetListReg)
            for (d in list) {
                val fields = arrayOf(
                    "id\u001F${d.id}",
                    "name\u001F${d.name}",
                    "title\u001F${d.name}",
                    "ip\u001F${d.ip}",
                    "subtitle\u001F${d.ip} · ${d.source}",
                    "source\u001F${d.source}",
                    "status\u001FONLINE",
                    "tcpPort\u001F${d.tcpPort}",
                    "udpPort\u001F${d.udpPort}"
                )
                TitanCppDiskBridge.nativeAppendRowFields(targetListReg, fields)
            }
            TitanBus.tx(targetListReg, 0, list.size)
        } catch (_: Throwable) {}
    }

    fun getCachedDevices(): List<DiscoveredDevice> = peers.values.sortedBy { it.name }

    fun registerQrEndpoint(urlOrHost: String) {
        val clean = urlOrHost.trim()
        if (clean.isEmpty()) return
        if (TitanCppDiskBridge.isAvailable()) {
            val existing = try { TitanCppDiskBridge.nativeGetKV(KEY_QR_HOSTS) ?: "" } catch (_: Throwable) { "" }
            val set = LinkedHashSet<String>()
            for (line in existing.split('\n')) {
                val t = line.trim()
                if (t.isNotEmpty()) set.add(t)
            }
            set.add(clean)
            try {
                TitanCppDiskBridge.nativePutKV(KEY_QR_HOSTS, set.joinToString("\n"), RegSymbols.REG_DEV_DEVICES, 0, 0)
            } catch (_: Throwable) {}
        }
        emitQrDeviceRow(clean)
    }

    private fun emitQrDeviceRow(raw: String) {
        try {
            var host = ""
            var label = raw
            if (raw.startsWith("http://") || raw.startsWith("https://")) {
                try {
                    val u = URL(raw)
                    host = u.host ?: ""
                    val q = u.query ?: ""
                    for (pair in q.split('&')) {
                        val eq = pair.indexOf('=')
                        if (eq > 0) {
                            val k = pair.substring(0, eq).lowercase(java.util.Locale.US)
                            val v = pair.substring(eq + 1).trim()
                            if ((k == "model" || k == "name" || k == "label") && v.isNotEmpty()) {
                                label = java.net.URLDecoder.decode(v, "UTF-8")
                                break
                            }
                        }
                    }
                    if (label == raw && host.isNotEmpty()) label = host
                } catch (_: Throwable) {}
            }
            val safeId = "qr_" + (raw.hashCode() and 0x7FFFFFFF).toString(16)
            val esc = { s: String -> s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ") }
            val payload = "{\"col\":\"qr_devices\",\"data\":{" +
                "\"_id\":\"$safeId\",\"id\":\"$safeId\",\"deviceId\":\"$safeId\"," +
                "\"username\":\"${esc(label)}\",\"model\":\"${esc(label)}\"," +
                "\"ip\":\"${esc(host)}\",\"endpoint\":\"${esc(raw)}\",\"status\":\"PAIRED\"}}"
            org.danphe.nativepro.layout.TitanListAdapter.onTitanCrudFrame(0x2A, payload, false)
        } catch (_: Throwable) {}
    }

    private fun probeHttpAndQrHosts(context: Context) {
        val targets = LinkedHashSet<String>()
        if (TitanCppDiskBridge.isAvailable()) {
            val saved = try { TitanCppDiskBridge.nativeGetKV(KEY_QR_HOSTS) ?: "" } catch (_: Throwable) { "" }
            for (line in saved.split('\n')) {
                val t = line.trim()
                if (t.isNotEmpty()) targets.add(t)
            }
        }
        for (host in TitanNetworkUtils.getHostIps(context)) {
            if (host.isNotEmpty() && host != TitanDeviceManager.localIp) {
                targets.add("http://$host:9090")
            }
        }
        for (raw in targets) {
            val urlStr = if (raw.startsWith("http://") || raw.startsWith("https://")) raw else "http://$raw:9090"
            try {
                val parsed = URL(urlStr)
                val conn = (parsed.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 350
                    readTimeout = 350
                    requestMethod = "GET"
                }
                val code = conn.responseCode
                conn.disconnect()
                if (code in 200..499) {
                    val host = parsed.host
                    val port = if (parsed.port > 0) parsed.port else 80
                    val isQr = !urlStr.endsWith(":9090") || TitanCppDiskBridge.isAvailable() && (TitanCppDiskBridge.nativeGetKV(KEY_QR_HOSTS) ?: "").contains(raw)
                    val id = "http_${host}_$port"
                    peers[id] = DiscoveredDevice(
                        id = id,
                        name = if (isQr) "QR-HTTP ($host:$port)" else "HTTP ($host:$port)",
                        ip = host,
                        tcpPort = port,
                        udpPort = 9093,
                        source = if (isQr) "QR-HTTP" else "HTTP"
                    )
                }
            } catch (_: Throwable) {}
        }
    }

    private fun probeSerialPorts(context: Context) {
        try {
            val usbMgr = context.getSystemService(Context.USB_SERVICE) as? UsbManager
            usbMgr?.deviceList?.values?.forEach { dev ->
                val id = "usb_${dev.vendorId}_${dev.productId}_${dev.deviceId}"
                val label = dev.productName?.takeIf { it.isNotBlank() } ?: dev.deviceName
                peers[id] = DiscoveredDevice(
                    id = id,
                    name = "Serial/USB ($label)",
                    ip = dev.deviceName,
                    tcpPort = 0,
                    udpPort = 0,
                    source = "SERIAL"
                )
            }
        } catch (_: Throwable) {}

        try {
            val devDir = File("/dev")
            val entries = devDir.listFiles() ?: return
            for (f in entries) {
                val n = f.name
                if (n.startsWith("ttyUSB") || n.startsWith("ttyACM")) {
                    val id = "serial_$n"
                    peers[id] = DiscoveredDevice(
                        id = id,
                        name = "Serial ($n)",
                        ip = f.absolutePath,
                        tcpPort = 0,
                        udpPort = 0,
                        source = "SERIAL"
                    )
                }
            }
        } catch (_: Throwable) {}
    }

    private fun collectNativePeers() {
        if (!TitanCppDiskBridge.isAvailable()) return
        val rows = try { TitanCppDiskBridge.nativeDeviceFinderGetPeers() } catch (_: Throwable) { emptyArray() }
        for (row in rows) {
            val parts = row.split('\u001F')
            if (parts.size >= 5 && parts[0].isNotEmpty()) {
                val dev = DiscoveredDevice(
                    id = parts[0],
                    name = parts[1].ifEmpty { parts[0] },
                    ip = parts[2],
                    tcpPort = parts[3].toIntOrNull() ?: 9091,
                    udpPort = parts[4].toIntOrNull() ?: 9093,
                    source = "UDP"
                )
                peers[dev.id] = dev
            }
        }
    }

    private fun probeTcpHosts(context: Context) {
        val candidates = TitanNetworkUtils.getHostIps(context)
        for (host in candidates) {
            if (host.isEmpty() || host == TitanDeviceManager.localIp) continue
            for (port in intArrayOf(9091, 9092)) {
                var sock: Socket? = null
                try {
                    sock = Socket()
                    sock.connect(InetSocketAddress(host, port), 250)
                    val id = "tcp_${host}_$port"
                    peers[id] = DiscoveredDevice(
                        id = id,
                        name = if (port == 9092) "TitanRelay ($host)" else "DanpheHost ($host)",
                        ip = host,
                        tcpPort = port,
                        udpPort = 9093,
                        source = "TCP"
                    )
                } catch (_: Throwable) {
                } finally {
                    try { sock?.close() } catch (_: Throwable) {}
                }
            }
        }
    }

    private fun startNsd(context: Context, selfId: String, tcpPort: Int) {
        try {
            val mgr = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
            nsdManager = mgr
            val info = NsdServiceInfo().apply {
                serviceName = "danphe-$selfId"
                serviceType = SERVICE_TYPE
                port = tcpPort
            }
            val rListener = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(nsdServiceInfo: NsdServiceInfo) {}
                override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
                override fun onServiceUnregistered(arg0: NsdServiceInfo) {}
                override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
            }
            regListener = rListener
            mgr.registerService(info, NsdManager.PROTOCOL_DNS_SD, rListener)

            val dListener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) {}
                override fun onServiceFound(service: NsdServiceInfo) {
                    if (!service.serviceType.contains("danphe") || service.serviceName == "danphe-$selfId") return
                    try {
                        mgr.resolveService(service, object : NsdManager.ResolveListener {
                            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
                            override fun onServiceResolved(resolved: NsdServiceInfo) {
                                val host = resolved.host?.hostAddress ?: return
                                val id = resolved.serviceName
                                peers[id] = DiscoveredDevice(
                                    id = id,
                                    name = id,
                                    ip = host,
                                    tcpPort = resolved.port,
                                    udpPort = 9093,
                                    source = "mDNS"
                                )
                            }
                        })
                    } catch (_: Throwable) {}
                }
                override fun onServiceLost(service: NsdServiceInfo) {
                    peers.remove(service.serviceName)
                }
                override fun onDiscoveryStopped(serviceType: String) {}
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            }
            discListener = dListener
            mgr.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, dListener)
        } catch (t: Throwable) {
            Log.w(TAG, "NSD init notice: ${t.message}")
        }
    }

    private fun persistPeers(list: List<DiscoveredDevice>) {
        if (!TitanCppDiskBridge.isAvailable()) return
        val sb = StringBuilder()
        for (d in list) {
            if (sb.isNotEmpty()) sb.append('\n')
            sb.append(d.id).append('\u001F')
                .append(d.name).append('\u001F')
                .append(d.ip).append('\u001F')
                .append(d.tcpPort).append('\u001F')
                .append(d.udpPort).append('\u001F')
                .append(d.source)
        }
        try {
            TitanCppDiskBridge.nativePutKV(KEY_PEERS, sb.toString(), RegSymbols.REG_DEV_DEVICES, 0, 0)
        } catch (_: Throwable) {}
    }

    fun stop() {
        started = false
        try { regListener?.let { nsdManager?.unregisterService(it) } } catch (_: Throwable) {}
        try { discListener?.let { nsdManager?.stopServiceDiscovery(it) } } catch (_: Throwable) {}
        if (TitanCppDiskBridge.isAvailable()) {
            try { TitanCppDiskBridge.nativeDeviceFinderStop() } catch (_: Throwable) {}
        }
    }
}
