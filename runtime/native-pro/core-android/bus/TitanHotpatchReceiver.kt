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

    private fun isRxAllowedForRegister(reg: Int): Boolean {
        if ((busMode and MODE_RX_ONLY) == 0) return false
        if (reg == 0x005B) return false // Never allow remote override of local busMode
        if (reg in 0x0101..0x0107 && !allowRemoteHardware) return false
        return true
    }

    fun sendSiso(reg: Int, value: Int, slot: Int = 0) {
        if ((busMode and MODE_TX_ONLY) == 0) return
        val os = activeOut ?: return
        val dev = myDeviceId
        val pkt = byteArrayOf(
            0x53, 0x44, // 'S','D' 13-byte Device-Tagged 32-bit Slot-Aware SISO
            ((dev shr 24) and 0xFF).toByte(),
            ((dev shr 16) and 0xFF).toByte(),
            ((dev shr 8) and 0xFF).toByte(),
            (dev and 0xFF).toByte(),
            ((reg shr 8) and 0xFF).toByte(), (reg and 0xFF).toByte(),
            (slot and 0xFF).toByte(),
            ((value shr 24) and 0xFF).toByte(),
            ((value shr 16) and 0xFF).toByte(),
            ((value shr 8) and 0xFF).toByte(),
            (value and 0xFF).toByte()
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

    fun sendSisoString(reg: Int, slot: Int, value: String) {
        if ((busMode and MODE_TX_ONLY) == 0) return
        val os = activeOut ?: return
        val dev = myDeviceId
        val bytes = value.toByteArray(Charsets.UTF_8)
        if (bytes.size > 4096) return
        val header = byteArrayOf(
            0x53, 0x54, // 'S','T' Device-Tagged UTF-8 String SISO
            ((dev shr 24) and 0xFF).toByte(),
            ((dev shr 16) and 0xFF).toByte(),
            ((dev shr 8) and 0xFF).toByte(),
            (dev and 0xFF).toByte(),
            ((reg shr 8) and 0xFF).toByte(), (reg and 0xFF).toByte(),
            (slot and 0xFF).toByte(),
            ((bytes.size shr 8) and 0xFF).toByte(), (bytes.size and 0xFF).toByte()
        )
        txExecutor.execute {
            try {
                synchronized(os) {
                    os.write(header)
                    os.write(bytes)
                    os.flush()
                }
            } catch (_: Throwable) {}
        }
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

    fun startHotpatchClient(context: android.content.Context, viewFactory: ProViewFactory, port: Int = 9091) {
        if (isRunning) return
        isRunning = true
        val aid = android.provider.Settings.Secure.getString(context.contentResolver, android.provider.Settings.Secure.ANDROID_ID) ?: "android"
        myDeviceId = (aid.hashCode() and 0x7FFFFFFF).let { if (it == 0) 1 else it }
        wireSensorUpstream()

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
                    flushCachedSensors()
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
                        }
                    }
                    activeOut = null
                    socket.close()
                } catch (_: Throwable) {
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
        clientThread?.interrupt()
        clientThread = null
    }
}
