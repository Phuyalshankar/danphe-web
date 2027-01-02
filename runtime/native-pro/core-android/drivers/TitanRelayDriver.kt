package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanNetworkUtils
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * TitanRelayDriver.kt
 * Danphe-Native Pro
 *
 * 100% Zero-JSON C++ TCP Relay Daemon Bridge Driver (Port 9092).
 * Operates on direct 6-byte Micro SISO Wire Protocol:
 * ['S', 'I', Reg_Hi, Reg_Lo, Val_Hi, Val_Lo]
 * Aligned 1-to-1 with 16_TITAN_SERVER_AND_MCU_REGISTERS.md.
 * ZERO JSON, ZERO 3rd-party dependencies.
 * STRICTLY <= 1200 LINES.
 */
class TitanRelayDriver(private val context: Context) {

    companion object {
        private const val TAG = "TitanRelayDriver"
        const val RELAY_PORT = 9092
        const val SISO_MAGIC_S: Byte = 0x53 // 'S'
        const val SISO_MAGIC_I: Byte = 0x49 // 'I'
        const val SISO_MAGIC_L: Byte = 0x4C // 'L' (7-byte slot-aware SISO)

        @Volatile private var shared: TitanRelayDriver? = null
        @Volatile private var activeInstance: TitanRelayDriver? = null
        private val txExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

        /**
         * Process-wide instance so MainActivity and TitanWakeService never open
         * two relay sockets for the same process. start() is idempotent.
         */
        fun obtain(context: Context): TitanRelayDriver = synchronized(this) {
            shared ?: TitanRelayDriver(context.applicationContext ?: context).also { shared = it }
        }

        private fun isLocalOnlyRegister(reg: Int): Boolean =
            reg == 0x000A || reg in 0x0500..0x058F || reg in 0x0399..0x039B || reg in 0x0740..0x075F || reg in 0x8000..0x8FFF

        fun broadcastActive(reg: Int, value: Int): Boolean {
            if (isLocalOnlyRegister(reg)) return false
            val inst = activeInstance ?: shared ?: return false
            if (inst.outputStream == null) return false
            txExecutor.execute { inst.sendSiso(reg, value) }
            return true
        }

        fun broadcastActiveSlot(reg: Int, slot: Int, value: Int): Boolean {
            if (isLocalOnlyRegister(reg)) return false
            val inst = activeInstance ?: shared ?: return false
            if (inst.outputStream == null) return false
            txExecutor.execute { inst.sendSisoSlot(reg, slot, value) }
            return true
        }
    }

    private var isRunning = false
    private var workerThread: Thread? = null
    private var currentSocket: Socket? = null
    private var outputStream: OutputStream? = null

    fun start() {
        if (isRunning) return
        isRunning = true
        activeInstance = this

        workerThread = Thread({
            val hostCandidates = TitanNetworkUtils.getHostIps(context)
            var hostIdx = 0

            while (isRunning) {
                val host = if (hostCandidates.isNotEmpty()) hostCandidates[hostIdx % hostCandidates.size] else "127.0.0.1"
                var socket: Socket? = null

                try {
                    socket = Socket()
                    socket.connect(InetSocketAddress(host, RELAY_PORT), 2000)
                    socket.tcpNoDelay = true
                    currentSocket = socket

                    val out = socket.getOutputStream()
                    outputStream = out
                    val inStream = socket.getInputStream()

                    TitanBus.tx(RegSymbols.RELAY_STATUS, 0, 1) // 1 = Connected
                    Log.i(TAG, "Connected to Titan C++ Relay Daemon on $host:$RELAY_PORT")

                    val headerBuf = ByteArray(6)
                    while (isRunning) {
                        var totalRead = 0
                        while (totalRead < 6 && isRunning) {
                            val r = inStream.read(headerBuf, totalRead, 6 - totalRead)
                            if (r <= 0) break
                            totalRead += r
                        }
                        if (totalRead < 6) break

                        // Verify 'SI' 6-byte Micro SISO magic header
                        if (headerBuf[0] == SISO_MAGIC_S && headerBuf[1] == SISO_MAGIC_I) {
                            val reg = ((headerBuf[2].toInt() and 0xFF) shl 8) or (headerBuf[3].toInt() and 0xFF)
                            val value = ((headerBuf[4].toInt() and 0xFF) shl 8) or (headerBuf[5].toInt() and 0xFF)

                            // Route directly into TitanBus register highway (block local UI & UDP-9093 media registers)
                            if (!isLocalOnlyRegister(reg)) {
                                TitanBus.onReceiveInt(reg, 0, value)
                            }
                        }
                    }
                } catch (_: Exception) {
                    hostIdx++
                } finally {
                    try {
                        socket?.close()
                    } catch (_: Exception) {}
                    currentSocket = null
                    outputStream = null
                    TitanBus.tx(RegSymbols.RELAY_STATUS, 0, 0) // 0 = Disconnected
                }

                if (isRunning) {
                    try {
                        Thread.sleep(3000) // Reconnect retry backoff
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }
        }, "TitanRelayWorker").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        isRunning = false
        if (activeInstance === this) activeInstance = null
        try {
            currentSocket?.close()
        } catch (_: Exception) {}
        try {
            workerThread?.interrupt()
        } catch (_: Exception) {}
        workerThread = null
        currentSocket = null
        outputStream = null
    }

    /**
     * Transmit 6-byte SISO packet to C++ Relay Daemon
     */
    fun sendSiso(reg: Int, value: Int) {
        val out = outputStream ?: return
        try {
            val buf = ByteArray(6)
            buf[0] = SISO_MAGIC_S
            buf[1] = SISO_MAGIC_I
            buf[2] = ((reg shr 8) and 0xFF).toByte()
            buf[3] = (reg and 0xFF).toByte()
            buf[4] = ((value shr 8) and 0xFF).toByte()
            buf[5] = (value and 0xFF).toByte()
            synchronized(out) {
                out.write(buf)
                out.flush()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error sending SISO packet to relay: ${e.message}")
        }
    }

    fun sendSisoSlot(reg: Int, slot: Int, value: Int) {
        val out = outputStream ?: return
        try {
            val buf = ByteArray(7)
            buf[0] = SISO_MAGIC_S
            buf[1] = SISO_MAGIC_L
            buf[2] = ((reg shr 8) and 0xFF).toByte()
            buf[3] = (reg and 0xFF).toByte()
            buf[4] = (slot and 0xFF).toByte()
            buf[5] = ((value shr 8) and 0xFF).toByte()
            buf[6] = (value and 0xFF).toByte()
            synchronized(out) {
                out.write(buf)
                out.flush()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error sending slot SISO packet to relay: ${e.message}")
        }
    }
}
