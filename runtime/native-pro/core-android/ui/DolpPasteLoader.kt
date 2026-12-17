package org.danphe.nativepro.ui

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.danphe.nativepro.drivers.DolpLicenseManager
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.os.PanelKioskController
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * DolpPasteLoader.kt
 * Danphe-Native Pro — Zero-Hardcode .dolp Paste, Pull & File Loader.
 *
 * Accepts:
 *  - Pasted `DOLP1:<base64>` token from Dashboard "Copy .dolp Token"
 *  - Pasted `DOLPHEX:<hex>` payload or raw Base64 `.dolp` payload
 *  - HTTP/HTTPS/danphe URL (`http://<ip>:9090/dolp/<name>.dolp` or `<ip>:<port>`)
 *  - Local / USB `.dolp` file via Android Storage Access Framework or VIEW intent
 */
object DolpPasteLoader {

    const val REQ_PICK_DOLP = 9182
    private const val ACTIVE_DOLP_FILE = "active_app.dolp"
    private const val ACTIVE_NAME_FILE = "active_dolp_name.txt"
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    var onDolpReloaded: ((ByteArray, ByteArray) -> Unit)? = null

    fun activeLabel(context: Context): String {
        val f = File(context.filesDir, ACTIVE_NAME_FILE)
        if (f.exists()) {
            val txt = try { f.readText().trim() } catch (_: Throwable) { "" }
            if (txt.isNotEmpty() && File(context.filesDir, ACTIVE_DOLP_FILE).exists()) return txt
        }
        return "Built-in assets/app.dolp"
    }

    fun loadStartupDolpBytes(context: Context): ByteArray? {
        val licKey = DolpLicenseManager.resolveRuntimeKey(context)
        val fp = DolpLicenseManager.deviceFingerprint(context)
        val saved = File(context.filesDir, ACTIVE_DOLP_FILE)
        if (saved.exists() && saved.length() >= 24L) {
            try {
                val res = DolpLicenseManager.verifyAndUnwrap(saved.readBytes(), licKey, fp)
                if (res.valid && res.payloadBytes != null) return res.payloadBytes
            } catch (_: Throwable) {}
        }
        return try {
            val assetBytes = context.assets.open("app.dolp").use { it.readBytes() }
            val res = DolpLicenseManager.verifyAndUnwrap(assetBytes, licKey, fp)
            res.payloadBytes
        } catch (_: Throwable) {
            null
        }
    }

