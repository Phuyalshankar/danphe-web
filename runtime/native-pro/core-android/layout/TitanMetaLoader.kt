package org.danphe.nativepro.layout

import android.content.Context
import android.util.Log
import android.widget.Toast
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import java.nio.ByteBuffer
import java.nio.ByteOrder

data class ComponentMeta(
    val text: String,
    val action: String,
    val pageNum: Int,
    val targetReg: Int,
    val targetSlot: Int,
    val targetVal: Int,
    val textColorId: Int = 0,
    val textShade: Int = 0,
    val fontSizeSp: Int = 0,
    val fontWeight: Int = 0,
    val textAlign: Int = 0,
    val gradDir: Int = 0,
    val gradFromColorId: Int = 0,
    val gradFromShade: Int = 0,
    val gradToColorId: Int = 0,
    val gradToShade: Int = 0,
    val animType: Int = 0,
    val mdDir: Int = -1,
    val mdWidth: Int = 0,
    val posCode: Int = 0,
    val top: Int = -9999,
    val right: Int = -9999,
    val bottom: Int = -9999,
    val left: Int = -9999,
    val zIndex: Int = 0,
    val isHidden: Int = 0,
    // --- v0x0301: 48-byte tail (zero-filled / defaulted for legacy 33-byte tail) ---
    val scaleFixed: Int = 1000,   // 1000 = 1.0
    val rotateDeg: Int = 0,
    val durationMs: Int = 0,
    val fontFamily: Int = 0,      // 0 default, 1 sans, 2 serif, 3 mono
    val gridCols: Int = 0,        // 0 = not a grid
    val borderStyle: Int = 0,     // 0 solid, 1 dashed, 2 dotted
    val maxWidthDp: Int = 0,      // 0 = no limit
    val letterSpacingFixed: Int = 0, // x100, signed
    val lineHeightFixed: Int = 0,    // x100, 0 = default
    val fxMode: Int = 0,             // DolphinCSS FX mode (high nibble of gradDir byte 13)
    val maxLines: Int = 0            // 0 = unlimited, 1 = truncate/line-clamp-1, 2..15 = line-clamp-N (high nibble of textAlign byte 12)
)

object TitanMetaLoader {
    // The meta record length is version-dependent. Reading the wrong length is a
    // silent 15-byte-per-record drift that corrupts every record after the first,
    // so the version must be the single authority for the tail size.
    private const val TAIL_LEGACY = 33   // v0x0300
    private const val TAIL_V301 = 48     // v0x0301
    private const val VER_V301 = 0x0301

