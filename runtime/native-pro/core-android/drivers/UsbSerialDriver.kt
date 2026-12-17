package org.danphe.nativepro.drivers

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.util.Log
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.SisoWireCodec
import org.danphe.nativepro.bus.TitanBus
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean

/**
 * UsbSerialDriver.kt
 * Danphe-Native Pro
 *
 * Direct USB-OTG Serial <-> SISO <-> TitanBus bridge (Zero external libs).
 * Supports CDC-ACM (ESP32-S3/Arduino), CH340, CP2102, FTDI and ESC/POS printers.
 *
 * Product-neutral port of the pack's USB serial bridge:
 *  - no pack bus, address table, dev logger or product registers,
 *  - product register forwarding is injected through `forwardRegs`,
 *  - the device-list register is injected (deviceReg = 0 disables it),
 *  - status/RX registers default to the framework symbols and can be overridden,
 *  - every bus write is fault-isolated through SisoRingTracer.
 *
 * STRICT ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class UsbSerialDriver(
    private val context: Context,
    private val statusReg: Int = RegSymbols.REG_USB_STATUS,
    private val rxReg: Int = RegSymbols.REG_USB_RX,
    private val deviceReg: Int = 0,
    private val forwardRegs: IntArray = intArrayOf(),
    private val bankName: String = "UsbSerialDriver"
) {
    companion object {
        private const val TAG = "UsbSerialDriver"
        private const val ACTION_USB_PERM = "org.danphe.nativepro.USB_SERIAL_PERM"
    }

    private val appCtx: Context = context.applicationContext ?: context
    private val usbMgr: UsbManager? = appCtx.getSystemService(Context.USB_SERVICE) as? UsbManager
    private val running = AtomicBoolean(false)

    private var activeDev: UsbDevice? = null
    private var activeConn: UsbDeviceConnection? = null
    private var activeIface: UsbInterface? = null
    private var epIn: UsbEndpoint? = null
    private var epOut: UsbEndpoint? = null
    private var rxThread: Thread? = null

    @Volatile
    private var isPrinterDevice = false

    @Volatile
    var connectedEntry: String? = null
        private set

    @Volatile
    var connectedName: String = ""
        private set

    var onRawPacket: ((ByteArray, Int) -> Unit)? = null

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            when (intent?.action) {
                ACTION_USB_PERM -> {
                    val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                    val dev = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
                    }
                    if (granted && dev != null) openSerialDevice(dev)
                }
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> scanAndConnect()
                UsbManager.ACTION_USB_DEVICE_DETACHED -> closeConnection()
            }
        }
    }

    fun attach() {
        val filter = IntentFilter().apply {
            addAction(ACTION_USB_PERM)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appCtx.registerReceiver(usbReceiver, filter, Context.RECEIVER_EXPORTED)
            } else {
                @Suppress("UnspecifiedRegisterReceiverFlag")
                appCtx.registerReceiver(usbReceiver, filter)
            }
        } catch (t: Throwable) {
            log("receiver_err=${t.message}")
        }

        // Caller-owned product registers are forwarded verbatim to the USB device.
        for (reg in forwardRegs) {
            TitanBus.rxTagged(reg, 0, bankName) { v ->
                if (epOut != null && !isPrinterDevice) sendMicroSiso(reg, v)
            }
            TitanBus.rxStringTagged(reg, 0, bankName) { s ->
                if (epOut != null && !isPrinterDevice && s.isNotEmpty()) sendFramedString(reg, 0, s)
            }
        }

        // Generic JSX-controlled ESC/POS print & raw/SISO USB TX.
        TitanBus.rxStringTagged(RegSymbols.REG_USB_PRINT, 0, bankName) { text ->
            if (epOut != null && text.isNotEmpty()) printEscPosText(text)
        }
        TitanBus.rxStringTagged(RegSymbols.REG_USB_RAW, 0, bankName) { line ->
            if (epOut != null && line.isNotEmpty()) sendTextLine(line)
        }
        TitanBus.rxStringTagged(RegSymbols.REG_USB_SISO, 0, bankName) { spec ->
            if (epOut != null && !isPrinterDevice && spec.contains(':')) {
                val p = spec.split(':')
                val r = p.getOrNull(0)?.trim()?.toIntOrNull() ?: 0
                val v = p.getOrNull(1)?.trim()?.toIntOrNull() ?: 0
                if (r > 0) sendMicroSiso(r, v)
            }
        }
        scanAndConnect()
    }

    fun scanAndConnect() {
        val mgr = usbMgr ?: return
        log("scan devices=${mgr.deviceList.size}")
        val dev = mgr.deviceList.values.firstOrNull { d -> findBulkEndpoints(d) != null } ?: return
        if (activeDev?.deviceId == dev.deviceId && activeConn != null) return
        if (mgr.hasPermission(dev)) {
            openSerialDevice(dev)
        } else {
            val permFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pi = PendingIntent.getBroadcast(
                appCtx, 0, Intent(ACTION_USB_PERM).setPackage(appCtx.packageName), permFlags
            )
            mgr.requestPermission(dev, pi)
        }
    }

    private fun findBulkEndpoints(dev: UsbDevice): Triple<UsbInterface, UsbEndpoint?, UsbEndpoint?>? {
        for (i in 0 until dev.interfaceCount) {
            val intf = dev.getInterface(i)
            var inEp: UsbEndpoint? = null
            var outEp: UsbEndpoint? = null
            for (e in 0 until intf.endpointCount) {
                val ep = intf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.direction == UsbConstants.USB_DIR_IN) inEp = ep else outEp = ep
                }
            }
            if (inEp != null || outEp != null) return Triple(intf, inEp, outEp)
        }
        return null
    }

    private fun openSerialDevice(dev: UsbDevice) {
        closeConnection()
        val mgr = usbMgr ?: return
        val match = findBulkEndpoints(dev) ?: return
        val conn = mgr.openDevice(dev) ?: return
        if (!conn.claimInterface(match.first, true)) {
            conn.close()
            return
        }
        activeDev = dev
        activeConn = conn
        activeIface = match.first
        epIn = match.second
        epOut = match.third
        isPrinterDevice = (match.first.interfaceClass == UsbConstants.USB_CLASS_PRINTER)
        if (!isPrinterDevice) initBaud115200(dev.vendorId, conn)

        val vid = dev.vendorId.toString(16)
        val pid = dev.productId.toString(16)
        log("connected vid=0x$vid pid=0x$pid printer=$isPrinterDevice")
        val devId = "usb_${vid}_${pid}"
        val devName = dev.productName?.takeIf { it.isNotBlank() }
            ?: if (isPrinterDevice) "USB Printer ($vid)" else "NodeMCU USB ($vid)"
        val tag = if (isPrinterDevice) "ESC/POS" else "SISO"
        connectedName = devName
        connectedEntry = "dev:$devId|$devName|USB-OTG|$tag"
        emitString(statusReg, 0, "$devName ($tag)")
        publishConnectedToBus()
        startRxLoop()
    }

    private fun initBaud115200(vid: Int, conn: UsbDeviceConnection) {
        // Standard CDC-ACM 115200 8N1 + DTR/RTS
        val lineCoding = byteArrayOf(0x00, 0xC2.toByte(), 0x01, 0x00, 0x00, 0x00, 0x08)
        conn.controlTransfer(0x21, 0x20, 0, 0, lineCoding, lineCoding.size, 300)
        conn.controlTransfer(0x21, 0x22, 0x03, 0, null, 0, 300)
        if (vid == 0x10C4) { // CP2102
            conn.controlTransfer(0x41, 0x00, 0x01, 0, null, 0, 300)
            val baud = byteArrayOf(0x00, 0xC2.toByte(), 0x01, 0x00)
            conn.controlTransfer(0x41, 0x1E, 0, 0, baud, baud.size, 300)
        } else if (vid == 0x1A86) { // CH340
            conn.controlTransfer(0x40, 0xA1, 0, 0, null, 0, 300)
            conn.controlTransfer(0x40, 0x9A, 0x1312, 0xCC03, null, 0, 300)
        }
    }

    private fun startRxLoop() {
        val inp = epIn ?: return
        val conn = activeConn ?: return
        if (running.getAndSet(true)) return
        rxThread = Thread({
            val buf = ByteArray(256)
            val lineBuf = StringBuilder()
            while (running.get()) {
                val n = try { conn.bulkTransfer(inp, buf, buf.size, 500) } catch (_: Throwable) { -1 }
                if (n <= 0) continue
                if (n >= 6 && buf[0] == 'S'.code.toByte() && buf[1] == 'I'.code.toByte()) {
                    val bb = ByteBuffer.wrap(buf, 2, 4).order(ByteOrder.BIG_ENDIAN)
                    val reg = bb.short.toInt() and 0xFFFF
                    val val16 = bb.short.toInt() and 0xFFFF
                    TitanBus.onReceiveInt(reg, 0, val16)
                } else if (n >= 7 && buf[0] == 'S'.code.toByte() && buf[1] == 'S'.code.toByte()) {
                    val bb = ByteBuffer.wrap(buf, 3, 4).order(ByteOrder.BIG_ENDIAN)
                    val reg = bb.short.toInt() and 0xFFFF
                    val val16 = bb.short.toInt() and 0xFFFF
                    TitanBus.onReceiveInt(reg, 0, val16)
                } else if (n >= 11 &&
                    (buf[0] == SisoWireCodec.BUS_UI.toByte() || buf[0] == SisoWireCodec.BUS_DATA.toByte()) &&
                    buf[1] == SisoWireCodec.OPCODE_WRITE_INT.toByte()
                ) {
                    val bb = ByteBuffer.wrap(buf, 2, 9).order(ByteOrder.BIG_ENDIAN)
                    val reg = bb.short.toInt() and 0xFFFF
                    val slot = bb.get().toInt() and 0xFF
                    bb.short
                    val v = bb.int
                    TitanBus.onReceiveInt(reg, slot, v)
                } else {
                    var hasBinary = false
                    for (i in 0 until n) {
                        val b = buf[i].toInt() and 0xFF
                        if (b < 0x09 || (b in 0x0E..0x1F) || b >= 0x7F) {
                            hasBinary = true
                            break
                        }
                    }
                    if (hasBinary) {
                        onRawPacket?.invoke(buf, n)
                        val hex = buildString(n * 2) {
                            for (i in 0 until n) append(String.format("%02X", buf[i].toInt() and 0xFF))
                        }
                        emitString(rxReg, 0, "HEX:$hex")
                    } else {
                        for (i in 0 until n) {
                            val ch = buf[i].toInt().toChar()
                            if (ch == '\n' || ch == '\r') {
                                val line = lineBuf.toString().trim()
                                lineBuf.clear()
                                if (line.startsWith("REG:", ignoreCase = true)) {
                                    val p = line.split(':')
                                    val r = p.getOrNull(1)?.toIntOrNull() ?: 0
                                    val v = p.getOrNull(2)?.toIntOrNull() ?: 1
                                    if (r > 0) TitanBus.onReceiveInt(r, 0, v)
                                } else if (line.isNotEmpty()) {
                                    emitString(rxReg, 0, line)
                                }
                            } else if (lineBuf.length < 256) {
                                lineBuf.append(ch)
                            }
                        }
                    }
                }
            }
        }, "UsbSerialRx").apply { isDaemon = true; start() }
    }

    fun sendRawBytes(bytes: ByteArray): Boolean {
        val out = epOut ?: return false
        val conn = activeConn ?: return false
        return try {
            conn.bulkTransfer(out, bytes, bytes.size, 300) >= 0
        } catch (_: Throwable) {
            false
        }
    }

    fun sendTextLine(text: String): Boolean =
        sendRawBytes((text + "\n").toByteArray(Charsets.UTF_8))

    /** Generic ESC/POS print: init (ESC @) + caller text + feed + partial cut (GS V 66 0). */
    fun printEscPosText(text: String): Boolean {
        val init = byteArrayOf(0x1B, 0x40)
        val body = (text + "\n\n\n").toByteArray(Charsets.UTF_8)
        val cut = byteArrayOf(0x1D, 0x56, 0x42, 0x00)
        val payload = ByteArray(init.size + body.size + cut.size)
        System.arraycopy(init, 0, payload, 0, init.size)
        System.arraycopy(body, 0, payload, init.size, body.size)
        System.arraycopy(cut, 0, payload, init.size + body.size, cut.size)
        return sendRawBytes(payload)
    }

    fun sendMicroSiso(reg: Int, value: Int): Boolean =
        sendRawBytes(SisoWireCodec.encodeMicroSiso(reg, 0, value))

    fun sendFramedString(reg: Int, slot: Int, text: String): Boolean =
        sendRawBytes(SisoWireCodec.encodeFramedString(SisoWireCodec.BUS_DATA, reg, slot, text))

    fun publishConnectedToBus() {
        val entry = connectedEntry ?: return
        emitString(deviceReg, 0, entry)
    }

    fun closeConnection() {
        connectedEntry = null
        connectedName = ""
        isPrinterDevice = false
        emitString(statusReg, 0, "Disconnected")
        running.set(false)
        try { rxThread?.join(300) } catch (_: Throwable) {}
        rxThread = null
        try { activeIface?.let { activeConn?.releaseInterface(it) } } catch (_: Throwable) {}
        try { activeConn?.close() } catch (_: Throwable) {}
        activeIface = null
        activeConn = null
        activeDev = null
        epIn = null
        epOut = null
    }

    fun isConnected(): Boolean = activeConn != null && epOut != null

    private fun emitString(reg: Int, slot: Int, value: String) {
        if (reg == 0 || value.isEmpty()) return
        try {
            TitanBus.txString(reg, slot, value, bankName)
        } catch (e: Throwable) {
            SisoRingTracer.logBankError(bankName, reg, slot, e)
        }
    }

    private fun log(msg: String) {
        SisoRingTracer.record("USB", 0, 0, msg.take(48), bankName)
        try {
            Log.d(TAG, msg)
        } catch (_: Throwable) {
            System.err.println(msg)
        }
    }
}
