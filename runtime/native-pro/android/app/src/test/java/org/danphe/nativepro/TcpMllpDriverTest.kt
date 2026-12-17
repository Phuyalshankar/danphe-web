package org.danphe.nativepro

import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.TcpMllpDriver
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.net.Socket

/**
 * TcpMllpDriverTest.kt
 * Danphe-Native Pro
 *
 * Runtime proof for roadmap step 1.3:
 *  1. A real MLLP frame is parsed and answered with an HL7 ACK.
 *  2. The parsed summary reaches the injected RX register.
 *  3. The device entry reaches the injected device-list register.
 *  4. A non-MLLP byte stream produces no ACK and no register write.
 *
 * Uses test-only registers 0x7FF3/0x7FF4; no register-plan allocation needed.
 */
class TcpMllpDriverTest {

    private lateinit var driver: TcpMllpDriver

    @Before
    fun setUp() {
        SisoRingTracer.clear()
        TitanBus.txString(0x7FF3, 0, "")
        TitanBus.txString(0x7FF4, 0, "")
        driver = TcpMllpDriver(port = 0, rxReg = 0x7FF4, deviceReg = 0x7FF3, bankName = "TestMllp")
        driver.start()
    }

    @After
    fun tearDown() {
        driver.stop()
    }

    @Test
    fun receivesMllpFrameAndAcks() {
        assertTrue("driver must bind a port", driver.boundPort > 0)

        val hl7 = "MSH|^~\\&|Mindray|CLINIC|||20261208010101||ORU^R01|MSG1|P|2.5.1\r" +
            "PV1|||BED1\r" +
            "OBX|1|NM|HEART_RATE||72|bpm\r" +
            "OBX|2|NM|SAT_O2||98|%\r"
        val ack = sendAndReadAck(frame(hl7))

        assertTrue("ACK must carry MSA|AA", ack.contains("MSA|AA"))
        val device = TitanBus.getLastString(0x7FF3, 0) ?: ""
        assertTrue("device list must carry the monitor", device.contains("dev:tcp_127_0_0_1_BED1"))

        driver.selectDevice("tcp_127_0_0_1_BED1", "Mindray (BED1)")
        val summary = TitanBus.getLastString(0x7FF4, 0) ?: ""
        assertTrue("summary must carry HR=72 bpm", summary.contains("HR=72 bpm"))
        assertTrue("summary must carry SpO2=98 %", summary.contains("SpO2=98 %"))
    }

    @Test
    fun ignoresNonMllpGarbage() {
        val ack = sendAndReadAck("not an mllp frame".toByteArray(Charsets.UTF_8), 800)
        assertTrue("no ACK for garbage", ack.isEmpty())
        assertTrue("no device entry for garbage", (TitanBus.getLastString(0x7FF3, 0) ?: "").isEmpty())
    }

    private fun frame(hl7: String): ByteArray {
        val body = hl7.toByteArray(Charsets.UTF_8)
        val out = ByteArrayOutputStream()
        out.write(0x0B)
        out.write(body)
        out.write(0x1C)
        out.write(0x0D)
        return out.toByteArray()
    }

    private fun sendAndReadAck(frame: ByteArray, timeoutMs: Int = 3000): String {
        Socket("127.0.0.1", driver.boundPort).use { sock ->
            sock.soTimeout = timeoutMs
            sock.getOutputStream().write(frame)
            sock.getOutputStream().flush()
            val inp = sock.getInputStream()
            val out = ByteArrayOutputStream()
            try {
                while (true) {
                    val b = inp.read()
                    if (b < 0) break
                    out.write(b)
                    val bytes = out.toByteArray()
                    if (bytes.size >= 2 &&
                        bytes[bytes.size - 2] == 0x1C.toByte() &&
                        bytes[bytes.size - 1] == 0x0D.toByte()
                    ) break
                }
            } catch (_: Throwable) {
            }
            return String(out.toByteArray(), Charsets.UTF_8)
        }
    }
}
