package org.danphe.nativepro.bus

import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.drivers.RegSymbols

/**
 * TitanSisoWire.kt
 * Danphe-Native Pro — Pure Zero-JSON SISO1 Wire Codec (1:1 parity with dolphin-server siso_wire.hpp)
 *
 * Frame tags:
 *   S|status|ok|engine
 *   M|method|path|tenant|token
 *   K|key|strVal   |  N|key|numVal   |  L|key|bool(1/0)   |  Z|key|
 *   B|section
 *   C|col0|col1...
 *   T|t0|t1...
 *   R|v0|v1...
 *   A|rowIdx|key|v0|v1...
 *   W|domHex|parHex|subHex|slot|type(i/f/s)|val
 */
object TitanSisoWire {

    data class SisoResponse(
        val status: Int,
        val ok: Boolean,
        val engine: String,
        val kv: Map<String, String>,
        val sections: Map<String, List<Map<String, String>>>,
        val wireEvents: List<String>,
        val raw: String = ""
    )

    fun escape(input: String): String {
        val sb = StringBuilder(input.length + 8)
        for (c in input) {
            when (c) {
                '\\' -> sb.append("\\\\")
                '|' -> sb.append("\\p")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> sb.append(c)
            }
        }
        return sb.toString()
    }

    fun splitLine(line: String): List<String> {
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var i = 0
        while (i < line.length) {
            val c = line[i]
            if (c == '\\' && i + 1 < line.length) {
                i++
                when (val nx = line[i]) {
                    '\\' -> cur.append('\\')
                    'p' -> cur.append('|')
                    'n' -> cur.append('\n')
                    'r' -> cur.append('\r')
                    't' -> cur.append('\t')
                    else -> cur.append(nx)
                }
            } else if (c == '|') {
                out.add(cur.toString())
                cur.setLength(0)
            } else if (c != '\r') {
                cur.append(c)
            }
            i++
        }
        out.add(cur.toString())
        return out
    }

