package org.danphe.nativepro.drivers

import android.util.Log
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * TcpMllpDriver.kt
 * Danphe-Native Pro
 *
 * Generic HL7 v2.x over MLLP (`0x0B ... 0x1C 0x0D`) TCP listener.
 * Receives vitals/observations from LAN patient monitors, answers with an HL7 ACK,
 * and writes a single summary string to the injected RX register.
 *
 * Product-neutral port of the pack's TCP MLLP listener:
 *  - no pack bus, address table or dev logger,
 *  - no QR-message rows and no live-mode gating (those are product UI),
 *  - the device-list register is injected (deviceReg = 0 disables it),
 *  - the pack's runtime pattern matcher is replaced by `sanitize()`,
 *  - every bus write is fault-isolated through SisoRingTracer.
 *
 * ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class TcpMllpDriver(
    private val port: Int = DEFAULT_PORT,
    private val rxReg: Int = RegSymbols.REG_TCP_MLLP_RX,
    private val deviceReg: Int = 0,
    private val bankName: String = "TcpMllpDriver"
) {
    companion object {
        private const val TAG = "TcpMllpDriver"
        const val DEFAULT_PORT = 2575
        const val MLLP_START: Int = 0x0B
        const val MLLP_END: Int = 0x1C
        const val MLLP_CR: Int = 0x0D
        private const val MAX_FRAME = 65536
    }

    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    private var clientPool: ExecutorService? = null

    @Volatile
    var boundPort: Int = 0
        private set

    private val activeMonitors = ConcurrentHashMap<String, String>()
    private val latestByDev = ConcurrentHashMap<String, String>()
    private val latestFieldsByDev = ConcurrentHashMap<String, Triple<String, String, Map<String, String>>>()

    @Volatile
    var selectedDevId: String = ""
        private set

    @Volatile
    var selectedDevName: String = ""
        private set

    /**
     * Bind the TCP port and start the accept thread.
     * Binds synchronously so `boundPort` is valid on return.
     */
    @Synchronized
    fun start() {
        if (running.getAndSet(true)) return
        val ss = try {
            ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(port))
            }
        } catch (t: Throwable) {
            running.set(false)
            log("bind_err=${t.message}")
            return
        }
        serverSocket = ss
        boundPort = ss.localPort
        clientPool = Executors.newCachedThreadPool { r ->
            Thread(r, "TcpMllpClient").apply { isDaemon = true }
        }
        acceptThread = Thread({ acceptLoop(ss) }, "TcpMllpAccept").apply {
            isDaemon = true
            start()
        }
        log("listening port=$boundPort")
    }

    /** Pack-compatible alias. */
    fun attach() = start()

    @Synchronized
    fun stop() {
        running.set(false)
        try { serverSocket?.close() } catch (_: Throwable) {}
        serverSocket = null
        try { clientPool?.shutdownNow() } catch (_: Throwable) {}
        clientPool = null
        acceptThread = null
        log("stopped")
    }

    fun isRunning(): Boolean = running.get()

    fun hasDevice(devId: String, devName: String = ""): Boolean {
        if (latestFieldsByDev.containsKey(devId) || activeMonitors.containsKey(devId)) return true
        val clean = devName.trim()
        return clean.isNotEmpty() && latestFieldsByDev.values.any { it.first.equals(clean, ignoreCase = true) }
    }

    fun selectDevice(devId: String, devName: String = "") {
        selectedDevId = devId
        selectedDevName = devName
        if (devId.isEmpty() && devName.isEmpty()) return
        val cleanName = devName.trim()
        val matched = latestByDev[devId]
            ?: if (cleanName.isNotEmpty()) latestByDev.values.firstOrNull { it.startsWith("$cleanName|") } else null
        val fieldsEntry = latestFieldsByDev[devId]
            ?: if (cleanName.isNotEmpty()) latestFieldsByDev.values.firstOrNull { it.first.equals(cleanName, ignoreCase = true) } else null
        log("select devId=$devId name=$cleanName hit=${fieldsEntry != null}")
        if (!matched.isNullOrEmpty()) emitString(rxReg, 0, matched)
    }

    fun publishConnectedToBus() {
        for (entry in activeMonitors.values) emitString(deviceReg, 0, entry)
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (running.get()) {
            val sock = try { ss.accept() } catch (_: Throwable) { break }
            val pool = clientPool
            if (pool == null) {
                try { sock.close() } catch (_: Throwable) {}
                break
            }
            try {
                pool.execute { handleClient(sock) }
            } catch (_: Throwable) {
                try { sock.close() } catch (_: Throwable) {}
            }
        }
    }

    private fun handleClient(sock: Socket) {
        val remoteIp = sock.inetAddress?.hostAddress ?: "0.0.0.0"
        log("client_connected ip=$remoteIp")
        try {
            sock.soTimeout = 60_000
            val inp: InputStream = sock.getInputStream()
            val out: OutputStream = sock.getOutputStream()
            val frameBuf = ByteArrayOutputStream(2048)
            var inFrame = false
            var prevByte = -1

            while (running.get()) {
                val b = inp.read()
                if (b < 0) break
                if (b == MLLP_START) {
                    frameBuf.reset()
                    inFrame = true
                    prevByte = -1
                    continue
                }
                if (inFrame) {
                    if (prevByte == MLLP_END && b == MLLP_CR) {
                        val rawBytes = frameBuf.toByteArray()
                        val msgLen = if (rawBytes.isNotEmpty() && rawBytes[rawBytes.size - 1] == MLLP_END.toByte()) {
                            rawBytes.size - 1
                        } else {
                            rawBytes.size
                        }
                        val hl7 = String(rawBytes, 0, msgLen, Charsets.UTF_8)
                        processHl7Message(remoteIp, hl7, out)
                        frameBuf.reset()
                        inFrame = false
                        prevByte = -1
                    } else {
                        if (frameBuf.size() < MAX_FRAME) frameBuf.write(b)
                        prevByte = b
                    }
                }
            }
        } catch (_: Throwable) {
        } finally {
            try { sock.close() } catch (_: Throwable) {}
            log("client_closed ip=$remoteIp")
        }
    }

    private fun processHl7Message(remoteIp: String, hl7: String, out: OutputStream) {
        val segments = hl7.split('\r', '\n').filter { it.isNotBlank() }
        if (segments.isEmpty()) return

        var msgCtrlId = "1"
        var senderName = "Patient Monitor"
        var bed = ""
        val vitals = LinkedHashMap<String, String>()

        for (seg in segments) {
            val fields = seg.split('|')
            when (fields.getOrNull(0)) {
                "MSH" -> {
                    val app = fields.getOrNull(2)?.trim().orEmpty()
                    if (app.isNotEmpty()) senderName = app
                    val cid = fields.getOrNull(9)?.trim().orEmpty()
                    if (cid.isNotEmpty()) msgCtrlId = cid
                }
                "PV1" -> {
                    val loc = fields.getOrNull(3)?.trim().orEmpty()
                    if (loc.isNotEmpty()) bed = loc.replace('^', ' ').trim()
                }
                "OBX" -> {
                    val code = fields.getOrNull(3)?.uppercase(Locale.US).orEmpty()
                    val valStr = fields.getOrNull(5)?.trim().orEmpty()
                    val unit = fields.getOrNull(6)?.trim().orEmpty()
                    if (valStr.isNotEmpty()) {
                        val key = when {
                            code.contains("HEART_RATE") || code.contains("PULSE") || code == "HR" -> "HR"
                            code.contains("SAT_O2") || code.contains("SPO2") -> "SpO2"
                            code.contains("NONINV_SYS") || code.contains("SYS") -> "SYS"
                            code.contains("NONINV_DIA") || code.contains("DIA") -> "DIA"
                            code.contains("TEMP") -> "TEMP"
                            code.contains("RESP") -> "RR"
                            else -> code.substringBefore('^').take(12)
                        }
                        if (key.isNotEmpty()) vitals[key] = if (unit.isNotEmpty()) "$valStr $unit" else valStr
                    }
                }
            }
        }

        val keySuffix = sanitize(bed.ifEmpty { senderName })
        val devId = "tcp_${sanitize(remoteIp)}_$keySuffix"
        val label = if (bed.isNotEmpty()) "$senderName ($bed)" else senderName
        val entry = "dev:$devId|$label|$remoteIp|HL7"
        if (activeMonitors.put(devId, entry) != entry) {
            emitString(deviceReg, 0, entry)
        }

        val summary = buildString {
            append(label)
            append("|ip=").append(remoteIp)
            for ((k, v) in vitals) {
                append("|").append(k).append("=").append(v)
            }
        }
        log("rx $summary")
        latestByDev[devId] = summary
        latestFieldsByDev[devId] = Triple(label, remoteIp, LinkedHashMap(vitals))
        val isSelected = (selectedDevId.isNotEmpty() && selectedDevId == devId) ||
            (selectedDevName.isNotEmpty() && label.equals(selectedDevName, ignoreCase = true))
        if (isSelected) {
            emitString(rxReg, 0, summary)
        }

        // Standard HL7 ACK wrapped in MLLP <0x0B> ... <0x1C><0x0D>
        val ts = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).format(Date())
        val ack = "MSH|^~\\&|DANPHE|CLINIC|||$ts||ACK|ACK$msgCtrlId|P|2.5.1\rMSA|AA|$msgCtrlId\r"
        val ackBytes = ack.toByteArray(Charsets.UTF_8)
        val framed = ByteArray(ackBytes.size + 3)
        framed[0] = MLLP_START.toByte()
        System.arraycopy(ackBytes, 0, framed, 1, ackBytes.size)
        framed[framed.size - 2] = MLLP_END.toByte()
        framed[framed.size - 1] = MLLP_CR.toByte()
        try {
            out.write(framed)
            out.flush()
        } catch (_: Throwable) {}
    }

    /**
     * Replace every non-alphanumeric character with '_' without a regex.
     */
    private fun sanitize(input: String): String {
        val sb = StringBuilder(input.length)
        for (c in input) {
            if ((c in 'A'..'Z') || (c in 'a'..'z') || (c in '0'..'9')) sb.append(c)
            else sb.append('_')
        }
        return sb.toString()
    }

    private fun emitString(reg: Int, slot: Int, value: String) {
        if (reg == 0 || value.isEmpty()) return
        try {
            TitanBus.txString(reg, slot, value, bankName)
        } catch (e: Throwable) {
            SisoRingTracer.logBankError(bankName, reg, slot, e)
        }
    }

    private fun log(msg: String) {
        SisoRingTracer.record("MLLP", 0, 0, msg.take(48), bankName)
        try {
            Log.d(TAG, msg)
        } catch (_: Throwable) {
            System.err.println(msg)
        }
    }
}
