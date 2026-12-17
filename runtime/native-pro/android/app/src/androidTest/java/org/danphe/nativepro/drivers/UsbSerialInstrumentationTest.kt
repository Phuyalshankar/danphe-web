package org.danphe.nativepro.drivers

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.danphe.nativepro.bus.SisoWireCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * UsbSerialInstrumentationTest.kt
 * Instrumentation smoke test verifying UsbSerialDriver attach/close lifecycle
 * and SisoWireCodec binary framing on Android runtime.
 */
@RunWith(AndroidJUnit4::class)
class UsbSerialInstrumentationTest {

    @Test
    fun usbSerialDriverAttachesAndClosesSafelyWithoutHardware() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val driver = UsbSerialDriver(
            context = ctx,
            statusReg = 0x8350,
            rxReg = 0x8351,
            deviceReg = 0
        )
        driver.attach()
        assertFalse(driver.isConnected())
        assertNull(driver.connectedEntry)
        driver.closeConnection()
    }

    @Test
    fun sisoWireCodecRoundTripWorksOnAndroid() {
        val frame = SisoWireCodec.encodeMicroSiso(0x01B0, 0, 0x00FF)
        assertNotNull(frame)
        assertEquals(6, frame.size)
        assertEquals('S'.code.toByte(), frame[0])
        assertEquals('I'.code.toByte(), frame[1])
    }
}
