package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoWire
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.TimeZone

/**
 * SisoDashboardTranslator.kt
 * Danphe-Native Pro — 100% Product-Agnostic Config-Driven Pure-SISO Dashboard Projection.
 *
 * Reads declarative projection rules from assets/siso_dashboard.siso (Zero JSON, Zero RegExp,
 * Zero hardcoded app nouns) and emits computed KPIs / gauges / charts onto TitanBus.
 */
object SisoDashboardTranslator {
    private const val TAG = "DanpheDashSiso"
    private const val CONNECT_TIMEOUT_MS = 6000
    private const val READ_TIMEOUT_MS = 8000
    private const val ASSET_SPEC = "siso_dashboard.siso"

    private val BS_DAYS = mapOf(
        2080 to intArrayOf(31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
        2081 to intArrayOf(31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
        2082 to intArrayOf(31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
        2083 to intArrayOf(30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
        2084 to intArrayOf(31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
        2085 to intArrayOf(31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30),
        2086 to intArrayOf(31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31)
    )

    private fun jdn(yIn: Int, mIn: Int, d: Int): Double {
        var y = yIn
        var m = mIn
        if (m <= 2) { y--; m += 12 }
        val a = y / 100
        val b = 2 - a + (a / 4)
        return kotlin.math.floor(365.25 * (y + 4716)) + kotlin.math.floor(30.6001 * (m + 1)) + d + b - 1524.5
    }

    fun liveBsIso(): String {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kathmandu"))
        val target = jdn(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
        var cur = jdn(2023, 4, 15)
        var bsY = 2080
        while (bsY <= 2086) {
            val tot = (BS_DAYS[bsY] ?: intArrayOf(31,31,32,31,31,30,30,30,29,30,29,30)).sum()
            if (cur + tot > target) break
            cur += tot; bsY++
        }
        val mArr = BS_DAYS[bsY] ?: intArrayOf(31,31,32,31,31,30,30,30,29,30,29,30)
        var bsM = 1
        while (bsM <= 12) {
            val dm = mArr[bsM - 1]
            if (cur + dm > target) break
            cur += dm; bsM++
        }
        val bsD = 1 + kotlin.math.round(target - cur).toInt()
        val mStr = if (bsM < 10) "0$bsM" else "$bsM"
        val dStr = if (bsD < 10) "0$bsD" else "$bsD"
        return "$bsY-$mStr-$dStr"
    }

    /**
     * Runs the dashboard projection synchronously against `/api/me` + `/siso`.
     * @param sisoUrl fully resolved `/siso` endpoint (e.g. http://127.0.0.1:18105/t/<tenant>/siso)
     */
    fun refresh(context: Context, sisoUrl: String, targetReg: Int = 0): Boolean {
        val token = HttpDriver.getAuthToken().orEmpty()
        if (token.isBlank()) return false
        val apiBase = if (sisoUrl.endsWith("/siso")) sisoUrl.removeSuffix("/siso") else sisoUrl.trimEnd('/')

        val meResp = httpGet("$apiBase/api/me", token)
        var anyOk = false
        if (meResp != null && TitanSisoWire.isSisoWire(meResp)) {
            val me = TitanSisoWire.decodeResponse(meResp)
            if (me.ok) {
                anyOk = true
                emitMeKeys(me.kv, targetReg)
            }
        }

        val specText = try {
            context.assets.open(ASSET_SPEC).bufferedReader().use { it.readText() }
        } catch (_: Throwable) {
            ""
        }
        if (specText.isBlank()) return anyOk

        val rowsByEntity = HashMap<String, List<Map<String, String>>>()
        val emitted = HashMap<String, String>()
        emitted["bsToday"] = "${liveBsIso()} BS"

        val lines = specText.split('\n')
        for (rawLine in lines) {
            val line = rawLine.trim()
            if (line.isEmpty() || line.startsWith('#')) continue
            val p = line.split('|')
            when (p[0]) {
                "query" -> if (p.size >= 3) {
                    val entity = p[1]; val cols = p[2]; val lim = p.getOrNull(3)?.toIntOrNull() ?: 250
                    val body = "K|entity|$entity\nK|op|FIND\nK|cols|$cols\nN|limit|$lim\n"
                    val raw = httpPost(sisoUrl, body, token) ?: continue
                    if (!TitanSisoWire.isSisoWire(raw)) continue
                    val resp = TitanSisoWire.decodeResponse(raw)
                    if (!resp.ok) continue
                    anyOk = true
                    rowsByEntity[entity] = resp.sections[entity] ?: resp.sections.values.firstOrNull { it.isNotEmpty() } ?: emptyList()
                }
                "count" -> if (p.size >= 3) {
                    val key = p[1]; val rows = rowsByEntity[p[2]].orEmpty()
                    val filterSpec = p.getOrNull(3).orEmpty()
                    val cnt = when {
                        filterSpec.contains("!=") -> {
                            val fp = filterSpec.split("!=")
                            rows.count { r -> !r[fp[0]].orEmpty().trim().equals(fp[1], ignoreCase = true) }
                        }
                        filterSpec.contains("=") -> {
                            val fp = filterSpec.split("=")
                            rows.count { r -> r[fp[0]].orEmpty().trim().equals(fp[1], ignoreCase = true) }
                        }
                        else -> rows.size
                    }
                    emitted[key] = cnt.toString()
                }
                "split3_count" -> if (p.size >= 7) {
                    val keys = p[1].split(':'); val mixKey = p[2]; val rows = rowsByEntity[p[3]].orEmpty()
                    val field = p[4]; val vA = p[5]; val vB = p[6]
                    var cA = 0; var cB = 0; var cR = 0
                    for (r in rows) {
                        val v = r[field].orEmpty().trim()
                        when {
                            v.equals(vA, true) -> cA++
                            v.equals(vB, true) -> cB++
                            else -> cR++
                        }
                    }
                    if (keys.size >= 3) {
                        emitted[keys[0]] = cA.toString()
                        emitted[keys[1]] = cB.toString()
                        emitted[keys[2]] = cR.toString()
                    }
                    emitted[mixKey] = "$cA,$cB,$cR"
                }
                "sum" -> if (p.size >= 4) {
                    val tot = rowsByEntity[p[2]].orEmpty().sumOf { num(it[p[3]]) }
                    emitted[p[1]] = Math.round(tot).toString()
                }
                "diff" -> if (p.size >= 4) {
                    val a = num(emitted[p[2]]); val b = num(emitted[p[3]])
                    emitted[p[1]] = maxOf(0L, Math.round(a - b)).toString()
                }
                "pct_of" -> if (p.size >= 4) {
                    val n = num(emitted[p[2]]); val d = num(emitted[p[3]])
                    val def = p.getOrNull(4)?.toIntOrNull() ?: 0
                    emitted[p[1]] = if (d > 0.0) minOf(100, Math.round(n * 100.0 / d).toInt()).toString() else def.toString()
                }
                "latest" -> if (p.size >= 4) {
                    val v = rowsByEntity[p[2]].orEmpty().maxByOrNull { num(it["id"]).toLong() }?.get(p[3])?.takeIf { it.isNotBlank() }
                        ?: p.getOrNull(4).orEmpty().ifBlank { "Ready" }
                    emitted[p[1]] = v
                }
                "sum_pair" -> if (p.size >= 6) {
                    val keys = p[1].split(':'); val rows = rowsByEntity[p[2]].orEmpty()
                    val fa = p[3]; val fb = p[4]; val pctKey = p[5]
                    var sa = 0; var sb = 0
                    for (r in rows) {
                        val va = num(r[fa]).toInt(); val vb = num(r[fb]).toInt().let { if (it > 0) it else va }
                        sa += va; sb += vb
                    }
                    if (keys.size >= 2) { emitted[keys[0]] = sa.toString(); emitted[keys[1]] = sb.toString() }
                    emitted[pctKey] = if (sb > 0) minOf(100, Math.round(sa * 100.0 / sb).toInt()).toString() else "0"
                }
                "bar_chart" -> if (p.size >= 8) {
                    val parents = rowsByEntity[p[2]].orEmpty().sortedBy { num(it[p[3]]).toInt() }.take(10)
                    val lblField = p[4]; val strip = p[5]; val children = rowsByEntity[p[6]].orEmpty(); val fk = p[7]
                    val counts = parents.map { pr -> val id = pr["id"].orEmpty(); children.count { c -> c[fk].orEmpty() == id } }
                    val labels = parents.map { pr -> val nm = pr[lblField].orEmpty(); if (strip.isNotEmpty() && nm.startsWith(strip, true)) "G" + nm.substring(strip.length) else nm }
                    emitted[p[1]] = "${counts.joinToString(",")}|${labels.joinToString(",")}"
                }
                "const" -> if (p.size >= 3) {
                    emitted[p[1]] = if (p[2] == "\$BS_TODAY") "${liveBsIso()} BS" else p[2]
                }
                "fmt" -> if (p.size >= 3) {
                    var res = p[2]
                    for ((k, v) in emitted) res = res.replace("{$k}", v)
                    emitted[p[1]] = res
                }
            }
        }
        if (!anyOk) return false
        for ((k, v) in emitted) emit(targetReg, k, v)
        Log.i(TAG, "Generic SISO projection emitted ${emitted.size} keys")
        return true
    }

    private fun emitMeKeys(kv: Map<String, String>, targetReg: Int) {
        val user = kv["username"] ?: kv["user"] ?: ""
        val role = kv["user.role"] ?: kv["role"] ?: ""
        val fullName = kv["user.fullName"] ?: kv["fullName"] ?: user
        val modules = kv["user.modules"] ?: kv["modules"] ?: ""
        if (fullName.isNotBlank()) emit(targetReg, "user.fullName", fullName)
        if (role.isNotBlank()) emit(targetReg, "user.role", role)
        if (modules.isNotBlank()) { emit(targetReg, "user.modules", modules); emit(targetReg, "modules", modules) }
    }

    private fun emit(targetReg: Int, key: String, value: String) {
        TitanBus.txKey(0, key, value)
        if (targetReg > 0) TitanBus.txKey(targetReg, key, value)
    }

    private fun num(raw: String?): Double = raw?.trim()?.toDoubleOrNull() ?: 0.0

    private fun httpGet(urlStr: String, token: String): String? = execHttp("GET", urlStr, null, token)
    private fun httpPost(urlStr: String, body: String, token: String): String? = execHttp("POST", urlStr, body, token)

    private fun execHttp(method: String, urlStr: String, body: String?, token: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = method; connectTimeout = CONNECT_TIMEOUT_MS; readTimeout = READ_TIMEOUT_MS; useCaches = false
                setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                setRequestProperty("Accept", "text/x-siso, text/plain, */*")
                setRequestProperty("X-Danphe-Wire", "siso")
                setRequestProperty("Authorization", "Bearer $token")
                if (body != null) {
                    val bytes = body.toByteArray(Charsets.UTF_8)
                    doOutput = true
                    setRequestProperty("Content-Type", "text/x-siso; charset=UTF-8")
                    setRequestProperty("Content-Length", bytes.size.toString())
                    outputStream.use { os -> os.write(bytes); os.flush() }
                }
            }
            val stream: InputStream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream ?: conn.inputStream
            val out = ByteArrayOutputStream(); val buf = ByteArray(4096); var n: Int
            while (stream.read(buf).also { n = it } != -1) out.write(buf, 0, n)
            String(out.toByteArray(), Charsets.UTF_8)
        } catch (e: Exception) {
            Log.w(TAG, "$method $urlStr failed: ${e.message}")
            null
        } finally {
            conn?.disconnect()
        }
    }
}
