package org.danphe.nativepro.bus

import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.SparseArray
import android.view.View
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ProViewFactory
import java.io.DataInputStream
import java.net.InetSocketAddress
import java.net.Socket

/**
 * TitanHotpatchReceiver.kt
 * Danphe-Native Pro
 *
 * 100% Binary Zero-Reload Hotpatch Engine.
 * Supports:
 *   - OP 0x01: FULL_RELOAD (Dynamic in-memory layout & meta reload in 5ms)
 *   - OP 0x03: PATCH_COMPONENT (In-place surgical 24-byte update by component index in 0.1ms)
 *   - OP 0x05: HOTPATCH_REGISTER (In-place surgical 24-byte update by 16-bit register)
 *   - 'SI' (0x53, 0x49): Micro SISO Real-Time Register Streaming
 * Kept strictly under 180 lines.
 */
object TitanHotpatchReceiver {
    const val OP_FULL_RELOAD = 0x01
    const val OP_PATCH_SCREEN = 0x02
    const val OP_PATCH_COMPONENT = 0x03
    const val OP_HOTPATCH_REGISTER = 0x05

    private val activeViewsByIndex = SparseArray<View>()
    private val activeViewsByReg = SparseArray<View>()

    @Volatile private var lastReloadHash: Int = 0

    fun setInitialBundleHash(layoutBytes: ByteArray, metaBytes: ByteArray) {
        var h = layoutBytes.size * 31 + metaBytes.size
        for (b in layoutBytes) h = h * 31 + b.toInt()
        for (b in metaBytes) h = h * 31 + b.toInt()
        lastReloadHash = h
    }
    private val mainHandler = Handler(Looper.getMainLooper())

    var onReloadRequested: ((ByteArray, ByteArray) -> Unit)? = null

    fun registerView(reg: Int, view: View) {
        registerView(-1, reg, view)
    }

    fun registerView(index: Int, reg: Int, view: View) {
        if (index >= 0) {
            activeViewsByIndex.put(index, view)
        }
        if (reg > 0) {
            activeViewsByReg.put(reg, view)
        }
    }

    fun clearViews() {
        for (i in 0 until activeViewsByIndex.size()) {
            org.danphe.nativepro.ui.panel.PanelViewBinder.release(activeViewsByIndex.valueAt(i))
        }
        activeViewsByIndex.clear()
        activeViewsByReg.clear()
    }

    fun unregisterView(reg: Int) {
        activeViewsByReg.remove(reg)
    }

    private var isRunning = false
    @Volatile private var udpBusStarted = false
    private var clientThread: Thread? = null

    /**
     * Start background TCP Hotpatch Client connecting to dynamic dev highway (Port 9091).
     */
    @Volatile private var activeOut: java.io.OutputStream? = null
    private val txExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val lastTxMs = java.util.concurrent.ConcurrentHashMap<Int, Long>()
    private val lastTxVal = java.util.concurrent.ConcurrentHashMap<Int, Int>()
    private var sensorTxWired = false

    const val MODE_OFF = 0
    const val MODE_TX_ONLY = 1
    const val MODE_RX_ONLY = 2
    const val MODE_TX_RX = 3

    // Allow UI/telemetry RX sync by default while keeping physical hardware outputs locked (allowRemoteHardware = false)
    @Volatile var busMode: Int = MODE_TX_RX
    @Volatile var allowRemoteHardware: Boolean = false
    @Volatile var myDeviceId: Int = 1
    @Volatile var activeDeviceFilter: Int = 0
    val seenDevices = java.util.concurrent.CopyOnWriteArrayList<Int>()

    fun setActiveDevice(devId: Int) {
        activeDeviceFilter = devId
        val os = activeOut ?: return
        val pkt = byteArrayOf(
            0x53, 0x42,
            ((devId shr 24) and 0xFF).toByte(),
            ((devId shr 16) and 0xFF).toByte(),
            ((devId shr 8) and 0xFF).toByte(),
            (devId and 0xFF).toByte()
        )
        txExecutor.execute {
            try { synchronized(os) { os.write(pkt); os.flush() } } catch (_: Throwable) {}
        }
    }

