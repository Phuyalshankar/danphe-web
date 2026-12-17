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
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * TitanSisoTcpClient.kt
 * Multiplexed Binary TCP SISO Client for Danphe-Native Pro -> dolphin_server.exe (:9092).
 *
 * Speaks 'S','X' SISO1 frames directly over one persistent socket without HTTP or JSON:
 *   Frame: ['S'(1), 'X'(1), reqId(4B LE), flags(1: 0=REQ, 1=RSP, 2=PUSH), len(4B LE), utf8Payload]
 */
object TitanSisoTcpClient {
    private const val TAG = "TitanSisoTcp"
    private const val DEFAULT_TCP_PORT = 19105

    private val nextReqId = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, CompletableFuture<TitanSisoWire.SisoResponse>>()
    private val lock = Any()

    @Volatile private var sock: Socket? = null
    @Volatile private var outStream: OutputStream? = null
    @Volatile private var connectedHost: String? = null
    @Volatile private var connectedPort: Int = DEFAULT_TCP_PORT
    @Volatile private var readerStarted = false
    @Volatile private var lastUnreachableAtMs = 0L
    private const val PROBE_COOLDOWN_MS = 20_000L

    fun resolveTcpPort(context: Context): Int {
        try {
            val raw = context.assets.open("siso_tcp_port.txt").bufferedReader().use { it.readText().trim() }
            raw.toIntOrNull()?.let { if (it in 1..65535) return it }
        } catch (_: Throwable) {}
        return DEFAULT_TCP_PORT
    }

    private fun candidateHosts(context: Context, primaryHost: String?): List<String> {
        val list = LinkedHashSet<String>()
        if (!primaryHost.isNullOrBlank() && primaryHost != "127.0.0.1") list.add(primaryHost)
        try {
            val apiBase = context.assets.open("api_base.txt").bufferedReader().use { it.readText().trim() }
            if (apiBase.contains("://")) {
                val h = apiBase.substringAfter("://").substringBefore("/").substringBefore(":")
                if (h.isNotBlank() && h != "127.0.0.1") list.add(h)
            }
        } catch (_: Throwable) {}
        for (h in TitanNetworkUtils.getHostIps(context)) {
            if (h.isNotBlank()) list.add(h)
        }
        return list.toList()
    }

    private fun ensureConnected(context: Context, primaryHost: String?, tcpPort: Int): OutputStream? {
        val existing = outStream
        val s = sock
        if (existing != null && s != null && s.isConnected && !s.isClosed) return existing
        val nowMs = android.os.SystemClock.elapsedRealtime()
        if (lastUnreachableAtMs > 0L && (nowMs - lastUnreachableAtMs) < PROBE_COOLDOWN_MS) return null

        synchronized(lock) {
            val again = outStream
            val sa = sock
            if (again != null && sa != null && sa.isConnected && !sa.isClosed) return again
            val insideNow = android.os.SystemClock.elapsedRealtime()
            if (lastUnreachableAtMs > 0L && (insideNow - lastUnreachableAtMs) < PROBE_COOLDOWN_MS) return null

            val hosts = candidateHosts(context, primaryHost)
            for (h in hosts) {
                try {
                    val ns = Socket()
                    ns.tcpNoDelay = true
                    ns.soTimeout = 0
                    ns.connect(InetSocketAddress(h, tcpPort), 300)
                    sock = ns
                    outStream = ns.getOutputStream()
                    connectedHost = h
                    connectedPort = tcpPort
                    lastUnreachableAtMs = 0L
                    startReaderLocked(ns)
                    Log.i(TAG, "Connected SISO TCP bus -> $h:$tcpPort")
                    return outStream
                } catch (_: Throwable) {}
            }
            lastUnreachableAtMs = android.os.SystemClock.elapsedRealtime()
            return null
        }
    }

    private fun startReaderLocked(socket: Socket) {
        if (readerStarted) return
        readerStarted = true
        Thread({
            try {
                val dis = DataInputStream(socket.getInputStream())
                while (!socket.isClosed) {
                    val b0 = dis.readUnsignedByte()
                    if (b0 != 'S'.code) continue
                    val b1 = dis.readUnsignedByte()
                    if (b1 != 'X'.code) {
                        if (b1 == 'I'.code) {
                            val reg = dis.readUnsignedShort()
                            val value = dis.readShort().toInt()
                            TitanBus.onReceiveInt(reg, 0, value)
                        }
                        continue
                    }
                    val hdr = ByteArray(9)
                    dis.readFully(hdr)
                    val bb = ByteBuffer.wrap(hdr).order(ByteOrder.LITTLE_ENDIAN)
                    val reqId = bb.int
                    val flags = bb.get().toInt() and 0xFF
                    val pLen = bb.int
                    if (pLen < 0 || pLen > 2 * 1024 * 1024) break
                    val payloadBytes = ByteArray(pLen)
                    if (pLen > 0) dis.readFully(payloadBytes)
                    val payload = String(payloadBytes, Charsets.UTF_8)

                    if (flags == 2) {
                        for (line in payload.split('\n')) {
                            if (line.isNotBlank()) TitanSisoWire.ingestWireLine(line)
                        }
                    } else {
                        val decoded = TitanSisoWire.decodeResponse(payload)
                        pending.remove(reqId)?.complete(decoded)
                    }
                }
            } catch (_: Throwable) {
            } finally {
                closeSocket()
            }
        }, "TitanSisoTcpReader").apply {
            isDaemon = true
            start()
        }
    }

    private fun closeSocket() {
        synchronized(lock) {
            readerStarted = false
            outStream = null
            try { sock?.close() } catch (_: Throwable) {}
            sock = null
            for ((k, f) in pending) {
                f.completeExceptionally(IllegalStateException("SISO TCP disconnected"))
                pending.remove(k)
            }
        }
    }

    fun execute(
        context: Context,
        primaryHost: String?,
        method: String,
        path: String,
        tenant: String,
        token: String,
        sisoBody: String,
        timeoutMs: Long = 4500L
    ): TitanSisoWire.SisoResponse? {
        val port = resolveTcpPort(context)
        val os = ensureConnected(context, primaryHost, port) ?: return null
        val reqId = nextReqId.getAndIncrement()
        val future = CompletableFuture<TitanSisoWire.SisoResponse>()
        pending[reqId] = future

        val rpcText = TitanSisoWire.encodeRpcRequest(method, path, tenant, token, sisoBody)
        val payloadBytes = rpcText.toByteArray(Charsets.UTF_8)
        val hdr = ByteBuffer.allocate(11).order(ByteOrder.LITTLE_ENDIAN).apply {
            put('S'.code.toByte())
            put('X'.code.toByte())
            putInt(reqId)
            put(0.toByte())
            putInt(payloadBytes.size)
        }.array()

        return try {
            synchronized(os) {
                os.write(hdr)
                os.write(payloadBytes)
                os.flush()
            }
            future.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (t: Throwable) {
            pending.remove(reqId)
            Log.w(TAG, "TCP SISO fallback to HTTP for $method $path: ${t.message}")
            closeSocket()
            null
        }
    }
}
