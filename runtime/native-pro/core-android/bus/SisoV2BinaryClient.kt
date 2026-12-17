package org.danphe.nativepro.bus

import android.content.Context
import android.util.Log
import java.io.DataInputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * SisoV2BinaryClient.kt
 * Pure-SISO binary TCP client speaking the exact 16-byte LE 'S','X' SISO-RPC
 * wire contract of `dolphin_server_v2` (:19105) without HTTP, JSON, or Regex.
 *
 * Supports AUTH_CTRL (0x0200), DB_CTRL (0x0800), ACTION_CTRL (0x0700),
 * RX_SUB_CTRL (0x0712), coalesced TX_STREAM (0x0710), reliable TX_CMD (0x0711 -> ACK 0x0703),
 * and 6-byte Micro-SISO ('S','I') sensor/actuator telemetry.
 */
object SisoV2BinaryClient {
    private const val TAG = "SisoV2Binary"
    const val HDR_BYTES = 16
    const val AUTH_CTRL = 0x0200
    const val AUTH_CLAIMS = 0x0201
    const val TX_STREAM_CTRL = 0x0710
    const val TX_CMD_CTRL = 0x0711
    const val RX_SUB_CTRL = 0x0712
    const val RX_REPLAY_RING = 0x0713
    const val ACTION_CTRL = 0x0700
    const val ACTION_ACK = 0x0703
    const val DB_CTRL = 0x0800
    const val DB_RESULT = 0x0805

    const val DB_OP_FIND: Byte = 0x01
    const val DB_OP_PUT: Byte = 0x03
    const val DB_OP_PATCH: Byte = 0x04
    const val DB_OP_DEL: Byte = 0x05

    data class RpcReply(val reg: Int, val flags: Int, val status: Int, val body: ByteArray)
    data class RxDelta(val seq: Int, val entityReg: Int, val recordId: Int, val op: Int)

    private val reqSeq = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, CompletableFuture<RpcReply>>()
    private val rxListeners = CopyOnWriteArrayList<(RxDelta) -> Unit>()
    private val cmdListeners = CopyOnWriteArrayList<(Int, ByteArray) -> Unit>()
    private val lock = Any()

    @Volatile private var socket: Socket? = null
    @Volatile private var outStream: OutputStream? = null
    @Volatile private var authedToken: String = ""
    @Volatile private var reading = false

    fun addRxListener(fn: (RxDelta) -> Unit) { rxListeners.add(fn) }
    fun addCmdListener(fn: (Int, ByteArray) -> Unit) { cmdListeners.add(fn) }

    fun encodeHeader(reqId: Int, reg: Int, flags: Int, status: Int, bodyLen: Int): ByteArray =
        ByteBuffer.allocate(HDR_BYTES).order(ByteOrder.LITTLE_ENDIAN).apply {
            put('S'.code.toByte()); put('X'.code.toByte())
            putInt(reqId); putShort((reg and 0xFFFF).toShort())
            put((flags and 0xFF).toByte()); put(0.toByte())
            putShort((status and 0xFFFF).toShort()); putInt(bodyLen)
        }.array()

    fun fnv1a32(text: String): Int {
        var h = 0x811C9DC5.toInt()
        for (b in text.toByteArray(Charsets.UTF_8)) {
            h = h xor (b.toInt() and 0xFF)
            h *= 0x01000193
        }
        return h
    }

    fun deterministicEntityReg(entityName: String): Int {
        val span = 0x6FFF - 0x1000 + 1
        return 0x1000 + ((fnv1a32(entityName).toLong() and 0xFFFFFFFFL) % span).toInt()
    }

    private fun resolveHost(context: Context, hostOverride: String?): String {
        if (!hostOverride.isNullOrBlank()) return hostOverride
        try {
            val base = context.assets.open("api_base.txt").bufferedReader().use { it.readText().trim() }
            if (base.contains("://")) return base.substringAfter("://").substringBefore("/").substringBefore(":")
        } catch (_: Throwable) {}
        return TitanNetworkUtils.getHostIps(context).firstOrNull() ?: "127.0.0.1"
    }

    fun connect(host: String, port: Int, connectTimeoutMs: Int = 800): Boolean {
        val s = socket
        if (s != null && s.isConnected && !s.isClosed && outStream != null) return true
        synchronized(lock) {
            val sa = socket
            if (sa != null && sa.isConnected && !sa.isClosed && outStream != null) return true
            return try {
                val ns = Socket()
                ns.tcpNoDelay = true
                ns.connect(InetSocketAddress(host, port), connectTimeoutMs)
                socket = ns
                outStream = ns.getOutputStream()
                authedToken = ""
                startReaderLocked(ns)
                Log.i(TAG, "Connected V2 Binary TCP -> $host:$port")
                true
            } catch (t: Throwable) {
                Log.w(TAG, "V2 Binary TCP connect failed ($host:$port): ${t.message}")
                false
            }
        }
    }

