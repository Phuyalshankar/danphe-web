package org.danphe.nativepro.ui.panel

import android.graphics.Color
import org.danphe.nativepro.bus.TitanBus

/**
 * PanelSpecParser.kt
 * Zero-Regex, Zero-JSON metadata parser & subscription bag for 0x58..0x5E native views.
 */
object PanelSpecParser {

    fun unescape(s: String): String {
        if (!s.contains('%')) return s
        return s.replace("%3D", "=").replace("%3B", ";").replace("%25", "%")
    }

    fun parseKv(spec: String): HashMap<String, String> {
        val map = HashMap<String, String>()
        if (spec.isEmpty()) return map
        var start = 0
        val n = spec.length
        while (start <= n) {
            val semi = spec.indexOf(';', start)
            val end = if (semi < 0) n else semi
            val eq = spec.indexOf('=', start)
            if (eq > start && eq < end) {
                val k = spec.substring(start, eq).trim()
                val v = unescape(spec.substring(eq + 1, end))
                if (k.isNotEmpty()) map[k] = v
            }
            if (semi < 0) break
            start = semi + 1
        }
        return map
    }

    fun parseColor(str: String?, fallback: Int = Color.rgb(56, 189, 248)): Int {
        if (str.isNullOrBlank()) return fallback
        val clean = str.trim()
        return try {
            if (clean.startsWith("#")) {
                Color.parseColor(clean)
            } else if (clean.startsWith("0x") || clean.startsWith("0X")) {
                clean.substring(2).toLong(16).toInt()
            } else {
                clean.toIntOrNull() ?: fallback
            }
        } catch (_: Throwable) {
            fallback
        }
    }

    fun parseThresholds(raw: String?): List<Pair<Float, Int>> {
        if (raw.isNullOrBlank()) return emptyList()
        val out = ArrayList<Pair<Float, Int>>()
        for (item in raw.split(',')) {
            if (item.isBlank()) continue
            val parts = item.split(':')
            val thVal = parts.getOrNull(0)?.trim()?.toFloatOrNull() ?: continue
            val p1 = parts.getOrNull(1)?.trim() ?: ""
            val p2 = parts.getOrNull(2)?.trim() ?: ""
            val colorToken = if (p1.startsWith("#") || p1.startsWith("0x", true)) p1 else p2.ifEmpty { p1 }
            val thColor = parseColor(colorToken, Color.rgb(245, 158, 11))
            out.add(thVal to thColor)
        }
        out.sortBy { it.first }
        return out
    }

    fun parseStringTable(raw: String?): Array<String> {
        if (raw.isNullOrEmpty() || !raw.startsWith("strs:")) return emptyArray()
        val body = raw.substring(5)
        if (body.isEmpty()) return emptyArray()
        val parts = body.split('\u001f')
        return Array(parts.size) { i -> parts[i].replace("\\x7c", "|") }
    }

    fun parseIntList(raw: String?): IntArray {
        if (raw.isNullOrBlank()) return IntArray(0)
        val parts = raw.split(',')
        val out = IntArray(parts.size)
        var count = 0
        for (p in parts) {
            val v = p.trim().toIntOrNull()
            if (v != null) out[count++] = v
        }
        return if (count == out.size) out else out.copyOf(count)
    }

    fun formatCompact(value: Float): String {
        val abs = kotlin.math.abs(value)
        return when {
            abs >= 1000000f -> String.format("%.2fM", value / 1000000f)
            abs >= 10000f -> String.format("%.1fk", value / 1000f)
            kotlin.math.abs(value - value.toInt().toFloat()) < 0.01f -> value.toInt().toString()
            else -> String.format("%.1f", value)
        }
    }

    class SubBag {
        private val subs = ArrayList<TitanBus.Subscription>()
        fun track(sub: TitanBus.Subscription) { subs.add(sub) }
        fun clear() {
            for (s in subs) s.unsubscribe()
            subs.clear()
        }
    }
}