    fun isSisoWire(raw: String): Boolean {
        val trimmed = raw.trimStart()
        if (trimmed.isEmpty()) return false
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) return false
        return trimmed.startsWith("S|") || trimmed.startsWith("K|") ||
            trimmed.startsWith("N|") || trimmed.startsWith("L|") ||
            trimmed.startsWith("B|") || trimmed.startsWith("W|") ||
            trimmed.startsWith("M|")
    }

    fun encodeKvPayload(pairs: List<Pair<String, String>>): String {
        val sb = StringBuilder()
        for ((k, v) in pairs) {
            if (k.isBlank()) continue
            sb.append("K|").append(escape(k)).append('|').append(escape(v)).append('\n')
        }
        return sb.toString()
    }

    fun encodeSisoEntityRequest(
        op: String,
        entity: String,
        docId: String = "",
        cols: String = "",
        fields: List<Pair<String, String>> = emptyList(),
        fieldTypes: Map<String, String> = emptyMap(),
        limit: Int = 250
    ): String {
        val normOp = when (op.trim().lowercase()) {
            "add", "create", "put", "insert" -> "PUT"
            "save", "update", "patch", "edit", "flip" -> "PATCH"
            "delete", "del", "remove" -> "DEL"
            else -> "FIND"
        }
        val sb = StringBuilder()
        sb.append("K|entity|").append(escape(entity.trim())).append('\n')
        sb.append("K|op|").append(normOp).append('\n')
        if (cols.isNotBlank()) {
            sb.append("K|cols|").append(escape(cols.trim())).append('\n')
        }
        if (normOp == "FIND" && limit > 0) {
            sb.append("N|limit|").append(limit).append('\n')
        }
        val effectiveId = docId.trim().ifEmpty {
            fields.firstOrNull { it.first.trim() == "id" }?.second?.trim().orEmpty()
        }
        if (effectiveId.isNotEmpty() && (normOp == "PATCH" || normOp == "DEL" || normOp == "FIND")) {
            val isInt = effectiveId.toLongOrNull() != null
            sb.append(if (isInt) "N|w_id|" else "K|w_id|")
                .append(if (isInt) effectiveId else escape(effectiveId))
                .append('\n')
        }
        if (normOp == "PUT" || normOp == "PATCH") {
            for ((kRaw, vRaw) in fields) {
                val k = kRaw.trim()
                if (k.isEmpty() || k == "id") continue
                val fType = fieldTypes[k]?.trim()?.lowercase().orEmpty()
                when (fType) {
                    "number", "int", "float" -> {
                        val num = vRaw.trim()
                        if (num.toDoubleOrNull() != null) {
                            sb.append("N|f_").append(escape(k)).append('|').append(num).append('\n')
                        } else if (num.isEmpty()) {
                            sb.append("N|f_").append(escape(k)).append("|0\n")
                        } else {
                            sb.append("K|f_").append(escape(k)).append('|').append(escape(vRaw)).append('\n')
                        }
                    }
                    "bool", "switch", "toggle" -> {
                        val b = if (vRaw == "1" || vRaw.equals("true", true)) "1" else "0"
                        sb.append("L|f_").append(escape(k)).append('|').append(b).append('\n')
                    }
                    else -> {
                        sb.append("K|f_").append(escape(k)).append('|').append(escape(vRaw)).append('\n')
                    }
                }
            }
        }
        return sb.toString()
    }

    fun encodeRpcRequest(
        method: String,
        path: String,
        tenant: String,
        token: String,
        bodyPayload: String
    ): String {
        val sb = StringBuilder()
        sb.append("M|").append(escape(method)).append('|')
            .append(escape(path)).append('|')
            .append(escape(tenant)).append('|')
            .append(escape(token)).append('\n')
        if (bodyPayload.isNotEmpty()) {
            if (isSisoWire(bodyPayload)) {
                sb.append(bodyPayload)
                if (!bodyPayload.endsWith("\n")) sb.append('\n')
            } else if (!bodyPayload.trimStart().startsWith("{")) {
                for (pair in bodyPayload.split('&')) {
                    val eq = pair.indexOf('=')
                    if (eq <= 0) continue
                    val k = try { java.net.URLDecoder.decode(pair.substring(0, eq), "UTF-8") } catch (_: Throwable) { pair.substring(0, eq) }
                    val v = try { java.net.URLDecoder.decode(pair.substring(eq + 1), "UTF-8") } catch (_: Throwable) { pair.substring(eq + 1) }
                    sb.append("K|").append(escape(k)).append('|').append(escape(v)).append('\n')
                }
            }
        }
        return sb.toString()
    }

    fun kvPairsToSiso(rawPairs: String): String {
        val pairs = ArrayList<Pair<String, String>>()
        for (pair in rawPairs.split(',')) {
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val k = pair.substring(0, eq).trim()
            val v = pair.substring(eq + 1).trim()
            if (k.isNotEmpty()) pairs.add(k to v)
        }
        return encodeKvPayload(pairs)
    }

    fun decodeResponse(raw: String): SisoResponse {
        var status = 200
        var ok = true
        var engine = "siso"
        val kv = LinkedHashMap<String, String>()
        val sections = LinkedHashMap<String, MutableList<MutableMap<String, String>>>()
        val wireEvents = ArrayList<String>()

        var curSection = "rows"
        var curCols: List<String> = emptyList()

        for (line in raw.split('\n')) {
            if (line.isBlank()) continue
            val f = splitLine(line)
            if (f.isEmpty()) continue
            when (f[0]) {
                "S" -> {
                    status = f.getOrNull(1)?.toIntOrNull() ?: 200
                    ok = (f.getOrNull(2) == "1") || (status in 200..299)
                    engine = f.getOrNull(3) ?: "siso"
                }
                "K", "N" -> {
                    if (f.size >= 3) kv[f[1]] = f[2]
                }
                "L" -> {
                    if (f.size >= 3) kv[f[1]] = if (f[2] == "1") "true" else "false"
                }
                "Z" -> {
                    if (f.size >= 2) kv.remove(f[1])
                }
                "B" -> {
                    curSection = f.getOrNull(1) ?: "rows"
                    sections.getOrPut(curSection) { ArrayList() }
                    curCols = emptyList()
                }
                "C" -> {
                    curCols = if (f.size > 1) f.subList(1, f.size) else emptyList()
                }
                "R" -> {
                    if (curCols.isNotEmpty()) {
                        val rowMap = LinkedHashMap<String, String>()
                        for (i in curCols.indices) {
                            val col = curCols[i]
                            if (col.isNotEmpty()) rowMap[col] = f.getOrNull(i + 1) ?: ""
                        }
                        sections.getOrPut(curSection) { ArrayList() }.add(rowMap)
                    }
                }
                "A" -> {
                    val rIdx = f.getOrNull(1)?.toIntOrNull()
                    val key = f.getOrNull(2)
                    val list = sections[curSection]
                    if (rIdx != null && key != null && list != null && rIdx in list.indices) {
                        list[rIdx][key] = if (f.size > 3) f.subList(3, f.size).joinToString(",") else ""
                    }
                }
                "W" -> {
                    wireEvents.add(line)
                    ingestWireLine(line)
                }
            }
        }
        return SisoResponse(status, ok, engine, kv, sections, wireEvents, raw)
    }

    fun ingestWireLine(line: String): Boolean {
        val f = splitLine(line)
        if (f.isEmpty() || f[0] != "W" || f.size < 7) return false
        val parentReg = f[2].toIntOrNull(16) ?: return false
        val slot = f[4].toIntOrNull() ?: 0
        val type = f[5]
        val valStr = f[6]
        when (type) {
            "i" -> TitanBus.onReceiveInt(parentReg, slot, valStr.toLongOrNull()?.toInt() ?: 0)
            "f" -> TitanBus.onReceiveString(parentReg, slot, valStr)
            else -> TitanBus.onReceiveString(parentReg, slot, valStr)
        }
        return true
    }

    fun dispatchToBus(resp: SisoResponse, targetReg: Int, tokenOnly: Boolean = false) {
        val tok = resp.kv["token"] ?: resp.kv["accessToken"] ?: resp.kv["jwt"]
        if (!tok.isNullOrBlank()) {
            HttpDriver.saveAuthToken(tok)
        }
        if (tokenOnly) return

        var slotIdx = 0
        for ((k, v) in resp.kv) {
            if (k == "token" || k == "accessToken" || k == "jwt") continue
            TitanBus.txKey(targetReg, k, v)
            if (targetReg != 0) TitanBus.txKey(0, k, v)
            if (targetReg > 0 && slotIdx < 250) {
                TitanBus.txString(targetReg, slotIdx + 2, v)
                v.toIntOrNull()?.let { TitanBus.tx(targetReg, slotIdx + 2, it) }
                slotIdx++
            }
        }
        for ((secName, rows) in resp.sections) {
            if (rows.isNotEmpty() && rows[0].keys.size == 1 && rows[0].containsKey("__val")) {
                val joined = rows.mapNotNull { it["__val"] }.filter { it.isNotEmpty() }.joinToString(",")
                TitanBus.txKey(targetReg, secName, joined)
                if (targetReg != 0) TitanBus.txKey(0, secName, joined)
            }
        }
    }
}
