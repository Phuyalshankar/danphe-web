package org.danphe.nativepro.layout

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * ComponentHeader24.kt
 * Danphe-Native Pro
 *
 * Direct memory struct decoding the 24-byte component header.
 * ZERO STRING POOL: Directly extracts geometry and register addresses from raw binary bytes.
 * Kept strictly under 90 lines.
 */
data class ComponentHeader24(
    val flex: Int,
    val gravity: Int,
    val opcode: Int,
    val bgShade: Int,
    val bgColorId: Int,
    val paddingTop: Int,
    val paddingRight: Int,
    val paddingBottom: Int,
    val paddingLeft: Int,
    val marginTop: Int,
    val marginRight: Int,
    val marginBottom: Int,
    val marginLeft: Int,
    val dir: Int,
    val gap: Int,
    val childCount: Int,
    val flags: Int,
    val width: Int,
    val height: Int,
    val radius: Int,
    val border: Int,
    val regAddress: Int
) {
    val wrap: Boolean get() = (flags and 0x0100) != 0

    companion object {
        const val MATCH_PARENT = 0xFFFF
        const val WRAP_CONTENT = 0xFFFE

        fun decode(bytes: ByteArray, offset: Int = 0): ComponentHeader24 {
            val buf = ByteBuffer.wrap(bytes, offset, 24).order(ByteOrder.BIG_ENDIAN)

            val byte0 = buf.get().toInt() and 0xFF
            val opcode = buf.get().toInt() and 0xFF
            val bgShade = buf.get().toInt() and 0xFF
            val bgColorId = buf.get().toInt() and 0xFF

            val pT = buf.get().toInt() and 0xFF
            val pR = buf.get().toInt() and 0xFF
            val pB = buf.get().toInt() and 0xFF
            val pL = buf.get().toInt() and 0xFF

            val mT = buf.get().toInt()
            val mR = buf.get().toInt()
            val mB = buf.get().toInt()
            val mL = buf.get().toInt()

            val byte12 = buf.get().toInt() and 0xFF
            val childCount = buf.get().toInt() and 0xFF

            val flags = buf.short.toInt() and 0xFFFF
            val width = buf.short.toInt() and 0xFFFF
            val height = buf.short.toInt() and 0xFFFF
            val radius = buf.get().toInt() and 0xFF
            val border = buf.get().toInt() and 0xFF
            val regAddress = buf.short.toInt() and 0xFFFF

            return ComponentHeader24(
                flex = (byte0 shr 4) and 0x0F,
                gravity = byte0 and 0x0F,
                opcode = opcode,
                bgShade = bgShade,
                bgColorId = bgColorId,
                paddingTop = pT,
                paddingRight = pR,
                paddingBottom = pB,
                paddingLeft = pL,
                marginTop = mT,
                marginRight = mR,
                marginBottom = mB,
                marginLeft = mL,
                dir = (byte12 shr 7) and 0x01,
                gap = byte12 and 0x7F,
                childCount = childCount,
                flags = flags,
                width = width,
                height = height,
                radius = radius,
                border = border,
                regAddress = regAddress
            )
        }
    }
}
