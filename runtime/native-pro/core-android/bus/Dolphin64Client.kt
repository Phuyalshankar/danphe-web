package org.danphe.nativepro.bus

import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket

/**
 * Dolphin64Client.kt
 * Authenticated Binary TCP Client for Danphe-Native Pro -> C++17 dolphin_server.exe
 *
 * Performs mandatory 32-byte .dolp64 CMD_AUTH (--tcp-token) handshake when `tcpToken` is set
 * and fails closed if authentication is rejected. Zero JSON, zero external libraries.
 */
class Dolphin64Client(
    private val host: String,
    private val port: Int,
    private val tcpToken: String = "",
    private val connectTimeoutMs: Int = 3000
) {
    private var sock: Socket? = null
    private var out: OutputStream? = null
    private var inp: InputStream? = null

    @Synchronized
    fun connect() {
        if (sock != null && sock!!.isConnected && !sock!!.isClosed) return
        val s = Socket()
        s.tcpNoDelay = true
        s.soTimeout = connectTimeoutMs
        s.connect(InetSocketAddress(host, port), connectTimeoutMs)
        sock = s
        out = s.getOutputStream()
        inp = s.getInputStream()

        if (tcpToken.isNotEmpty()) {
            val authPkt = Dolphin64Codec.encodeAuth(tcpToken)
            out!!.write(authPkt)
            out!!.flush()
            val rsp = readExact(Dolphin64Codec.PACKET_SIZE)
            val frame = Dolphin64Codec.decode(rsp)
            if (frame == null || frame.cmd != Dolphin64Codec.CMD_ACK) {
                close()
                throw SecurityException("Dolphin64 TCP_AUTH_FAILED")
            }
        }
    }

    @Synchronized
    fun writeInt(domain: Long, parent: Int, sub: Int, slot: Int, value: Long) {
        connect()
        out!!.write(Dolphin64Codec.encodeWriteInt(domain, parent, sub, slot, value))
        out!!.flush()
    }

    @Synchronized
    fun read(domain: Long, parent: Int, sub: Int = 0, slot: Int = 0): Dolphin64Codec.Frame? {
        connect()
        out!!.write(Dolphin64Codec.encodeRead(domain, parent, sub, slot))
        out!!.flush()
        return Dolphin64Codec.decode(readExact(Dolphin64Codec.PACKET_SIZE))
    }

    @Synchronized
    fun readSeriesToBus(domain: Long, parent: Int, sub: Int, count: Int, busReg: Int, busSlot: Int = 0): IntArray {
        val len = count.coerceIn(0, 256)
        val outArr = IntArray(len)
        for (i in 0 until len) {
            val frame = read(domain, parent, sub, i)
            outArr[i] = frame?.intValue?.toInt() ?: 0
        }
        TitanBus.txArray(busReg, busSlot, outArr, "Dolphin64")
        return outArr
    }

    @Synchronized
    fun close() {
        try { sock?.close() } catch (_: Throwable) {}
        sock = null
        out = null
        inp = null
    }

    private fun readExact(n: Int): ByteArray {
        val buf = ByteArray(n)
        var off = 0
        val stream = inp ?: throw IllegalStateException("Socket closed")
        while (off < n) {
            val r = stream.read(buf, off, n - off)
            if (r <= 0) throw IllegalStateException("Unexpected EOF during .dolp64 read")
            off += r
        }
        return buf
    }
}
