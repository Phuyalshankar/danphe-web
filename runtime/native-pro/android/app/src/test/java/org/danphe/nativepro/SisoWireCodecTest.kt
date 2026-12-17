package org.danphe.nativepro

import org.danphe.nativepro.bus.SisoWireCodec
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * SisoWireCodecTest.kt
 * Danphe-Native Pro
 *
 * Runtime proof that the trunk encoder is bit-for-bit compatible with the
 * documented wire protocol (register-plan/00 + /23):
 *   - 6-byte micro SISO:  ['S','I', Reg(2B BE), Value(2B BE)]
 *   - 11-byte framed int: [Bus, 0x01, Reg(2B), Slot(1B), Len=4(2B), Value(4B)]
 *   - framed string:      [Bus, 0x02, Reg(2B), Slot(1B), Len(2B), UTF-8]
 */
class SisoWireCodecTest {

    private val hexChars = "0123456789ABCDEF".toCharArray()

    private fun hex(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xFF
            sb.append(hexChars[v ushr 4])
            sb.append(hexChars[v and 0x0F])
        }
        return sb.toString()
    }

    @Test
    fun microSisoIsSixBytes() {
        assertEquals("5349016A0005", hex(SisoWireCodec.encodeMicroSiso(0x016A, 0, 5)))
    }

    @Test
    fun microSisoMasksUpperBits() {
        assertEquals("5349016A0005", hex(SisoWireCodec.encodeMicroSiso(0x1016A, 0, 0x10005)))
    }

    @Test
    fun framedIntIsElevenBytes() {
        assertEquals(
            "0201016A03000400000007",
            hex(SisoWireCodec.encodeFramedInt(SisoWireCodec.BUS_DATA, 0x016A, 3, 7))
        )
    }

    @Test
    fun framedStringCarriesUtf8Bytes() {
        assertEquals(
            "0202016A0000024869",
            hex(SisoWireCodec.encodeFramedString(SisoWireCodec.BUS_DATA, 0x016A, 0, "Hi"))
        )
    }
}
