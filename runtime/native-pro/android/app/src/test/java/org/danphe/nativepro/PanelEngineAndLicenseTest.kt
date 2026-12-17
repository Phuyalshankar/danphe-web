package org.danphe.nativepro

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanLogicVM
import org.danphe.nativepro.drivers.DolpLicenseManager
import org.danphe.nativepro.drivers.ModbusRtuCodec
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.TitanMetaLoader
import org.danphe.nativepro.ui.DolpPasteLoader
import org.danphe.nativepro.ui.panel.PanelSpecParser
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class PanelEngineAndLicenseTest {

    @Test
    fun logicVmExtendedOpcodes_workCorrectly() {
        TitanBus.onReceiveArrayTestReset(0x8800, 1, intArrayOf(120, 240, 360))
        // Test OP_TRIG_SIN(30 deg) -> 500 -> FMT_NUM -> store to 0x8801.0
        // PUSH_INT 30 (1,30), TRIG_SIN (27), FMT_NUM dec=1 reg=0x8801 slot=0 unit=-1 (28,1,0x8801,0,-1)
        val reg = 0x8801
        val ops = intArrayOf(
            1, 30, 27,
            1, 150, 1, 0, 1, 100, 25, // clamp(150, 0, 100) => 100
            3, reg, 2,              // store 100 to reg.2
            1, 50, 1, 0, 1, 100, 1, 0, 1, 200, 26, // scale(50, 0..100 -> 0..200) => 100
            3, reg, 3,
            23, 0x8800, 1,          // arrLen => 3
            3, reg, 4,
            1, 1, 24, 0x8800, 1,    // arrGet([1]) => 240
            3, reg, 5,
            28, 3, reg, 0, 0        // fmtNum(500, dec=3, unit=units[0])
        )
        TitanLogicVM.execute(ops, arrayOf("kW"))
        assertEquals(100, TitanBus.getLastInt(reg, 2))
        assertEquals(100, TitanBus.getLastInt(reg, 3))
        assertEquals(3, TitanBus.getLastInt(reg, 4))
        assertEquals(240, TitanBus.getLastInt(reg, 5))
        assertEquals("0.500 kW", TitanBus.getLastString(reg, 0))
    }

    @Test
    fun modbusRtuCodec_crcAndParseRoundtrip() {
        val req = ModbusRtuCodec.buildReadHolding(slaveId = 1, startAddr = 0, count = 4)
        assertEquals(8, req.size)
        val resp = byteArrayOf(0x01, 0x03, 0x04, 0x09, 0x26, 0x01, 0xF4.toByte(), 0, 0)
        val crc = ModbusRtuCodec.crc16(resp, 7)
        resp[7] = (crc and 0xFF).toByte()
        resp[8] = ((crc ushr 8) and 0xFF).toByte()
        val parsed = ModbusRtuCodec.parseReadResponse(resp)
        assertNotNull(parsed)
        assertEquals(2342, parsed!![0])
        assertEquals(500, parsed[1])
    }

    @Test
    fun panelSpecParser_parsesEscapedKvAndColors() {
        val kv = PanelSpecParser.parseKv("v=semi;min=0;max=100;lbl=Grid%3BLoad%3D1;u=kW")
        assertEquals("semi", kv["v"])
        assertEquals("Grid;Load=1", kv["lbl"])
        assertEquals("kW", kv["u"])
    }

    @Test
    fun dolpLicenseManager_verifiesHmacAndHardwareLock() {
        val dummyDolp = ByteArray(48) { idx -> if (idx < 4) "DOLP"[idx].code.toByte() else idx.toByte() }
        val secret = "unit-test-secret-key".toByteArray(Charsets.UTF_8)
        val hwId = "STEREO-PANEL-01"
        val hwHash = MessageDigest.getInstance("SHA-256").digest(hwId.toByteArray(Charsets.UTF_8)).copyOfRange(0, 8)
        val expiry = 4102444800L
        val meta = ByteArray(17)
        "DSIG".toByteArray().copyInto(meta, 0)
        meta[4] = DolpLicenseManager.TIER_COMMERCIAL.toByte()
        meta[5] = (expiry and 0xFF).toByte()
        meta[6] = ((expiry ushr 8) and 0xFF).toByte()
        meta[7] = ((expiry ushr 16) and 0xFF).toByte()
        meta[8] = ((expiry ushr 24) and 0xFF).toByte()
        hwHash.copyInto(meta, 9)
        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(secret, "HmacSHA256"))
            update(dummyDolp)
            update(meta)
        }.doFinal()
        val signed = dummyDolp + meta + mac

        val ok = DolpLicenseManager.verifyAndUnwrap(signed, secret, hwId, nowEpochSec = 1797170000L)
        assertTrue(ok.valid)
        assertEquals(DolpLicenseManager.TIER_COMMERCIAL, ok.tier)
        assertArrayEquals(dummyDolp, ok.payloadBytes)

        val wrongHw = DolpLicenseManager.verifyAndUnwrap(signed, secret, "OTHER-PANEL", nowEpochSec = 1797170000L)
        assertFalse(wrongHw.valid)
        assertEquals("HARDWARE_MISMATCH", wrongHw.reason)

        val tampered = signed.copyOf()
        tampered[20] = (tampered[20].toInt() xor 0xFF).toByte()
        val badSig = DolpLicenseManager.verifyAndUnwrap(tampered, secret, hwId, nowEpochSec = 1797170000L)
        assertFalse(badSig.valid)
        assertEquals("SIGNATURE_INVALID", badSig.reason)
    }

    @Test
    fun dolpPasteLoader_normalizesUrlsAndHexTokens() {
        assertEquals("http://192.168.1.9:9090/app.dolp", DolpPasteLoader.normalizeDolpUrl("192.168.1.9:9090"))
        assertEquals("http://192.168.1.9:9090/dolp/panel.dolp", DolpPasteLoader.normalizeDolpUrl("danphe://192.168.1.9:9090/dolp/panel.dolp"))
        assertEquals("https://hub.example.com/pkg.dolp?v=1", DolpPasteLoader.normalizeDolpUrl("https://hub.example.com/pkg.dolp?v=1"))
        assertNull(DolpPasteLoader.normalizeDolpUrl("DOLP1:AAAA"))

        val hex = "444F4C50" + "00".repeat(20)
        val decoded = DolpPasteLoader.decodeHex(hex)
        assertNotNull(decoded)
        assertEquals(24, decoded!!.size)
        assertEquals('D'.code.toByte(), decoded[0])
        assertNull(DolpPasteLoader.decodeHex("123"))
    }

    @Test
    fun solarAppDolp_decodesAll627MetaRecordsAndDistinctPagesInKotlin() {
        val f = File("src/main/assets/app.dolp")
        if (!f.exists()) return
        val raw = f.readBytes()
        val hdr = ByteBuffer.wrap(raw, 0, 24).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals('D'.code, hdr.get().toInt())
        assertEquals('O'.code, hdr.get().toInt())
        assertEquals('L'.code, hdr.get().toInt())
        assertEquals('P'.code, hdr.get().toInt())
        val ver = hdr.short.toInt() and 0xFFFF
        hdr.short // flags
        val compCount = hdr.short.toInt() and 0xFFFF
        val layoutOffset = hdr.int
        val metaOffset = hdr.int
        val metaLen = hdr.int
        assertEquals(0x0301, ver)
        val layoutBytes = raw.copyOfRange(layoutOffset, layoutOffset + compCount * 24)
        val metaBytes = raw.copyOfRange(metaOffset, metaOffset + metaLen)

        val metaList = TitanMetaLoader.loadComponentMeta(metaBytes)
        assertEquals("TitanMetaLoader must decode every record ($compCount)", compCount, metaList.size)

        val pages = metaList.filter { it.pageNum >= 0 }.map { it.pageNum }
        assertTrue("Expected >= 10 distinct pages, got $pages", pages.toSet().size >= 10)
        assertEquals((0..9).toSet(), pages.toSet())

        // Verify stack hierarchy & opcode 0x1E (<aside>) match
        var asideCount = 0
        for (i in 0 until compCount) {
            val h = ComponentHeader24.decode(layoutBytes, i * 24)
            if (h.opcode == 0x1E) asideCount++
        }
        assertEquals(1, asideCount)
    }

    private fun TitanBus.onReceiveArrayTestReset(reg: Int, slot: Int, arr: IntArray) {
        txArray(reg, slot, arr, "Test")
    }
}
