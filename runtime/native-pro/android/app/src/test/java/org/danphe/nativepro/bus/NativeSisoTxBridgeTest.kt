package org.danphe.nativepro.bus

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import java.nio.ByteBuffer

class NativeSisoTxBridgeTest {

    @After
    fun tearDown() {
        NativeSisoEngine.onOutboundInt = null
        NativeSisoEngine.onOutboundString = null
    }

    @Test
    fun txDispatchesLive11ByteBigEndianPacket() {
        var capturedPacket: ByteArray? = null
        var capturedReg = 0
        var capturedSlot = 0
        var capturedVal = 0

        NativeSisoEngine.onOutboundInt = { _, reg, slot, value, pkt ->
            capturedReg = reg
            capturedSlot = slot
            capturedVal = value
            capturedPacket = pkt
        }

        TitanBus.tx(0x0100, 1, 1)

        assertNotNull(capturedPacket)
        val pkt = capturedPacket!!
        assertEquals(11, pkt.size)
        assertEquals(DualBusType.DATA, pkt[0].toInt() and 0xFF)
        assertEquals(0x01, pkt[1].toInt() and 0xFF)
        assertEquals(0x0100, capturedReg)
        assertEquals(1, capturedSlot)
        assertEquals(1, capturedVal)
    }

    @Test
    fun txStringDispatchesLiveUtf8PacketAndRoundTrips() {
        var capturedPacket: ByteArray? = null
        NativeSisoEngine.onOutboundString = { _, _, _, _, pkt ->
            capturedPacket = pkt
        }

        TitanBus.txString(0x00A0, 2, "192.168.1.55")
        assertNotNull(capturedPacket)

        var received = ""
        TitanBus.rxString(0x00A0, 2) { s -> received = s }
        NativeSisoEngine.ingestPacket(ByteBuffer.wrap(capturedPacket!!))
        assertEquals("192.168.1.55", received)
    }
}
