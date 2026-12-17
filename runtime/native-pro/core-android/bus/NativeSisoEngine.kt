package org.danphe.nativepro.bus

import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.drivers.TitanRelayDriver
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * NativeSisoEngine.kt
 * Danphe-Native Pro
 *
 * Direct Memory SISO (Stream-In Stream-Out) Engine.
 * STRICT ZERO JSON POLICY: Binary packet parser & live outbound TX dispatcher.
 */
object DualBusType {
    const val UI = 0x01
    const val DATA = 0x02
    const val MEDIA = 0x03
}

object NativeSisoEngine {
    private const val OPCODE_WRITE_INT = 0x01
    private const val OPCODE_WRITE_STRING = 0x02
    private const val OPCODE_WRITE_BUFFER = 0x03

    @Volatile var onOutboundInt: ((bus: Int, reg: Int, slot: Int, value: Int, packet: ByteArray) -> Unit)? = null
    @Volatile var onOutboundString: ((bus: Int, reg: Int, slot: Int, text: String, packet: ByteArray) -> Unit)? = null
    private val sisoExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

    /**
     * Dispatch an integer value into the binary SISO pipeline and live transports.
     */
    fun dispatchInt(bus: Int, reg: Int, slot: Int, value: Int) {
        val buffer = ByteBuffer.allocate(11).order(ByteOrder.BIG_ENDIAN)
        buffer.put(bus.toByte())
        buffer.put(OPCODE_WRITE_INT.toByte())
        buffer.putShort(reg.toShort())
        buffer.put(slot.toByte())
        buffer.putShort(4.toShort())
        buffer.putInt(value)
        val packet = buffer.array()

        try { onOutboundInt?.invoke(bus, reg, slot, value, packet) } catch (_: Throwable) {}
        try {
            if (slot == 0) TitanRelayDriver.broadcastActive(reg, value)
            else TitanRelayDriver.broadcastActiveSlot(reg, slot, value)
        } catch (_: Throwable) {}
        try {
            if (TitanCppDiskBridge.isAvailable()) {
                sisoExecutor.execute {
                    try {
                        TitanCppDiskBridge.safePushSisoInt(reg, slot, value)
                        TitanCppDiskBridge.nativeUnifiedBusTxInt(reg, slot, value)
                    } catch (_: Throwable) {}
                }
            }
        } catch (_: Throwable) {}
    }

    /**
     * Dispatch a string into the binary SISO pipeline (Zero JSON).
     */
    fun dispatchString(bus: Int, reg: Int, slot: Int, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        val buffer = ByteBuffer.allocate(7 + bytes.size).order(ByteOrder.BIG_ENDIAN)
        buffer.put(bus.toByte())
        buffer.put(OPCODE_WRITE_STRING.toByte())
        buffer.putShort(reg.toShort())
        buffer.put(slot.toByte())
        buffer.putShort(bytes.size.toShort())
        buffer.put(bytes)
        val packet = buffer.array()

        try { onOutboundString?.invoke(bus, reg, slot, text, packet) } catch (_: Throwable) {}
        try { TitanHotpatchReceiver.sendSisoString(reg, slot, text) } catch (_: Throwable) {}
    }

    /**
     * Ingest an incoming binary packet from JS/Native ring-buffer and route to TitanBus.
     */
    fun ingestPacket(buffer: ByteBuffer) {
        buffer.order(ByteOrder.BIG_ENDIAN)
        if (buffer.remaining() < 7) return

        val bus = buffer.get().toInt() and 0xFF
        val opcode = buffer.get().toInt() and 0xFF
        val reg = buffer.short.toInt() and 0xFFFF
        val slot = buffer.get().toInt() and 0xFF
        val payloadLen = buffer.short.toInt() and 0xFFFF
        if (bus == 0) return

        when (opcode) {
            OPCODE_WRITE_INT -> {
                if (buffer.remaining() >= 4) {
                    val value = buffer.int
                    TitanBus.onReceiveInt(reg, slot, value)
                }
            }
            OPCODE_WRITE_STRING -> {
                if (buffer.remaining() >= payloadLen) {
                    val bytes = ByteArray(payloadLen)
                    buffer.get(bytes)
                    val str = String(bytes, Charsets.UTF_8)
                    TitanBus.onReceiveString(reg, slot, str)
                }
            }
            OPCODE_WRITE_BUFFER -> {
                if (buffer.remaining() >= payloadLen) {
                    val slice = buffer.slice()
                    slice.limit(payloadLen)
                    TitanBus.onReceiveBuffer(reg, slot, slice)
                }
            }
        }
    }
}
