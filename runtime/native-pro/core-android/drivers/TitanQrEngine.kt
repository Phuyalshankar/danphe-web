package org.danphe.nativepro.drivers

import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.view.Gravity
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.ui.QrScannerActivity
import java.util.EnumMap

/**
 * TitanQrEngine.kt
 * 100% Zero-JSON, Zero-Regex Native Dynamic QR Engine (0x0179 BARCODE_SCANNER).
 * - Encodes any dynamic payload into a crisp QR Bitmap
 * - Decodes live Camera2 YUV frames
 * - Auto-pairs HTTP/Danphe endpoints with TitanDeviceFinder
 */
object TitanQrEngine {

    private val decodeHints = EnumMap<DecodeHintType, Any>(DecodeHintType::class.java).apply {
        put(DecodeHintType.POSSIBLE_FORMATS, listOf(BarcodeFormat.QR_CODE))
        put(DecodeHintType.TRY_HARDER, true)
    }

    fun encodeQrBitmap(payload: String, sizePx: Int = 640): Bitmap? {
        if (payload.isBlank()) return null
        return try {
            val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, sizePx, sizePx)
            val w = matrix.width
            val h = matrix.height
            val pixels = IntArray(w * h)
            for (y in 0 until h) {
                val offset = y * w
                for (x in 0 until w) {
                    pixels[offset + x] = if (matrix.get(x, y)) Color.BLACK else Color.WHITE
                }
            }
            Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
                setPixels(pixels, 0, w, 0, 0, w, h)
            }
        } catch (_: Throwable) {
            null
        }
    }

    fun decodeQrYuv(yPlane: ByteArray, width: Int, height: Int): String? {
        if (yPlane.isEmpty() || width <= 0 || height <= 0) return null
        return try {
            val source = PlanarYUVLuminanceSource(
                yPlane, width, height, 0, 0, width, height, false
            )
            val bitmap = BinaryBitmap(HybridBinarizer(source))
            val reader = MultiFormatReader().apply { setHints(decodeHints) }
            reader.decodeWithState(bitmap).text
        } catch (_: Throwable) {
            null
        }
    }

    fun buildDynamicPairPayload(context: Context): String {
        TitanDeviceManager.initialize(context.applicationContext)
        val ip = TitanDeviceManager.localIp
        val id = Uri.encode(TitanDeviceManager.deviceId)
        val model = Uri.encode(TitanDeviceManager.model)
        return "http://$ip:9090/?peer=$id&model=$model&tcp=9091&udp=9093"
    }

    fun launchScanner(context: Context) {
        val intent = Intent(context, QrScannerActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    fun showQrDialog(context: Context, payload: String, title: String = "Danphe Dynamic QR") {
        val bmp = encodeQrBitmap(payload) ?: run {
            Toast.makeText(context, "QR encode failed", Toast.LENGTH_SHORT).show()
            return
        }
        val box = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(40, 32, 40, 24)
        }
        val img = ImageView(context).apply {
            setImageBitmap(bmp)
            adjustViewBounds = true
            layoutParams = LinearLayout.LayoutParams(600, 600)
        }
        val caption = TextView(context).apply {
            text = payload
            textSize = 12f
            gravity = Gravity.CENTER
            setPadding(0, 20, 0, 0)
        }
        box.addView(img)
        box.addView(caption)

        AlertDialog.Builder(context)
            .setTitle(title)
            .setView(box)
            .setPositiveButton("Share") { _, _ ->
                TitanBus.txString(RegSymbols.INTENT_USER_ACTIONS, 2, payload)
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun handleScannedPayload(context: Context, raw: String) {
        val clean = raw.trim()
        if (clean.isEmpty()) return

        // Publish raw scanned payload to 0x0179 (BARCODE_SCANNER)
        TitanBus.txString(RegSymbols.BARCODE_SCANNER, 0, clean)
        TitanBus.tx(RegSymbols.BARCODE_SCANNER, 1, 1)

        if (clean.startsWith("DOLP1:") || clean.startsWith("DOLPHEX:") ||
            ((clean.startsWith("http://") || clean.startsWith("https://")) && clean.substringBefore('?').endsWith(".dolp"))
        ) {
            org.danphe.nativepro.ui.DolpPasteLoader.applyTextPayload(context, clean)
            return
        }

        if (clean.startsWith("http://") || clean.startsWith("https://") || clean.startsWith("danphe://")) {
            val normalized = if (clean.startsWith("danphe://")) {
                "http://" + clean.substring("danphe://".length)
            } else clean
            TitanDeviceFinder.registerQrEndpoint(normalized)
            TitanDeviceFinder.getDevice(context)
            Toast.makeText(context, "QR Paired: $normalized", Toast.LENGTH_SHORT).show()
            return
        }

        if (TitanCppDiskBridge.isAvailable()) {
            try {
                TitanCppDiskBridge.nativePutKV(
                    "qr:last_scan", clean, RegSymbols.BARCODE_SCANNER, 0, 0
                )
            } catch (_: Throwable) {}
        }
        TitanDeviceFinder.registerQrEndpoint(clean)
        Toast.makeText(context, "QR Paired: $clean", Toast.LENGTH_SHORT).show()
    }
}