    fun loadComponentMeta(customBytes: ByteArray? = null): List<ComponentMeta> {
        val list = mutableListOf<ComponentMeta>()
        try {
            val bytes = customBytes ?: return list
            val buf = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN)
            val count = buf.short.toInt() and 0xFFFF
            val protocolVer = buf.short.toInt() and 0xFFFF
            val tailSize = if (protocolVer >= VER_V301) TAIL_V301 else TAIL_LEGACY

            for (i in 0 until count) {
                // Never read past the section: a truncated record is a parse
                // error, not a reason to silently shift into the next record.
                if (buf.remaining() < 4 + tailSize) {
                    Log.w("DanphePro", "Meta record $i truncated (ver=0x" +
                        protocolVer.toString(16) + ", tail=$tailSize, remaining=" + buf.remaining() + ")")
                    break
                }
                val textLen = buf.short.toInt() and 0xFFFF
                if (textLen > buf.remaining() - 2 - tailSize) {
                    Log.w("DanphePro", "Meta record $i text length $textLen overruns the section; stopping")
                    break
                }
                val text = if (textLen > 0) {
                    val b = ByteArray(textLen)
                    buf.get(b)
                    String(b, Charsets.UTF_8)
                } else ""

                val actionLen = buf.short.toInt() and 0xFFFF
                if (actionLen > buf.remaining() - tailSize) {
                    Log.w("DanphePro", "Meta record $i action length $actionLen overruns the section; stopping")
                    break
                }
                val action = if (actionLen > 0) {
                    val b = ByteArray(actionLen)
                    buf.get(b)
                    String(b, Charsets.UTF_8)
                } else ""

                val pageNum = buf.get().toInt()
                val targetReg = buf.short.toInt() and 0xFFFF
                val targetSlot = buf.get().toInt() and 0xFF
                val targetVal = buf.int
                val textColorId = buf.get().toInt() and 0xFF
                val textShade = buf.get().toInt() and 0xFF
                val fontSizeSp = buf.get().toInt() and 0xFF
                val fontWeight = buf.get().toInt() and 0xFF
                val rawTextAlign = buf.get().toInt() and 0xFF
                val textAlign = rawTextAlign and 0x0F
                val maxLines = (rawTextAlign ushr 4) and 0x0F
                val rawGradDir = buf.get().toInt() and 0xFF
                val gradDir = rawGradDir and 0x0F
                val fxMode = (rawGradDir ushr 4) and 0x0F
                val gradFromColorId = buf.get().toInt() and 0xFF
                val gradFromShade = buf.get().toInt() and 0xFF
                val gradToColorId = buf.get().toInt() and 0xFF
                val gradToShade = buf.get().toInt() and 0xFF
                val animType = buf.get().toInt() and 0xFF
                val mdDir = buf.get().toInt()
                val mdWidth = buf.short.toInt() and 0xFFFF

                val posCode = buf.get().toInt() and 0xFF
                val topVal = buf.short.toInt()
                val rightVal = buf.short.toInt()
                val bottomVal = buf.short.toInt()
                val leftVal = buf.short.toInt()
                val zIndex = buf.get().toInt() and 0xFF
                val isHidden = buf.get().toInt() and 0xFF

                // v0x0301 tail (bytes 33..47). Legacy v0x0300 sections stop at
                // byte 33 and keep the defaults declared on ComponentMeta.
                var scaleFixed = 1000
                var rotateDeg = 0
                var durationMs = 0
                var fontFamily = 0
                var gridCols = 0
                var borderStyle = 0
                var maxWidthDp = 0
                var letterSpacingFixed = 0
                var lineHeightFixed = 0
                if (tailSize >= TAIL_V301) {
                    scaleFixed = buf.short.toInt() and 0xFFFF
                    rotateDeg = buf.short.toInt()
                    durationMs = buf.short.toInt() and 0xFFFF
                    fontFamily = buf.get().toInt() and 0xFF
                    gridCols = buf.get().toInt() and 0xFF
                    borderStyle = buf.get().toInt() and 0xFF
                    maxWidthDp = buf.short.toInt() and 0xFFFF
                    letterSpacingFixed = buf.short.toInt()
                    lineHeightFixed = buf.short.toInt()
                }

                list.add(
                    ComponentMeta(
                        text = text,
                        action = action,
                        pageNum = pageNum,
                        targetReg = targetReg,
                        targetSlot = targetSlot,
                        targetVal = targetVal,
                        textColorId = textColorId,
                        textShade = textShade,
                        fontSizeSp = fontSizeSp,
                        fontWeight = fontWeight,
                        textAlign = textAlign,
                        gradDir = gradDir,
                        gradFromColorId = gradFromColorId,
                        gradFromShade = gradFromShade,
                        gradToColorId = gradToColorId,
                        gradToShade = gradToShade,
                        animType = animType,
                        mdDir = mdDir,
                        mdWidth = mdWidth,
                        posCode = posCode,
                        top = topVal,
                        right = rightVal,
                        bottom = bottomVal,
                        left = leftVal,
                        zIndex = zIndex,
                        isHidden = isHidden,
                        scaleFixed = scaleFixed,
                        rotateDeg = rotateDeg,
                        durationMs = durationMs,
                        fontFamily = fontFamily,
                        gridCols = gridCols,
                        borderStyle = borderStyle,
                        maxWidthDp = maxWidthDp,
                        letterSpacingFixed = letterSpacingFixed,
                        lineHeightFixed = lineHeightFixed,
                        fxMode = fxMode,
                        maxLines = maxLines
                    )
                )
            }
            if (list.size != count) {
                Log.w("DanphePro", "Meta decode incomplete: $count declared, ${list.size} decoded")
            }
        } catch (e: Exception) {
            Log.e("DanphePro", "Meta load FAILED: ${e.message}")
            return list
        }
        return list
    }

    fun formatRegisterValue(reg: Int, slot: Int, value: Int): String {
        return when (reg) {
            RegSymbols.SENSOR_ACCELEROMETER,
            RegSymbols.SENSOR_GRAVITY,
            RegSymbols.SENSOR_LINEAR_ACCEL -> {
                if (slot == 0) (if (value == 1) "LIVE 120Hz" else "SIMULATED")
                else String.format("%.2f m/s²", value / 1000f)
            }
            RegSymbols.SENSOR_GYROSCOPE -> {
                if (slot == 0) (if (value == 1) "LIVE" else "SIM")
                else String.format("%.2f rad/s", value / 1000f)
            }
            RegSymbols.SENSOR_ROTATION -> {
                when (slot) {
                    1 -> "$value° (Azimuth)"
                    2 -> "$value° (Pitch)"
                    3 -> "$value° (Roll)"
                    else -> "$value°"
                }
            }
            RegSymbols.SENSOR_STEP_COUNTER -> "$value पाइला"
            RegSymbols.SENSOR_STEP_DETECTOR -> if (value == 1) "STEP 🏃" else "STILL"
            RegSymbols.SENSOR_HEART_RATE -> if (value <= 0) "N/A (No Chip)" else "$value BPM"
            RegSymbols.SENSOR_MAGNETIC_FIELD -> if (value == Int.MIN_VALUE) "N/A (No Chip)" else String.format("%.1f µT", value / 10f)
            RegSymbols.SENSOR_PROXIMITY -> {
                if (slot == 1) (if (value == 0) "NEAR (नजिक)" else "FAR (टाढा)")
                else "$value cm"
            }
            RegSymbols.SENSOR_LIGHT -> "$value Lux"
            RegSymbols.SENSOR_PRESSURE -> if (value <= 0) "N/A (No Chip)" else "$value hPa"
            RegSymbols.SENSOR_TEMPERATURE -> if (value == 0) "N/A (No Chip)" else String.format("%.1f °C", value / 10f)
            RegSymbols.SENSOR_HUMIDITY -> if (value <= 0) "N/A (No Chip)" else "$value %"
            RegSymbols.DISPLAY, RegSymbols.AUDIO_MIC, RegSymbols.REG_GAUGE_VOLUME_LEVEL -> "$value%"
            RegSymbols.LOCATION -> {
                when (slot) {
                    0 -> if (value == 1) "GPS Fix Locked" else if (value == 2) "Acquiring GPS..." else "GPS Disabled"
                    1 -> if (value == 0) "Acquiring..." else String.format("%.4f° N", value / 1_000_000.0)
                    2 -> if (value == 0) "Acquiring..." else String.format("%.4f° E", value / 1_000_000.0)
                    3 -> "$value m"
                    4 -> "${(value * 0.036f).toInt()} km/h"
                    5 -> "±$value m"
                    else -> value.toString()
                }
            }
            RegSymbols.LOCATION_SURVEY -> {
                when (slot) {
                    1 -> "$value बिन्दु"
                    2 -> "$value m²"
                    3 -> "$value m"
                    5 -> when (value) { 1 -> "हिँड्दै नाप्दै..."; 2 -> "नाप पूरा"; else -> "तयार" }
                    6 -> {
                        val totalPaisa = (value / 100.0) * 64.0
                        val ropani = (totalPaisa / 64).toInt()
                        val remAanaPaisa = totalPaisa - (ropani * 64)
                        val aana = (remAanaPaisa / 4).toInt()
                        val paisa = (remAanaPaisa % 4).toInt()
                        "$ropani रोपनी $aana आना $paisa पैसा"
                    }
                    7 -> {
                        val totalDhur = (value / 100.0) * 20.0
                        val bigha = (totalDhur / 400).toInt()
                        val rem = totalDhur - (bigha * 400)
                        val kattha = (rem / 20).toInt()
                        val dhur = (rem % 20).toInt()
                        "$bigha बिघा $kattha कठ्ठा $dhur धुर"
                    }
                    else -> value.toString()
                }
            }
            RegSymbols.BATTERY, 0x4401 -> {
                when (slot) {
                    0 -> if (value == 1 || value == 2) "स्वस्थ (Good)" else "सामान्य"
                    1 -> "$value%"
                    2 -> if (value == 1) "चार्ज हुँदैछ ⚡" else "ब्याट्रीमा 🔋"
                    3 -> String.format("%.1f °C", value / 10f)
                    4 -> "${value} mV"
                    else -> "$value%"
                }
            }
            RegSymbols.WIFI, 0x4400 -> {
                when (slot) {
                    0 -> if (value >= 2) "जडान भएको" else if (value == 1) "अन" else "अफ"
                    1 -> "$value dBm"
                    else -> value.toString()
                }
            }
            RegSymbols.CELLULAR -> {
                when (slot) {
                    0 -> if (value == 1) "सक्रिय (Active)" else "निष्क्रिय"
                    1 -> "$value / 4 बार"
                    else -> value.toString()
                }
            }
            RegSymbols.BLUETOOTH -> {
                if (value == 1) "सक्रिय (ON)" else "निष्क्रिय (OFF)"
            }
            else -> value.toString()
        }
    }

    fun handleFormDbAction(context: Context, action: String, reg: Int, formSlotsByReg: Map<Int, Set<Int>>) {
        if (!TitanCppDiskBridge.isAvailable() || reg <= 0) return
        val lower = action.lowercase()
        if (lower.startsWith("db:add:")) {
            val rest = action.substring(7)
            val colon = rest.indexOf(':')
            val listReg = if (colon > 0) rest.substring(0, colon).trim().toIntOrNull() ?: 0 else 0
            if (listReg <= 0 || colon < 0 || colon + 1 >= rest.length) return
            val keys = rest.substring(colon + 1).split(',').map { it.trim() }.filter { it.isNotEmpty() }
            if (keys.isEmpty()) return
            val docId = "${System.currentTimeMillis()}"
            val pairs = ArrayList<String>(keys.size + 1)
            pairs.add("id\u001F$docId")
            val jsonSb = StringBuilder(128).append("{\"_id\":\"").append(docId).append("\",\"id\":\"").append(docId).append('"')
            var hasValue = false
            for (i in keys.indices) {
                val v = TitanBus.getLastString(reg, i + 1)?.trim() ?: ""
                if (v.isNotEmpty()) hasValue = true
                pairs.add("${keys[i]}\u001F$v")
                jsonSb.append(",\"").append(TitanListCodec.escapeJson(keys[i])).append("\":\"").append(TitanListCodec.escapeJson(v)).append('"')
            }
            jsonSb.append('}')
            if (!hasValue) return
            if (TitanCppDiskBridge.nativeAppendRowFields(listReg, pairs.toTypedArray())) {
                for (i in keys.indices) TitanBus.txString(reg, i + 1, "")
                TitanListAdapter.refreshQueryViews("")
                org.danphe.nativepro.bus.TitanHotpatchReceiver.sendTitanCrud(0x2A, "list_$listReg", jsonSb.toString())
                Toast.makeText(context, "💾 नयाँ रेकर्ड सूचीमा थपियो", Toast.LENGTH_SHORT).show()
            }
            return
        }
        val slots = formSlotsByReg[reg] ?: setOf(1)
        when (lower) {
            "db:save", "db:update" -> {
                var savedCount = 0
                for (slot in slots) {
                    val v = TitanBus.getLastString(reg, slot) ?: ""
                    if (TitanCppDiskBridge.nativePutKV("$reg:$slot", v, reg, slot, 0)) savedCount++
                }
                Toast.makeText(context, "💾 C++ DataIO मा सेभ भयो ($savedCount)", Toast.LENGTH_SHORT).show()
            }
            "db:get", "db:load" -> {
                for (slot in slots) {
                    val v = TitanCppDiskBridge.nativeGetKV("$reg:$slot")
                    if (v != null) TitanBus.txString(reg, slot, v)
                }
                Toast.makeText(context, "📂 C++ DataIO बाट लोड भयो", Toast.LENGTH_SHORT).show()
            }
            "db:delete" -> {
                for (slot in slots) {
                    TitanCppDiskBridge.nativeDeleteKV("$reg:$slot")
                    TitanBus.txString(reg, slot, "")
                }
                Toast.makeText(context, "🗑️ C++ DataIO बाट मेटाइयो", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun hydrateSavedFormsFromCppDisk(formSlotsByReg: Map<Int, Set<Int>>) {
        if (!TitanCppDiskBridge.isAvailable()) return
        for ((reg, slots) in formSlotsByReg) {
            for (slot in slots) {
                val saved = TitanCppDiskBridge.nativeGetKV("$reg:$slot")
                if (saved != null) TitanBus.txString(reg, slot, saved)
            }
        }
    }

    fun subtreeEnd(layoutBytes: ByteArray, compCount: Int, idx: Int): Int {
        var cursor = idx + 1
        var rem = ComponentHeader24.decode(layoutBytes, idx * 24).childCount
        while (rem > 0 && cursor < compCount) {
            val ch = ComponentHeader24.decode(layoutBytes, cursor * 24)
            rem = rem - 1 + ch.childCount
            cursor++
        }
        return cursor
    }

    fun collectSelectOptions(
        layoutBytes: ByteArray,
        compCount: Int,
        metaList: List<ComponentMeta?>,
        idx: Int,
        childCount: Int
    ): List<String> {
        val options = mutableListOf<String>()
        if (childCount <= 0) return options
        val end = subtreeEnd(layoutBytes, compCount, idx)
        for (j in (idx + 1) until end) {
            val ch = ComponentHeader24.decode(layoutBytes, j * 24)
            if (ch.opcode == 0x39 && j < metaList.size) {
                metaList[j]?.text?.takeIf { it.isNotEmpty() }?.let { options.add(it) }
            }
        }
        return options
    }

    fun buildListTemplates(
        layoutBytes: ByteArray,
        compCount: Int,
        metaList: List<ComponentMeta?>,
        startIdx: Int,
        childCount: Int
    ): Triple<List<ComponentHeader24>, List<ListTemplateMeta?>, Int> {
        val subHeaders = mutableListOf<ComponentHeader24>()
        val subMetas = mutableListOf<ListTemplateMeta?>()
        var rem = childCount
        var cursor = startIdx + 1
        while (rem > 0 && cursor < compCount) {
            val ch = ComponentHeader24.decode(layoutBytes, cursor * 24)
            val cm = if (cursor < metaList.size) metaList[cursor] else null
            subHeaders.add(ch)
            subMetas.add(cm?.let {
                ListTemplateMeta(
                    text = it.text, action = it.action, targetReg = it.targetReg, targetSlot = it.targetSlot,
                    textColorId = it.textColorId, textShade = it.textShade, fontSizeSp = it.fontSizeSp,
                    fontWeight = it.fontWeight, textAlign = it.textAlign, maxLines = it.maxLines
                )
            })
            rem = rem - 1 + ch.childCount
            cursor++
        }
        return Triple(subHeaders, subMetas, cursor - 1)
    }
}