    fun attachCornerTrigger(activity: Activity) {
        if (PanelKioskController.isBootEnabled(activity)) return
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        val existing = contentRoot.findViewWithTag<View>("danphe_dolp_pill")
        if (existing != null) return

        val d = activity.resources.displayMetrics.density
        val pill = TextView(activity).apply {
            tag = "danphe_dolp_pill"
            text = ".dolp"
            textSize = 10.5f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.rgb(56, 189, 248))
            gravity = Gravity.CENTER
            alpha = 0.82f
            setPadding((10 * d).toInt(), (5 * d).toInt(), (10 * d).toInt(), (5 * d).toInt())
            background = GradientDrawable().apply {
                setColor(Color.argb(215, 15, 23, 42))
                cornerRadius = 14f * d
                setStroke((1 * d).toInt(), Color.rgb(56, 189, 248))
            }
            setOnClickListener { showDialog(activity) }
            setOnLongClickListener {
                NativeTopRail.open()
                true
            }
        }
        val lp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM or Gravity.END
        ).apply {
            rightMargin = (12 * d).toInt()
            // Sit above the pinned tabbar (~64dp) instead of overlapping it.
            bottomMargin = (76 * d).toInt()
        }
        contentRoot.addView(pill, lp)
    }

    fun showDialog(activity: Activity) {
        val d = activity.resources.displayMetrics.density
        val wrap = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((16 * d).toInt(), (12 * d).toInt(), (16 * d).toInt(), (8 * d).toInt())
            setBackgroundColor(Color.rgb(15, 23, 42))
        }

        val info = TextView(activity).apply {
            text = "Active: ${activeLabel(activity)}\nDevice ID: ${DolpLicenseManager.deviceFingerprint(activity)}"
            textSize = 11.5f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.rgb(148, 163, 184))
            setPadding(0, 0, 0, (10 * d).toInt())
        }
        wrap.addView(info)

        val clipTxt = readClipboardDolpCandidate(activity)
        val input = EditText(activity).apply {
            hint = "Paste DOLP1:... token, http://.../app.dolp URL, or ip:port"
            setHintTextColor(Color.rgb(100, 116, 139))
            setTextColor(Color.rgb(56, 189, 248))
            textSize = 11.5f
            typeface = Typeface.MONOSPACE
            minLines = 3
            maxLines = 6
            gravity = Gravity.TOP or Gravity.START
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            setPadding((10 * d).toInt(), (10 * d).toInt(), (10 * d).toInt(), (10 * d).toInt())
            background = GradientDrawable().apply {
                setColor(Color.rgb(2, 6, 23))
                cornerRadius = 8f * d
                setStroke((1 * d).toInt(), Color.rgb(51, 65, 85))
            }
            if (clipTxt.isNotEmpty()) setText(clipTxt)
        }
        wrap.addView(input, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        val actionsRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, (10 * d).toInt(), 0, (4 * d).toInt())
        }

        fun makeChipBtn(title: String, col: Int, onTap: () -> Unit): Button {
            return Button(activity).apply {
                text = title
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                setTextColor(Color.WHITE)
                isAllCaps = false
                setPadding((8 * d).toInt(), (4 * d).toInt(), (8 * d).toInt(), (4 * d).toInt())
                background = GradientDrawable().apply {
                    setColor(col)
                    cornerRadius = 8f * d
                }
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    rightMargin = (6 * d).toInt()
                }
                setOnClickListener { onTap() }
            }
        }

        val dlgHolder = arrayOfNulls<AlertDialog>(1)

        actionsRow.addView(makeChipBtn("Paste", Color.rgb(30, 58, 138)) {
            val cb = readClipboardText(activity)
            if (cb.isEmpty()) {
                toast(activity, "Clipboard is empty")
            } else {
                input.setText(cb)
                toast(activity, "Pasted ${cb.length} chars")
            }
        })
        actionsRow.addView(makeChipBtn("Browse .dolp", Color.rgb(15, 118, 110)) {
            dlgHolder[0]?.dismiss()
            launchFilePicker(activity)
        })
        actionsRow.addView(makeChipBtn("Reset Built-in", Color.rgb(127, 29, 29)) {
            dlgHolder[0]?.dismiss()
            resetToBuiltIn(activity)
        }.apply {
            (layoutParams as LinearLayout.LayoutParams).rightMargin = 0
        })
        wrap.addView(actionsRow)

        val dlg = AlertDialog.Builder(activity)
            .setTitle("Load / Paste .dolp App")
            .setView(wrap)
            .setPositiveButton("Load & Run") { _, _ ->
                applyTextPayload(activity, input.text?.toString() ?: "")
            }
            .setNegativeButton("Close", null)
            .create()
        dlgHolder[0] = dlg
        dlg.show()
    }

    fun launchFilePicker(activity: Activity) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        try {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, REQ_PICK_DOLP)
        } catch (_: Throwable) {
            toast(activity, "File picker unavailable")
        }
    }

    fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQ_PICK_DOLP) return false
        if (resultCode != Activity.RESULT_OK || data?.data == null) return true
        handleIncomingUri(activity, data.data!!)
        return true
    }

    fun handleIncomingUri(activity: Activity, uri: Uri) {
        Thread {
            try {
                val bytes = activity.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                if (bytes == null || bytes.size < 24) {
                    toast(activity, "Selected file is not a valid .dolp")
                    return@Thread
                }
                val seg = uri.lastPathSegment?.substringAfterLast('/')?.trim().orEmpty()
                val label = if (seg.endsWith(".dolp")) seg else "file:${seg.ifEmpty { "picked.dolp" }}"
                verifyPersistAndApply(activity, bytes, label)
            } catch (e: Throwable) {
                toast(activity, "File load error: ${e.message}")
            }
        }.start()
    }

    fun applyTextPayload(context: Context, raw: String) {
        val clean = raw.trim()
        if (clean.isEmpty()) {
            toast(context, "Paste a DOLP1 token or .dolp URL first")
            return
        }

        if (clean.startsWith("DOLP1:")) {
            val b64 = clean.substring(6).trim()
            val decoded = try { Base64.decode(b64, Base64.DEFAULT) } catch (_: Throwable) { null }
            if (decoded == null || decoded.size < 24) {
                toast(context, "Invalid DOLP1 Base64 payload")
                return
            }
            Thread { verifyPersistAndApply(context, decoded, "pasted:DOLP1 (${decoded.size}B)") }.start()
            return
        }

        if (clean.startsWith("DOLPHEX:")) {
            val hexBytes = decodeHex(clean.substring(8).trim())
            if (hexBytes == null || hexBytes.size < 24) {
                toast(context, "Invalid DOLPHEX payload")
                return
            }
            Thread { verifyPersistAndApply(context, hexBytes, "pasted:HEX (${hexBytes.size}B)") }.start()
            return
        }

        val asUrl = normalizeDolpUrl(clean)
        if (asUrl != null) {
            Thread {
                try {
                    val conn = (URL(asUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 5000
                        readTimeout = 8000
                        requestMethod = "GET"
                    }
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        toast(context, "Download failed (HTTP $code)")
                        conn.disconnect()
                        return@Thread
                    }
                    val bytes = conn.inputStream.use { it.readBytes() }
                    conn.disconnect()
                    val label = asUrl.substringAfterLast('/').ifEmpty { "app.dolp" }
                    verifyPersistAndApply(context, bytes, label)
                } catch (e: Throwable) {
                    toast(context, "Pull failed: ${e.message}")
                }
            }.start()
            return
        }

        val rawB64 = try { Base64.decode(clean, Base64.DEFAULT) } catch (_: Throwable) { null }
        if (rawB64 != null && rawB64.size >= 24) {
            Thread { verifyPersistAndApply(context, rawB64, "pasted:raw (${rawB64.size}B)") }.start()
        } else {
            toast(context, "Unrecognized .dolp token or URL")
        }
    }

    fun resetToBuiltIn(context: Context) {
        try {
            File(context.filesDir, ACTIVE_DOLP_FILE).delete()
            File(context.filesDir, ACTIVE_NAME_FILE).delete()
            val assetBytes = context.assets.open("app.dolp").use { it.readBytes() }
            val licKey = DolpLicenseManager.resolveRuntimeKey(context)
            val res = DolpLicenseManager.verifyAndUnwrap(assetBytes, licKey, DolpLicenseManager.deviceFingerprint(context))
            val payload = res.payloadBytes ?: return
            TitanCppDiskBridge.ensureLoaded()
            val parsed = TitanCppDiskBridge.nativeParseDolp(payload) ?: return
            if (parsed.size >= 2 && parsed[0].isNotEmpty()) {
                mainHandler.post {
                    onDolpReloaded?.invoke(parsed[0], parsed[1])
                    Toast.makeText(context, "Reset to built-in app.dolp", Toast.LENGTH_SHORT).show()
                }
            }
        } catch (e: Throwable) {
            toast(context, "Reset failed: ${e.message}")
        }
    }

    private fun verifyPersistAndApply(context: Context, rawBytes: ByteArray, label: String) {
        if (rawBytes.size < 24) {
            toast(context, "File too small to be a .dolp bundle")
            return
        }
        val licKey = DolpLicenseManager.resolveRuntimeKey(context)
        val fp = DolpLicenseManager.deviceFingerprint(context)
        val licRes = DolpLicenseManager.verifyAndUnwrap(rawBytes, licKey, fp, requireSigned = false)
        if (!licRes.valid || licRes.payloadBytes == null) {
            toast(context, "DOLP License Rejected: ${licRes.reason}")
            return
        }
        TitanCppDiskBridge.ensureLoaded()
        val parsed = TitanCppDiskBridge.nativeParseDolp(licRes.payloadBytes)
        if (parsed == null || parsed.size < 2 || parsed[0].isEmpty()) {
            toast(context, "Corrupt .dolp layout payload")
            return
        }

        val tmp = File(context.filesDir, "$ACTIVE_DOLP_FILE.tmp")
        val target = File(context.filesDir, ACTIVE_DOLP_FILE)
        tmp.writeBytes(rawBytes)
        tmp.renameTo(target)
        File(context.filesDir, ACTIVE_NAME_FILE).writeText(label)

        val tierName = when (licRes.tier) {
            DolpLicenseManager.TIER_FLEET -> "FLEET"
            DolpLicenseManager.TIER_COMMERCIAL -> "PRO"
            else -> "DEMO"
        }
        val nodes = parsed[0].size / 24
        mainHandler.post {
            onDolpReloaded?.invoke(parsed[0], parsed[1])
            Toast.makeText(context, "Loaded $label ($tierName · $nodes nodes)", Toast.LENGTH_SHORT).show()
        }
    }

    internal fun normalizeDolpUrl(raw: String): String? {
        val url = when {
            raw.startsWith("http://") || raw.startsWith("https://") -> raw
            raw.startsWith("danphe://") -> "http://" + raw.substring(9)
            !raw.contains(' ') && !raw.startsWith("DOLP") && raw.length <= 64 && hasNumericPort(raw) -> "http://$raw"
            else -> return null
        }
        val withoutQuery = url.substringBefore('?')
        val pathPart = withoutQuery.substringAfter("://").substringAfter('/', "")
        return if (pathPart.endsWith(".dolp")) url
        else if (pathPart.isEmpty()) url.trimEnd('/') + "/app.dolp"
        else url
    }

    private fun hasNumericPort(raw: String): Boolean {
        val colon = raw.lastIndexOf(':')
        if (colon <= 0 || colon >= raw.length - 1) return false
        val portPart = raw.substring(colon + 1).substringBefore('/')
        return portPart.isNotEmpty() && portPart.all { it in '0'..'9' }
    }

    private fun readClipboardText(context: Context): String {
        return try {
            val mgr = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return ""
            val item = mgr.primaryClip?.getItemAt(0) ?: return ""
            item.coerceToText(context)?.toString()?.trim() ?: ""
        } catch (_: Throwable) {
            ""
        }
    }

    private fun readClipboardDolpCandidate(context: Context): String {
        val txt = readClipboardText(context)
        if (txt.startsWith("DOLP1:") || txt.startsWith("DOLPHEX:") ||
            txt.startsWith("http://") || txt.startsWith("https://") || txt.endsWith(".dolp")
        ) return txt
        return ""
    }

    internal fun decodeHex(hex: String): ByteArray? {
        val sb = StringBuilder(hex.length)
        for (ch in hex) {
            if (!ch.isWhitespace()) sb.append(ch)
        }
        val s = sb.toString()
        if (s.length < 48 || s.length % 2 != 0) return null
        val out = ByteArray(s.length / 2)
        for (i in out.indices) {
            val hi = Character.digit(s[i * 2], 16)
            val lo = Character.digit(s[i * 2 + 1], 16)
            if (hi < 0 || lo < 0) return null
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }

    private fun toast(context: Context, msg: String) {
        mainHandler.post { Toast.makeText(context, msg, Toast.LENGTH_SHORT).show() }
    }
}