    private fun startReaderLocked(ns: Socket) {
        if (reading) return
        reading = true
        Thread({
            try {
                val dis = DataInputStream(ns.getInputStream())
                while (!ns.isClosed) {
                    val b0 = dis.readUnsignedByte()
                    if (b0 != 'S'.code) continue
                    val b1 = dis.readUnsignedByte()
                    if (b1 == 'I'.code) {
                        val b4 = ByteArray(4); dis.readFully(b4)
                        val busReg = ((b4[0].toInt() and 0xFF) shl 8) or (b4[1].toInt() and 0xFF)
                        val v = (b4[2].toInt() and 0xFF) or ((b4[3].toInt() and 0xFF) shl 8)
                        TitanBus.onReceiveInt(busReg, 0, v)
                        continue
                    }
                    if (b1 != 'X'.code) continue
                    val hdr = ByteArray(14); dis.readFully(hdr)
                    val bb = ByteBuffer.wrap(hdr).order(ByteOrder.LITTLE_ENDIAN)
                    val reqId = bb.int
                    val reg = bb.short.toInt() and 0xFFFF
                    val flags = bb.get().toInt() and 0xFF
                    bb.get() // reserved
                    val status = bb.short.toInt() and 0xFFFF
                    val bodyLen = bb.int
                    if (bodyLen < 0 || bodyLen > 4 * 1024 * 1024) break
                    val body = ByteArray(bodyLen)
                    if (bodyLen > 0) dis.readFully(body)

                    if (reg == TX_STREAM_CTRL && body.size >= 20) {
                        val db = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN)
                        db.int; val seq = db.int; val eReg = db.int; val recId = db.int; val op = db.int
                        val delta = RxDelta(seq, eReg, recId, op)
                        TitanBus.tx(RX_REPLAY_RING, 0, seq)
                        if (eReg > 0) TitanBus.tx(eReg, 0, seq)
                        rxListeners.forEach { it(delta) }
                    } else if (reg == TX_CMD_CTRL) {
                        sendRaw(reqId, ACTION_ACK, 0, ByteArray(0))
                        cmdListeners.forEach { it(reqId, body) }
                    } else {
                        pending.remove(reqId)?.complete(RpcReply(reg, flags, status, body))
                    }
                }
            } catch (_: Throwable) {
            } finally {
                close()
            }
        }, "SisoV2BinaryReader").apply { isDaemon = true; start() }
    }

    private fun sendRaw(reqId: Int, reg: Int, flags: Int, body: ByteArray): Boolean {
        val os = outStream ?: return false
        val hdr = encodeHeader(reqId, reg, flags, 0, body.size)
        return try {
            synchronized(os) {
                os.write(hdr)
                if (body.isNotEmpty()) os.write(body)
                os.flush()
            }
            true
        } catch (_: Throwable) {
            close(); false
        }
    }

    fun request(host: String, port: Int, reg: Int, body: ByteArray, timeoutMs: Long = 3500L): RpcReply? {
        if (!connect(host, port)) return null
        val rid = reqSeq.getAndIncrement()
        val fut = CompletableFuture<RpcReply>()
        pending[rid] = fut
        if (!sendRaw(rid, reg, 0, body)) {
            pending.remove(rid)
            return null
        }
        return try {
            fut.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: Throwable) {
            pending.remove(rid)
            null
        }
    }

    fun authenticate(context: Context, token: String, hostOverride: String? = null): Boolean {
        val host = resolveHost(context, hostOverride)
        val port = TitanSisoTcpClient.resolveTcpPort(context)
        if (!connect(host, port)) return false
        if (authedToken == token && token.isNotEmpty()) return true
        val rep = request(host, port, AUTH_CTRL, token.toByteArray(Charsets.UTF_8)) ?: return false
        val ok = (rep.reg == AUTH_CLAIMS && rep.status == 0)
        if (ok) authedToken = token
        return ok
    }

    fun subscribeRx(context: Context, token: String, tenantSlug: String, entityReg: Int = 0, lastSeq: Int = 0, hostOverride: String? = null): Boolean {
        if (!authenticate(context, token, hostOverride)) return false
        val host = resolveHost(context, hostOverride)
        val port = TitanSisoTcpClient.resolveTcpPort(context)
        val body = ByteBuffer.allocate(10).order(ByteOrder.LITTLE_ENDIAN).apply {
            putInt(fnv1a32(tenantSlug.lowercase()))
            putShort((entityReg and 0xFFFF).toShort())
            putInt(lastSeq)
        }.array()
        val rep = request(host, port, RX_SUB_CTRL, body) ?: return false
        return rep.status == 0
    }

    fun sendMicroSi(context: Context, bus: Int, regLo: Int, value16: Int, hostOverride: String? = null): Boolean {
        val host = resolveHost(context, hostOverride)
        val port = TitanSisoTcpClient.resolveTcpPort(context)
        if (!connect(host, port)) return false
        val os = outStream ?: return false
        val frame = byteArrayOf('S'.code.toByte(), 'I'.code.toByte(), (bus and 0xFF).toByte(), (regLo and 0xFF).toByte(), (value16 and 0xFF).toByte(), ((value16 shr 8) and 0xFF).toByte())
        return try { synchronized(os) { os.write(frame); os.flush() }; true } catch (_: Throwable) { close(); false }
    }

    fun close() {
        synchronized(lock) {
            reading = false
            authedToken = ""
            outStream = null
            try { socket?.close() } catch (_: Throwable) {}
            socket = null
            for ((k, f) in pending) {
                f.completeExceptionally(IllegalStateException("V2 TCP disconnected"))
                pending.remove(k)
            }
        }
    }
}