    private fun isLocalUiRegister(reg: Int): Boolean =
        reg == 0x000A || reg in 0x0500..0x058F || reg in 0x0399..0x039B || reg in 0x0740..0x075F || reg in 0x8000..0x8FFF

    private fun isRxAllowedForRegister(reg: Int): Boolean {
        if ((busMode and MODE_RX_ONLY) == 0) return false
        if (reg == 0x005B || isLocalUiRegister(reg)) return false // Never allow remote override of local UI/nav/drawer/keypad
        if (reg in 0x0101..0x0107 && !allowRemoteHardware) return false
        return true
    }

    /**
     * Official titan-bus / titan-bus-udp 6-byte Micro SISO Packet ('SI' 0x5349):
     * ['S','I', reg_hi, reg_lo, val_hi, val_lo]
     * Replaces legacy non-standard 'SD' (0x5344) frame that desynced the TCP stream.
     */
    fun sendSiso(reg: Int, value: Int, slot: Int = 0) {
        if ((busMode and MODE_TX_ONLY) == 0) return
        if (isLocalUiRegister(reg)) return
        val os = activeOut ?: return
        val v16 = value.coerceIn(-32768, 32767)
        val pkt = byteArrayOf(
            0x53, 0x49, // 'S','I' (TITAN_SISO_SIGNATURE = 0x5349, 6 bytes)
            ((reg shr 8) and 0xFF).toByte(), (reg and 0xFF).toByte(),
            ((v16 shr 8) and 0xFF).toByte(), (v16 and 0xFF).toByte()
        )
        txExecutor.execute {
            try {
                synchronized(os) {
                    os.write(pkt)
                    os.flush()
                }
            } catch (_: Throwable) {}
        }
    }

