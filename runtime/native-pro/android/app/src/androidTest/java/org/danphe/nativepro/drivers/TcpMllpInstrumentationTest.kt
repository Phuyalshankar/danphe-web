package org.danphe.nativepro.drivers

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.danphe.nativepro.bus.TitanBus
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * TcpMllpInstrumentationTest.kt
 * End-to-end loopback smoke test for TcpMllpDriver on Android runtime:
 * starts on an ephemeral TCP port, sends an HL7 v2.x MLLP frame over 127.0.0.1,
 * verifies HL7 ACK response and TitanBus summary delivery, and stops cleanly.
 */
@RunWith(AndroidJUnit4::class)
class TcpMllpInstrumentationTest {

    @Test
    fun tcpMllpReceivesHl7FrameRepliesWithAckAndPublishesToBus() {
        val rxReg = 0x8352
        val latch = CountDownLatch(1)
        var summary = ""
        val sub = TitanBus.rxString(rxReg, 0) {
            if (it.isNotEmpty()) {
                summary = it
                latch.countDown()
            }
        }

        val driver = TcpMllpDriver(port = 0, rxReg = rxReg, deviceReg = 0)
        try {
            driver.start()
            assertTrue("TcpMllpDriver must bind an ephemeral port", driver.boundPort > 0)
            assertTrue(driver.isRunning())

            val hl7 = "MSH|^~\\&|MON1|ICU|DANPHE|HOSP|20261208080000||ORU^R01|MSG001|P|2.5\r" +
                "PID|1||P100||DOE^JANE\r" +
                "OBX|1|NM|HR^Heart Rate||78|bpm\r"

            val ackBuf = StringBuilder()
            Socket("127.0.0.1", driver.boundPort).use { sock ->
                sock.soTimeout = 3000
                val out = sock.getOutputStream()
                out.write(TcpMllpDriver.MLLP_START)
                out.write(hl7.toByteArray(Charsets.UTF_8))
                out.write(TcpMllpDriver.MLLP_END)
                out.write(TcpMllpDriver.MLLP_CR)
                out.flush()

                val inp = sock.getInputStream()
                val raw = ByteArray(512)
                val n = inp.read(raw)
                if (n > 0) ackBuf.append(String(raw, 0, n, Charsets.UTF_8))
            }

            assertTrue("Expected HL7 MSA|AA ACK, got: $ackBuf", ackBuf.toString().contains("MSA|AA"))
            assertTrue("Expected TitanBus summary within 3s", latch.await(3, TimeUnit.SECONDS))
            assertTrue("Summary should contain observation value, got: $summary", summary.contains("78"))
        } finally {
            TitanBus.unsubscribe(sub)
            driver.stop()
        }
    }
}
