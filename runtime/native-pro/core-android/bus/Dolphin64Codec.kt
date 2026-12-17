package org.danphe.nativepro.bus

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Dolphin64Codec.kt
 * Danphe-Native Pro <-> C++17 Dolphin-Server 32-byte .dolp64 Wire Codec
 *
 * Strictly Zero-JSON, Zero-Regex, Little-Endian 32-byte fixed frames:
 *   [0] cmd (1B) | [1] flags (1B) | [2..3] payloadLen (2B LE)
 *   [4..7] domain (4B LE) | [8..9] parent (2B LE) | [10] sub (1B) | [11] slot (1B)
 *   [12..31] payload (20B: int64 LE or UTF-8 text)
 */
object Dolphin64Codec {
    const val PACKET_SIZE = 32
    const val MAX_PAYLOAD = 20

    const val CMD_READ: Byte = 0x01
    const val CMD_WRITE: Byte = 0x02
    const val CMD_STREAM: Byte = 0x03
    const val CMD_PING: Byte = 0x04
    const val CMD_ACK: Byte = 0x05
    const val CMD_DELTA: Byte = 0x10
    const val CMD_AUTH: Byte = 0x11
    const val CMD_ERR: Byte = 0xFF.toByte()

    const val FLAG_SESSION = 0x01
    const val FLAG_CTRL = 0x02
    const val FLAG_ACK_REQ = 0x04
    const val FLAG_INT64 = 0x08

    data class Frame(
        val cmd: Byte,
        val flags: Int,
        val domain: Long,
        val parent: Int,
        val sub: Int,
        val slot: Int,
        val intValue: Long?,
        val textValue: String
    )

    fun encodeAuth(token: String): ByteArray {
        return encodeText(CMD_AUTH, FLAG_ACK_REQ, 0L, 0, 0, 0, token)
    }

    fun encodePing(): ByteArray {
        return encodeText(CMD_PING, FLAG_ACK_REQ, 0L, 0, 0, 0, "")
    }

    fun encodeRead(domain: Long, parent: Int, sub: Int = 0, slot: Int = 0): ByteArray {
        return encodeText(CMD_READ, FLAG_ACK_REQ, domain, parent, sub, slot, "")
    }

    fun encodeWriteInt(
        domain: Long,
        parent: Int,
        sub: Int,
        slot: Int,
        value: Long,
        flags: Int = 0
    ): ByteArray {
        val buf = ByteBuffer.allocate(PACKET_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        buf.put(CMD_WRITE)
        buf.put((flags or FLAG_INT64).toByte())
        buf.putShort(8.toShort())
        buf.putInt((domain and 0xFFFFFFFFL).toInt())
        buf.putShort((parent and 0xFFFF).toShort())
        buf.put((sub and 0xFF).toByte())
        buf.put((slot and 0xFF).toByte())
        buf.putLong(value)
        return buf.array()
    }

    fun encodeText(
        cmd: Byte,
        flags: Int,
        domain: Long,
        parent: Int,
        sub: Int,
        slot: Int,
        text: String
    ): ByteArray {
        val raw = text.toByteArray(Charsets.UTF_8)
        val pLen = minOf(MAX_PAYLOAD, raw.size)
        val buf = ByteBuffer.allocate(PACKET_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        buf.put(cmd)
        buf.put((flags and FLAG_INT64.inv()).toByte())
        buf.putShort(pLen.toShort())
        buf.putInt((domain and 0xFFFFFFFFL).toInt())
        buf.putShort((parent and 0xFFFF).toShort())
        buf.put((sub and 0xFF).toByte())
        buf.put((slot and 0xFF).toByte())
        if (pLen > 0) buf.put(raw, 0, pLen)
        return buf.array()
    }

    fun decode(bytes: ByteArray): Frame? {
        if (bytes.size < PACKET_SIZE) return null
        val buf = ByteBuffer.wrap(bytes, 0, PACKET_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        val cmd = buf.get()
        val flags = buf.get().toInt() and 0xFF
        val pLen = minOf(MAX_PAYLOAD, buf.getShort().toInt() and 0xFFFF)
        val domain = buf.getInt().toLong() and 0xFFFFFFFFL
        val parent = buf.getShort().toInt() and 0xFFFF
        val sub = buf.get().toInt() and 0xFF
        val slot = buf.get().toInt() and 0xFF
        val payload = ByteArray(MAX_PAYLOAD)
        buf.get(payload)
        val isInt = (flags and FLAG_INT64) != 0 && pLen == 8
        val intVal = if (isInt) ByteBuffer.wrap(payload, 0, 8).order(ByteOrder.LITTLE_ENDIAN).getLong() else null
        val txtVal = if (!isInt && pLen > 0) String(payload, 0, pLen, Charsets.UTF_8) else ""
        return Frame(cmd, flags, domain, parent, sub, slot, intVal, txtVal)
    }
}
