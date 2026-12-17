package org.danphe.nativepro.bus

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * SisoWireCodec.kt
 * Danphe-Native Pro
 *
 * Pure Big-Endian binary SISO encoder (Zero JSON, Zero Regex).
 * Bit-for-bit compatible with the JS/C++ wire protocol and with the
 * pack's `SisoPacketCodec`:
 *   - 6-byte micro SISO: ['S', 'I', Reg(2B), Value(2B)]
 *   - 11-byte framed int: [Bus, 0x01, Reg(2B), Slot(1B), Len=4(2B), Value(4B)]
 *   - 7+N framed string: [Bus, 0x02, Reg(2B), Slot(1B), Len(2B), UTF-8 bytes]
 *
 * Only encoding lives here; decoding is the driver's RX loop so a device
 * cannot inject a bus write without the caller seeing it.
 *
 * Strictly under 120 lines.
 */
object SisoWireCodec {
    const val BUS_UI = 0x01
    const val BUS_DATA = 0x02

    const val OPCODE_WRITE_INT = 0x01
    const val OPCODE_WRITE_STRING = 0x02
    const val OPCODE_WRITE_BUFFER = 0x03

    fun encodeMicroSiso(reg: Int, slot: Int, value: Int): ByteArray {
        val buf = ByteBuffer.allocate(6).order(ByteOrder.BIG_ENDIAN)
        buf.put('S'.code.toByte())
        buf.put('I'.code.toByte())
        buf.putShort((reg and 0xFFFF).toShort())
        buf.putShort((value and 0xFFFF).toShort())
        return buf.array()
    }

    fun encodeFramedInt(bus: Int, reg: Int, slot: Int, value: Int): ByteArray {
        val buf = ByteBuffer.allocate(11).order(ByteOrder.BIG_ENDIAN)
        buf.put((bus and 0xFF).toByte())
        buf.put(OPCODE_WRITE_INT.toByte())
        buf.putShort((reg and 0xFFFF).toShort())
        buf.put((slot and 0xFF).toByte())
        buf.putShort(4.toShort())
        buf.putInt(value)
        return buf.array()
    }

    fun encodeFramedString(bus: Int, reg: Int, slot: Int, text: String): ByteArray {
        val bytes = text.toByteArray(Charsets.UTF_8)
        val buf = ByteBuffer.allocate(7 + bytes.size).order(ByteOrder.BIG_ENDIAN)
        buf.put((bus and 0xFF).toByte())
        buf.put(OPCODE_WRITE_STRING.toByte())
        buf.putShort((reg and 0xFFFF).toShort())
        buf.put((slot and 0xFF).toByte())
        buf.putShort((bytes.size and 0xFFFF).toShort())
        buf.put(bytes)
        return buf.array()
    }
}