    private fun jsonEscape(s: String): String = buildString(s.length + 8) {
        for (ch in s) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> append(ch)
            }
        }
    }

    /**
     * Official titan-bus / titan-bus-udp 24-byte 'TB' (0x5442) CRUD frame.
     * Commands: 0x2A (RX_INGEST), 0x2C (DOC_UPDATE), 0x2D (DOC_DELETE).
     * Payload: {"col":"<collection>","data":{...}}
     */
    fun sendTitanCrud(cmd: Int, col: String, dataJson: String, targetExt: Int = 0) {
        if ((busMode and MODE_TX_ONLY) == 0) return
        val payloadStr = "{\"col\":\"${jsonEscape(col)}\",\"data\":$dataJson}"
        val payload = payloadStr.toByteArray(Charsets.UTF_8)
        if (payload.size > 65536) return
        // Apply locally so any `<list collection="...">` on the sending device updates immediately too
        // (skip siso_strings RX loopback to avoid echoing local txString back into TitanBus)
        org.danphe.nativepro.layout.TitanListAdapter.onTitanCrudFrame(cmd, payloadStr, applySisoStrings = false)
        // Zero-Server Offline LAN Mesh (UDP :9099): sync devices, profiles & collections even when DevServer 9091 is OFF!
        if (col != "siso_strings" && payload.size <= 1350) {
            broadcastLanCrud(cmd, myDeviceId, payload)
        }
        val os = activeOut ?: return
        val dev = myDeviceId
        val header = ByteArray(24)
        header[0] = 0x54.toByte() // 'T'
        header[1] = 0x42.toByte() // 'B'
        header[2] = 0x02.toByte() // Version 2
        header[3] = (cmd and 0xFF).toByte()
        header[4] = ((dev shr 24) and 0xFF).toByte()
        header[5] = ((dev shr 16) and 0xFF).toByte()
        header[6] = ((dev shr 8) and 0xFF).toByte()
        header[7] = (dev and 0xFF).toByte()
        header[8] = ((targetExt shr 24) and 0xFF).toByte()
        header[9] = ((targetExt shr 16) and 0xFF).toByte()
        header[10] = ((targetExt shr 8) and 0xFF).toByte()
        header[11] = (targetExt and 0xFF).toByte()
        header[12] = ((payload.size shr 24) and 0xFF).toByte()
        header[13] = ((payload.size shr 16) and 0xFF).toByte()
        header[14] = ((payload.size shr 8) and 0xFF).toByte()
        header[15] = (payload.size and 0xFF).toByte()
        header[22] = 0x01.toByte() // TITAN_FLAG_JSON
        var csum = 0
        for (b in payload) csum = (csum + (b.toInt() and 0xFF)) and 0xFF
        header[23] = csum.toByte()

        val frame = ByteArray(24 + payload.size)
        System.arraycopy(header, 0, frame, 0, 24)
        System.arraycopy(payload, 0, frame, 24, payload.size)
        txExecutor.execute {
            try {
                synchronized(os) {
                    os.write(frame)
                    os.flush()
                }
            } catch (_: Throwable) {}
        }
    }

    /**
     * Aligned to official titan-bus / titan-bus-udp 24-byte 'TB' (0x5442) + 0x2A (RX_INGEST).
     * Replaces legacy non-standard 'ST' (0x5354) frame that caused stream desync/disconnect loops.
     */
    fun sendSisoString(reg: Int, slot: Int, value: String) {
        if ((busMode and MODE_TX_ONLY) == 0) return
        if (isLocalUiRegister(reg)) return
        val safeVal = jsonEscape(value)
        if (reg == 0x00A0) {
            // `0x00A0` DB writes are strictly owned by `TitanDeviceManager.getDeviceInfo()` (single 0x2A)
            // and `REG_PROF_SYNC` (0x0393 -> single 0x2C). Never auto-write from local txString/mov.
            return
        }
        val hexReg = "0x" + reg.toString(16).uppercase()
        val pk = jsonEscape("reg_${myDeviceId}_${reg}_$slot")
        val dataJson = "{\"_id\":\"$pk\",\"reg\":\"$hexReg\",\"slot\":$slot,\"value\":\"$safeVal\"}"
        sendTitanCrud(0x2A, "siso_strings", dataJson)
    }

    private fun wireSensorUpstream() {
        if (sensorTxWired) return
        sensorTxWired = true
        val regs = intArrayOf(
            0x0106, // Battery
            0x0121, 0x0122, 0x0123, 0x0124, 0x0125, 0x0126, 0x0127, 0x012A, // Motion & Health
            0x0141, 0x0142, 0x0143, 0x0144, 0x0145, 0x0146, // Env
            0x0161, 0x0163 // WiFi, GPS
        )
        for (r in regs) {
            for (s in 1..5) {
                val key = (r shl 8) or s
                TitanBus.rxSticky(r, s) { v ->
                    lastTxVal[key] = v
                    if (activeOut == null) return@rxSticky
                    val now = System.currentTimeMillis()
                    val prevT = lastTxMs[key] ?: 0L
                    if (now - prevT >= 80L) {
                        lastTxMs[key] = now
                        sendSiso(r, v, s)
                    }
                }
            }
        }
    }

    private fun flushCachedSensors() {
        for ((key, v) in lastTxVal) {
            val r = (key ushr 8) and 0xFFFF
            val s = key and 0xFF
            sendSiso(r, v, s)
        }
    }

    private const val LAN_CRUD_PORT = 9099
    @Volatile private var lanMeshStarted = false
    private val lanPeerAddrs = java.util.concurrent.ConcurrentHashMap<Int, java.net.InetAddress>()
    @Volatile private var lanMulticastLock: android.net.wifi.WifiManager.MulticastLock? = null
    private val lanStartedActivities = java.util.concurrent.atomic.AtomicInteger(0)

    private fun setLanMulticastHeld(held: Boolean) {
        try {
            val lock = lanMulticastLock ?: return
            if (held) {
                if (!lock.isHeld) lock.acquire()
            } else {
                if (lock.isHeld) lock.release()
            }
        } catch (_: Throwable) {}
    }

    private fun lanBroadcastTargets(): List<java.net.InetAddress> {
        val out = LinkedHashSet<java.net.InetAddress>()
        out.addAll(lanPeerAddrs.values)
        try {
            val ifaces = java.net.NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                for (ia in iface.interfaceAddresses) {
                    if (ia.address is java.net.Inet4Address && ia.broadcast != null) out.add(ia.broadcast)
                }
            }
        } catch (_: Throwable) {}
        try { out.add(java.net.InetAddress.getByName("255.255.255.255")) } catch (_: Throwable) {}
        return out.toList()
    }

    private fun broadcastLanCrud(cmd: Int, devId: Int, payload: ByteArray) {
        txExecutor.execute {
            try {
                val frame = ByteArray(7 + payload.size)
                frame[0] = 0x54.toByte(); frame[1] = 0x42.toByte(); frame[2] = (cmd and 0xFF).toByte()
                frame[3] = ((devId shr 24) and 0xFF).toByte(); frame[4] = ((devId shr 16) and 0xFF).toByte()
                frame[5] = ((devId shr 8) and 0xFF).toByte(); frame[6] = (devId and 0xFF).toByte()
                System.arraycopy(payload, 0, frame, 7, payload.size)
                java.net.DatagramSocket().use { s ->
                    s.broadcast = true
                    for (dst in lanBroadcastTargets()) {
                        try { s.send(java.net.DatagramPacket(frame, frame.size, dst, LAN_CRUD_PORT)) } catch (_: Throwable) {}
                    }
                }
            } catch (_: Throwable) {}
        }
    }

    private fun startOfflineLanCrudMesh(appCtx: android.content.Context) {
        if (lanMeshStarted) return
        lanMeshStarted = true
        try {
            val wm = appCtx.getSystemService(android.content.Context.WIFI_SERVICE) as? android.net.wifi.WifiManager
            lanMulticastLock = wm?.createMulticastLock("DanpheLanCrud")?.apply { setReferenceCounted(false); acquire() }
        } catch (_: Throwable) {}
        (appCtx.applicationContext as? android.app.Application)?.registerActivityLifecycleCallbacks(
            object : android.app.Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(a: android.app.Activity) {
                    if (lanStartedActivities.incrementAndGet() == 1) setLanMulticastHeld(true)
                }
                override fun onActivityStopped(a: android.app.Activity) {
                    if (lanStartedActivities.decrementAndGet() <= 0) {
                        lanStartedActivities.set(0)
                        setLanMulticastHeld(false)
                    }
                }
                override fun onActivityCreated(a: android.app.Activity, b: android.os.Bundle?) {}
                override fun onActivityResumed(a: android.app.Activity) {}
                override fun onActivityPaused(a: android.app.Activity) {}
                override fun onActivitySaveInstanceState(a: android.app.Activity, b: android.os.Bundle) {}
                override fun onActivityDestroyed(a: android.app.Activity) {}
            }
        )
        Thread({
            while (isRunning) {
                var sock: java.net.DatagramSocket? = null
                try {
                    sock = java.net.DatagramSocket(null).apply {
                        reuseAddress = true; broadcast = true; bind(InetSocketAddress(LAN_CRUD_PORT))
                    }
                    val buf = ByteArray(1500)
                    val dp = java.net.DatagramPacket(buf, buf.size)
                    while (isRunning && !sock.isClosed) {
                        sock.receive(dp)
                        val len = dp.length
                        if (len <= 7 || buf[0] != 0x54.toByte() || buf[1] != 0x42.toByte()) continue
                        val cmd = buf[2].toInt() and 0xFF
                        val senderId = ((buf[3].toInt() and 0xFF) shl 24) or ((buf[4].toInt() and 0xFF) shl 16) or
                            ((buf[5].toInt() and 0xFF) shl 8) or (buf[6].toInt() and 0xFF)
                        if (senderId == myDeviceId) continue
                        dp.address?.let { lanPeerAddrs[senderId] = it }
                        val payloadStr = String(buf, 7, len - 7, Charsets.UTF_8)
                        org.danphe.nativepro.layout.TitanListAdapter.onTitanCrudFrame(cmd, payloadStr, applySisoStrings = false)
                        if (!seenDevices.contains(senderId)) {
                            seenDevices.add(senderId)
                            txExecutor.execute { try { org.danphe.nativepro.drivers.TitanDeviceManager.getDeviceInfo(appCtx) } catch (_: Throwable) {} }
                        }
                    }
                } catch (_: Throwable) {
                    try { Thread.sleep(1500L) } catch (_: Throwable) { break }
                } finally {
                    try { sock?.close() } catch (_: Throwable) {}
                }
            }
        }, "TitanLanCrudRx").apply { isDaemon = true; start() }
        txExecutor.execute {
            try { Thread.sleep(600L); org.danphe.nativepro.drivers.TitanDeviceManager.getDeviceInfo(appCtx) } catch (_: Throwable) {}
        }
    }

    private const val CACHE_LAYOUT_FILE = "cached_hotpatch_layout.bin"
    private const val CACHE_META_FILE = "cached_hotpatch_meta.bin"
    private const val CACHE_VER_FILE = "cached_hotpatch_version.txt"

    private fun currentApkVersionCode(context: android.content.Context): Long = try {
        val pi = context.packageManager.getPackageInfo(context.packageName, 0)
        if (android.os.Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
    } catch (_: Exception) { -1L }

    fun loadCachedBundle(context: android.content.Context): Array<ByteArray>? {
        return try {
            if (java.io.File(context.filesDir, "active_app.dolp").exists()) return null
            val lf = java.io.File(context.filesDir, CACHE_LAYOUT_FILE)
            val mf = java.io.File(context.filesDir, CACHE_META_FILE)
            val vf = java.io.File(context.filesDir, CACHE_VER_FILE)
            val curVer = currentApkVersionCode(context)
            val savedVer = if (vf.exists()) vf.readText().trim().toLongOrNull() ?: -2L else -2L
            val apkUpdated = try { context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime } catch (_: Exception) { 0L }
            // New APK install/update always wins: wipe stale hotpatch cache so fresh bundled app.dolp boots.
            if (curVer > 0L && savedVer != curVer) {
                if (lf.exists()) lf.delete()
                if (mf.exists()) mf.delete()
                if (vf.exists()) vf.delete()
                return null
            }
            if (!lf.exists() || lf.length() < 24L) return null
            if (apkUpdated > 0L && lf.lastModified() < apkUpdated) return null
            arrayOf(lf.readBytes(), if (mf.exists()) mf.readBytes() else ByteArray(0))
        } catch (_: Exception) { null }
    }

    private fun saveCachedBundle(context: android.content.Context, layout: ByteArray, meta: ByteArray) {
        try {
            java.io.File(context.filesDir, CACHE_LAYOUT_FILE).writeBytes(layout)
            java.io.File(context.filesDir, CACHE_META_FILE).writeBytes(meta)
            val curVer = currentApkVersionCode(context)
            if (curVer > 0L) java.io.File(context.filesDir, CACHE_VER_FILE).writeText(curVer.toString())
        } catch (_: Exception) {}
    }

    fun startHotpatchClient(context: android.content.Context, viewFactory: ProViewFactory, port: Int = 9091) {
        if (isRunning) return
        isRunning = true
        val aid = android.provider.Settings.Secure.getString(context.contentResolver, android.provider.Settings.Secure.ANDROID_ID) ?: "android"
        myDeviceId = (aid.hashCode() and 0x7FFFFFFF).let { if (it == 0) 1 else it }
        wireSensorUpstream()
        startOfflineLanCrudMesh(context.applicationContext)

        clientThread = Thread {
            val hosts = TitanNetworkUtils.getHostIps(context)
            val targetPort = TitanNetworkUtils.getHotpatchPort(context, port)
            var hostIdx = 0
            while (isRunning) {
                val host = if (hosts.isNotEmpty()) hosts[hostIdx % hosts.size] else "127.0.0.1"
                try {
                    val socket = Socket()
                    socket.connect(InetSocketAddress(host, targetPort), 2000)
                    socket.tcpNoDelay = true
                    activeOut = socket.getOutputStream()
                    // Identify this appId ('I','D' + len + utf8) so another project's dev server never hijacks our UI
                    try {
                        val pkgBytes = context.packageName.toByteArray(Charsets.UTF_8)
                        if (pkgBytes.size in 1..250) {
                            val idPkt = ByteArray(3 + pkgBytes.size)
                            idPkt[0] = 0x49.toByte(); idPkt[1] = 0x44.toByte(); idPkt[2] = pkgBytes.size.toByte()
                            System.arraycopy(pkgBytes, 0, idPkt, 3, pkgBytes.size)
                            synchronized(activeOut!!) { activeOut!!.write(idPkt); activeOut!!.flush() }
                        }
                    } catch (_: Throwable) {}
                    flushCachedSensors()
                    try { org.danphe.nativepro.drivers.TitanDeviceManager.getDeviceInfo(context) } catch (_: Throwable) {}
                    Log.i("Hotpatch", "Connected to live Hotpatch Highway on $host:$targetPort")

                    val dis = DataInputStream(socket.getInputStream())
                    while (isRunning) {
                        val cmd = dis.readUnsignedByte()
                        when (cmd) {
                            OP_FULL_RELOAD -> {
                                val payloadLen = readIntLE(dis)
                                val layoutLen = readIntLE(dis)
                                val metaLen = (payloadLen - 4 - layoutLen).coerceAtLeast(0)

                                if (layoutLen !in 24..2_000_000 || metaLen !in 0..5_000_000) {
                                    Log.e("Hotpatch", "Invalid FULL_RELOAD frame sizes: layout=$layoutLen, meta=$metaLen")
                                    break
                                }

                                val layoutBytes = ByteArray(layoutLen)
                                dis.readFully(layoutBytes)

                                val metaBytes = ByteArray(metaLen)
                                if (metaLen > 0) {
                                    dis.readFully(metaBytes)
                                }

                                Log.i("Hotpatch", "Received FULL_RELOAD: layout=${layoutBytes.size}B, meta=${metaBytes.size}B")
                                // Dedupe: reconnects re-send the initial sync; rebuilding
                                // the identical bundle every reconnect makes the UI
                                // tear down/rebuild every few seconds. Skip if unchanged.
                                var h = layoutBytes.size * 31 + metaBytes.size
                                for (b in layoutBytes) h = h * 31 + b.toInt()
                                for (b in metaBytes) h = h * 31 + b.toInt()
                                if (h != lastReloadHash) {
                                    lastReloadHash = h
                                    saveCachedBundle(context, layoutBytes, metaBytes)
                                    mainHandler.post {
                                        try {
                                            onReloadRequested?.invoke(layoutBytes, metaBytes)
                                        } catch (t: Throwable) {
                                            Log.e("Hotpatch", "Reload UI error: ${t.message}", t)
                                        }
                                    }
                                }
                            }
                            OP_PATCH_COMPONENT -> {
                                readIntLE(dis) // payload length (26 bytes)
                                val compIndex = readShortLE(dis)
                                val headerBytes = ByteArray(24)
                                dis.readFully(headerBytes)
                                val newHeader = ComponentHeader24.decode(headerBytes)

                                val targetView = activeViewsByIndex.get(compIndex) ?: activeViewsByReg.get(newHeader.regAddress)
                                if (targetView != null) {
                                    mainHandler.post {
                                        try {
                                            viewFactory.applyGeometryToExisting(targetView, newHeader)
                                            viewFactory.applyStylingToExisting(targetView, newHeader)
                                            targetView.requestLayout()
                                        } catch (e: Throwable) {
                                            Log.e("Hotpatch", "Error applying component patch #$compIndex: ${e.message}")
                                        }
                                    }
                                }
                            }
                            OP_HOTPATCH_REGISTER -> {
                                val reg = dis.readUnsignedShort()
                                val headerBytes = ByteArray(24)
                                dis.readFully(headerBytes)
                                val newHeader = ComponentHeader24.decode(headerBytes)

                                val targetView = activeViewsByReg.get(reg)
                                if (targetView != null) {
                                    mainHandler.post {
                                        try {
                                            viewFactory.applyGeometryToExisting(targetView, newHeader)
                                            viewFactory.applyStylingToExisting(targetView, newHeader)
                                            targetView.requestLayout()
                                        } catch (e: Throwable) {
                                            Log.e("Hotpatch", "Error applying register patch 0x${Integer.toHexString(reg)}: ${e.message}")
                                        }
                                    }
                                }
                            }
                            0x53 -> { // 'S'
                                val second = dis.readUnsignedByte()
                                if (second == 0x49) { // 'I' -> Micro SISO Register Update
                                    val reg = dis.readUnsignedShort()
                                    val value = dis.readShort().toInt()
                                    if (isRxAllowedForRegister(reg)) TitanBus.onReceiveInt(reg, 0, value)
                                } else if (second == 0x4C) { // 'L' -> Slot-Aware SISO Update
                                    val reg = dis.readUnsignedShort()
                                    val slot = dis.readUnsignedByte()
                                    val value = dis.readShort().toInt()
                                    if (isRxAllowedForRegister(reg)) TitanBus.onReceiveInt(reg, slot, value)
                                } else if (second == 0x44) { // 'D' -> Device-Tagged 32-bit SISO
                                    val devId = dis.readInt()
                                    val reg = dis.readUnsignedShort()
                                    val slot = dis.readUnsignedByte()
                                    val value = dis.readInt()
                                    if (!seenDevices.contains(devId)) seenDevices.add(devId)
                                    if (devId != 0 && activeDeviceFilter == 0) activeDeviceFilter = devId
                                    if ((devId == 0 || activeDeviceFilter == devId) && isRxAllowedForRegister(reg)) {
                                        TitanBus.onReceiveInt(reg, slot, value)
                                    }
                                } else if (second == 0x54) { // 'T' -> Device-Tagged UTF-8 String SISO
                                    val devId = dis.readInt()
                                    val reg = dis.readUnsignedShort()
                                    val slot = dis.readUnsignedByte()
                                    val strLen = dis.readUnsignedShort()
                                    val strBytes = ByteArray(strLen)
                                    if (strLen > 0) dis.readFully(strBytes)
                                    if (!seenDevices.contains(devId)) seenDevices.add(devId)
                                    if (devId != 0 && activeDeviceFilter == 0) activeDeviceFilter = devId
                                    if ((devId == 0 || activeDeviceFilter == devId) && isRxAllowedForRegister(reg)) {
                                        TitanBus.onReceiveString(reg, slot, String(strBytes, Charsets.UTF_8))
                                    }
                                }
                            }
                            0x54 -> { // 'T' -> Official 24-byte 'TB' (0x5442) Titan-Bus Macro Frame
                                val second = dis.readUnsignedByte()
                                if (second == 0x42) { // 'B'
                                    val restHdr = ByteArray(22)
                                    dis.readFully(restHdr)
                                    val tbCmd = restHdr[1].toInt() and 0xFF
                                    val payLen = ((restHdr[10].toInt() and 0xFF) shl 24) or
                                        ((restHdr[11].toInt() and 0xFF) shl 16) or
                                        ((restHdr[12].toInt() and 0xFF) shl 8) or
                                        (restHdr[13].toInt() and 0xFF)
                                    if (payLen in 0..65536) {
                                        val payBuf = ByteArray(payLen)
                                        if (payLen > 0) dis.readFully(payBuf)
                                        if (tbCmd == 0x2A || tbCmd == 0x2C || tbCmd == 0x2D) {
                                            org.danphe.nativepro.layout.TitanListAdapter.onTitanCrudFrame(
                                                tbCmd,
                                                String(payBuf, Charsets.UTF_8)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    activeOut = null
                    socket.close()
                } catch (e: Throwable) {
                    Log.w("Hotpatch", "Socket loop closed ($host:$targetPort): ${e.message}")
                    activeOut = null
                    hostIdx++
                }
                try { Thread.sleep(2000) } catch (_: Exception) {}
            }
        }.apply {
            isDaemon = true
            name = "TitanHotpatchClient"
            start()
        }
    }

    private fun readIntLE(dis: DataInputStream): Int {
        val b0 = dis.readUnsignedByte()
        val b1 = dis.readUnsignedByte()
        val b2 = dis.readUnsignedByte()
        val b3 = dis.readUnsignedByte()
        return (b0 or (b1 shl 8) or (b2 shl 16) or (b3 shl 24))
    }

    private fun readShortLE(dis: DataInputStream): Int {
        val b0 = dis.readUnsignedByte()
        val b1 = dis.readUnsignedByte()
        return (b0 or (b1 shl 8))
    }

    fun stopHotpatchClient() {
        isRunning = false
        lanMeshStarted = false
        clientThread?.interrupt()
        clientThread = null
    }
}
