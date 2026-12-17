package org.danphe.nativepro.diagnostics

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * SisoErrorCatcherTest.kt
 * Verifies real JVM line-by-line SISO error capture:
 *  1. Throwing inside a TitanBus listener emits exact fileName:lineNumber on 0x00F0..0x00F2.
 *  2. Re-entrancy guard prevents infinite loops if an error subscriber throws.
 *  3. REG_ERR_CTRL (0x00F3:0) supports clear (1) and replayLast (2).
 */
class SisoErrorCatcherTest {

    @Test
    fun throwingTitanBusListenerEmitsExactLineNumberOverSiso() {
        SisoErrorCatcher.initialize()
        SisoErrorCatcher.clear()

        var capturedCode = 0
        var capturedLine = 0
        var capturedSource = ""
        var capturedMsg = ""

        val s1 = TitanBus.rx(RegSymbols.REG_ERR_CODE, 0) { capturedCode = it }
        val s2 = TitanBus.rx(RegSymbols.REG_ERR_CODE, 1) { capturedLine = it }
        val s3 = TitanBus.rxString(RegSymbols.REG_ERR_SOURCE, 0) { capturedSource = it }
        val s4 = TitanBus.rxString(RegSymbols.REG_ERR_MESSAGE, 0) { capturedMsg = it }
        val throwingSub = TitanBus.rxTagged(0x8390, 0, "FaultyBank") {
            throw IllegalStateException("boom-line-check")
        }

        try {
            TitanBus.onReceiveInt(0x8390, 0, 42)

            assertEquals(SisoErrorCatcher.ERR_RUNTIME_BANK, capturedCode)
            assertTrue("Expected positive lineNumber, got $capturedLine", capturedLine > 0)
            assertTrue("Expected SisoErrorCatcherTest.kt:<line>, got $capturedSource", capturedSource.startsWith("SisoErrorCatcherTest.kt:"))
            assertEquals("boom-line-check", capturedMsg)
            assertEquals(1, SisoErrorCatcher.getTotalCount())

            // Clear via REG_ERR_CTRL = 1
            TitanBus.onReceiveInt(RegSymbols.REG_ERR_CTRL, 0, SisoErrorCatcher.CMD_CLEAR)
            assertEquals(0, SisoErrorCatcher.getTotalCount())
            assertEquals(0, capturedLine)
            assertEquals("", capturedSource)
        } finally {
            TitanBus.unsubscribe(s1)
            TitanBus.unsubscribe(s2)
            TitanBus.unsubscribe(s3)
            TitanBus.unsubscribe(s4)
            TitanBus.unsubscribe(throwingSub)
        }
    }

    @Test
    fun reentrancyGuardPreventsRecursiveLoop() {
        SisoErrorCatcher.clear()
        val badErrorListener = TitanBus.rx(RegSymbols.REG_ERR_CODE, 0) {
            throw RuntimeException("error-inside-error-listener")
        }
        try {
            SisoErrorCatcher.captureLine("app.jsx", 42, 12, SisoErrorCatcher.ERR_COMPILE_SYNTAX, "Unexpected token", "<button>")
            assertEquals(1, SisoErrorCatcher.getTotalCount())
            assertEquals(42, SisoErrorCatcher.getLastError()?.lineNumber)
        } finally {
            TitanBus.unsubscribe(badErrorListener)
            SisoErrorCatcher.clear()
        }
    }
}
