package org.danphe.nativepro

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus

/**
 * TitanBusFaultIsolationTest.kt
 * Danphe-Native Pro
 *
 * Runtime proof for roadmap step 1.1:
 *  1. A throwing bank cannot block another bank on the same register.
 *  2. RX transitions land in the SisoRingTracer ring with their slot.
 *  3. The ring keeps exactly the last 500 entries.
 *
 * Uses test-only registers 0x7FF0..0x7FF2; no register-plan allocation needed.
 */
class TitanBusFaultIsolationTest {

    @Test
    fun faultyBankDoesNotBlockOtherBanks() {
        var good = 0
        TitanBus.rxTagged(0x7FF0, 0, "BadBank") { throw IllegalStateException("boom") }
        TitanBus.rxTagged(0x7FF0, 0, "GoodBank") { good = it }
        TitanBus.onReceiveInt(0x7FF0, 0, 42)
        assertEquals(42, good)
    }

    @Test
    fun tracerRecordsRxTransition() {
        SisoRingTracer.clear()
        TitanBus.onReceiveInt(0x7FF1, 1, 7)
        val dump = SisoRingTracer.dumpRecent(10)
        assertTrue(dump.isNotEmpty())
        assertTrue(dump[dump.size - 1].indexOf("RX_NET") >= 0)
        assertTrue(dump[dump.size - 1].indexOf("s=1") >= 0)
    }

    @Test
    fun tracerKeepsOnlyCapacityEntries() {
        SisoRingTracer.clear()
        for (i in 0 until 520) {
            TitanBus.onReceiveInt(0x7FF2, 0, i)
        }
        assertEquals(500, SisoRingTracer.dumpRecent(600).size)
    }
}
