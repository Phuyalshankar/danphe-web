package org.danphe.nativepro.drivers

/**
 * ModbusRtuCodec.kt
 * Generic zero-dependency Modbus RTU CRC-16 frame encoder/decoder for USB-OTG RS-485 bridges.
 */
object ModbusRtuCodec {

    fun crc16(buf: ByteArray, len: Int = buf.size): Int {
        var crc = 0xFFFF
        for (i in 0 until len) {
            crc = crc xor (buf[i].toInt() and 0xFF)
            for (b in 0 until 8) {
                crc = if ((crc and 1) != 0) (crc ushr 1) xor 0xA001 else (crc ushr 1)
            }
        }
        return crc and 0xFFFF
    }

    fun buildReadHolding(slaveId: Int, startAddr: Int, count: Int, funcCode: Int = 0x03): ByteArray {
        val frame = ByteArray(8)
        frame[0] = (slaveId and 0xFF).toByte()
        frame[1] = (funcCode and 0xFF).toByte()
        frame[2] = ((startAddr ushr 8) and 0xFF).toByte()
        frame[3] = (startAddr and 0xFF).toByte()
        frame[4] = ((count ushr 8) and 0xFF).toByte()
        frame[5] = (count and 0xFF).toByte()
        val c = crc16(frame, 6)
        frame[6] = (c and 0xFF).toByte()
        frame[7] = ((c ushr 8) and 0xFF).toByte()
        return frame
    }

    fun buildWriteSingle(slaveId: Int, addr: Int, value: Int): ByteArray {
        val frame = ByteArray(8)
        frame[0] = (slaveId and 0xFF).toByte()
        frame[1] = 0x06
        frame[2] = ((addr ushr 8) and 0xFF).toByte()
        frame[3] = (addr and 0xFF).toByte()
        frame[4] = ((value ushr 8) and 0xFF).toByte()
        frame[5] = (value and 0xFF).toByte()
        val c = crc16(frame, 6)
        frame[6] = (c and 0xFF).toByte()
        frame[7] = ((c ushr 8) and 0xFF).toByte()
        return frame
    }

    fun parseReadResponse(buf: ByteArray, len: Int = buf.size): IntArray? {
        if (len < 7) return null
        val fc = buf[1].toInt() and 0xFF
        if (fc != 0x03 && fc != 0x04) return null
        val byteCount = buf[2].toInt() and 0xFF
        if (len < 3 + byteCount + 2 || byteCount % 2 != 0) return null
        val expectCrc = crc16(buf, 3 + byteCount)
        val actualCrc = (buf[3 + byteCount].toInt() and 0xFF) or ((buf[4 + byteCount].toInt() and 0xFF) shl 8)
        if (expectCrc != actualCrc) return null
        val regs = IntArray(byteCount / 2)
        for (i in regs.indices) {
            val hi = buf[3 + i * 2].toInt() and 0xFF
            val lo = buf[4 + i * 2].toInt() and 0xFF
            regs[i] = (hi shl 8) or lo
        }
        return regs
    }
}
