package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoTcpClient
import org.danphe.nativepro.bus.TitanSisoWire
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * HttpDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Zero-JSON HTTP Gateway Driver.
 * Aligned 1-to-1 with 0x0400 - 0x0406 in 09_NETWORKING_AND_STREAMS.md.
 * ZERO 3rd-party libraries (OkHttp/Retrofit strictly forbidden: uses native HttpURLConnection).
 * ZERO JSON overhead: Direct Binary & Raw String highway streaming.
 * STRICTLY <= 1200 LINES.
 */
class HttpDriver(private val context: Context) {

    companion object {
        private const val TAG = "DanpheHttpDriver"
        const val CONNECT_TIMEOUT_MS = 10000
        const val READ_TIMEOUT_MS = 15000

        const val STATUS_CONNECTING = 1
        const val STATUS_RECEIVING = 3
        const val STATUS_ERROR = 500

        private val baseApiUrls = java.util.concurrent.ConcurrentHashMap<Int, String>()
        private val syncExecutor: ExecutorService = Executors.newFixedThreadPool(2)
        @Volatile private var cachedLanHost: String? = null

        fun registerBaseUrl(regId: Int, urlStr: String) {
            if (regId > 0 && urlStr.startsWith("http", ignoreCase = true)) {
                baseApiUrls[regId] = urlStr.substringBefore('?').trimEnd('/')
            }
        }

        fun getAuthToken(): String? {
            return TitanBus.getLastString(RegSymbols.GATEWAY_CMD, 3)?.takeIf { it.isNotBlank() }
                ?: if (TitanCppDiskBridge.isAvailable()) TitanCppDiskBridge.nativeGetKV("auth:token")?.takeIf { it.isNotBlank() } else null
        }

        fun applyAuthHeader(conn: HttpURLConnection) {
            val token = getAuthToken()
            if (token != null) {
                conn.setRequestProperty("Authorization", "Bearer $token")
            }
        }

        fun saveAuthToken(token: String) {
            val clean = token.trim()
            TitanBus.txString(RegSymbols.GATEWAY_CMD, 3, clean)
            if (TitanCppDiskBridge.isAvailable()) {
                if (clean.isEmpty()) TitanCppDiskBridge.nativeDeleteKV("auth:token")
                else TitanCppDiskBridge.nativePutKV("auth:token", clean, RegSymbols.GATEWAY_CMD, 3, 0)
            }
            if (clean.isEmpty()) {
                PushNotificationBridge.stop()
                org.danphe.nativepro.bus.SisoV2BinaryClient.close()
            }
        }

        fun syncDelete(regId: Int, itemId: String) {
            val base = baseApiUrls[regId] ?: return
            if (itemId.isBlank()) return
            val targetUrl = "$base/$itemId"
            syncExecutor.execute {
                var conn: HttpURLConnection? = null
                try {
                    conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "DELETE"
                        connectTimeout = CONNECT_TIMEOUT_MS
                        readTimeout = READ_TIMEOUT_MS
                        setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                        applyAuthHeader(this)
                    }
                    val code = conn.responseCode
                    TitanBus.txString(regId, 1, "API DELETE #$itemId -> HTTP $code")
                } catch (e: Exception) {
                    TitanBus.txString(regId, 1, "API DELETE त्रुटि: ${e.message}")
                } finally {
                    conn?.disconnect()
                }
            }
        }

        fun syncUpdate(regId: Int, itemId: String, fields: Map<String, String>) {
            val base = baseApiUrls[regId] ?: return
            if (itemId.isBlank() || fields.isEmpty()) return
            val targetUrl = "$base/$itemId"
            val formBody = fields.entries.joinToString("&") { (k, v) ->
                "${java.net.URLEncoder.encode(k, "UTF-8")}=${java.net.URLEncoder.encode(v, "UTF-8")}"
            }
            syncExecutor.execute {
                var conn: HttpURLConnection? = null
                try {
                    val bodyBytes = formBody.toByteArray(Charsets.UTF_8)
                    conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "PUT"
                        connectTimeout = CONNECT_TIMEOUT_MS
                        readTimeout = READ_TIMEOUT_MS
                        doOutput = true
                        setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                        setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
                        setRequestProperty("Content-Length", bodyBytes.size.toString())
                        applyAuthHeader(this)
                    }
                    conn.outputStream.use { it.write(bodyBytes); it.flush() }
                    val code = conn.responseCode
                    TitanBus.txString(regId, 1, "API PUT #$itemId -> HTTP $code")
                } catch (e: Exception) {
                    TitanBus.txString(regId, 1, "API PUT त्रुटि: ${e.message}")
                } finally {
                    conn?.disconnect()
                }
            }
        }
    }

    private val executor: ExecutorService = Executors.newFixedThreadPool(4)
    private val sisoTcpEnabled: Boolean by lazy { readAssetText("siso_tcp_enabled.txt").trim() == "1" }
    private val sisoTcpProto: String by lazy { readAssetText("siso_tcp_proto.txt").trim().ifEmpty { "v2-binary" } }
    private val notifDriver: NotificationDriver by lazy { NotificationDriver(context) }
    private val serialHttpDriver: TitanSerialHttpDriver by lazy { TitanSerialHttpDriver(context) }
    private var pendingUrl: String? = null
    private var pendingPayload: String? = null

    fun resolveSseUrl(subPath: String): String = resolveUrl(subPath)

    fun initialize() {
        // Slot 1: Outbound URL string pool pointer / direct URL
        TitanBus.rxString(RegSymbols.GATEWAY_CMD, 1) { url ->
            pendingUrl = url
        }

        // Slot 2: Outbound Payload / Query string
        TitanBus.rxString(RegSymbols.GATEWAY_CMD, 2) { payload ->
            pendingPayload = payload
        }

        // Slot 0: Gateway Command Trigger (1=FETCH, 2=POST, 3=STREAM, 4=DEL)
        TitanBus.rx(RegSymbols.GATEWAY_CMD, 0) { cmd ->
            when (cmd) {
                1 -> pendingUrl?.let { fetch(it) }
                2 -> pendingUrl?.let { post(it, pendingPayload ?: "") }
                3 -> pendingUrl?.let { stream(it) }
                4 -> pendingUrl?.let { delete(it) }
            }
        }
        serialHttpDriver.initialize()
    }

    fun stop() {
        serialHttpDriver.stop()
        PushNotificationBridge.stop()
        org.danphe.nativepro.bus.SisoV2BinaryClient.close()
        try {
            executor.shutdownNow()
        } catch (_: Exception) {}
    }

    /**
     * Executes action strings compiled by TitanJSXCompiler:
     * - fetch:URL:TARGET_REG
     * - post:URL:SRC_REG
     * - stream:URL:TARGET_REG
     */
    fun executeAction(
        action: String,
        payloadOverride: String? = null,
        onComplete: ((Int, String) -> Unit)? = null
    ) {
        val (verb, rest) = when {
            action.startsWith("fetchlist:") -> Pair("FETCHLIST", action.substring(10))
            action.startsWith("fetch:") -> Pair("FETCH", action.substring(6))
            action.startsWith("post:") -> Pair("POST", action.substring(5))
            action.startsWith("stream:") -> Pair("STREAM", action.substring(7))
            else -> return
        }

        val lastColon = rest.lastIndexOf(':')
        val (rawUrl, regStr) = if (lastColon != -1) {
            val suffix = rest.substring(lastColon + 1)
            val isRegSuffix = suffix.startsWith("0x", ignoreCase = true) || suffix.toIntOrNull() != null
            if (isRegSuffix) Pair(rest.substring(0, lastColon), suffix) else Pair(rest, "0")
        } else {
            Pair(rest, "0")
        }
        val url = resolveUrl(rawUrl)
        val targetReg = if (regStr.startsWith("0x", ignoreCase = true)) {
            regStr.substring(2).toIntOrNull(16) ?: 0
        } else {
            regStr.toIntOrNull() ?: 0
        }

        val allowTcp = shouldUseTcpBus(url)
        when (verb) {
            "FETCHLIST" -> fetch(url, targetReg, 0, isListMode = true, allowTcpBus = allowTcp, onComplete = onComplete)
            "FETCH" -> fetch(url, targetReg, 0, isListMode = false, allowTcpBus = allowTcp, onComplete = onComplete)
            "POST" -> post(url, payloadOverride ?: pendingPayload ?: "", targetReg, 0, allowTcpBus = allowTcp, onComplete = onComplete)
            "STREAM" -> stream(url, targetReg)
        }
    }

    private fun readAssetText(name: String): String {
        return try {
            context.assets.open(name).bufferedReader().use { it.readText() }
        } catch (_: Throwable) {
            ""
        }
    }

    /** Normalized edge path: strips optional multi-tenant `/t/<tenant>` prefix. */
    private fun effectiveEdgePath(urlStr: String): String {
        val p = try {
            URL(urlStr).path
        } catch (_: Throwable) {
            urlStr
        }
        if (p.startsWith("/t/")) {
            val slash = p.indexOf('/', 3)
            if (slash >= 0) return p.substring(slash)
        }
        return p
    }

    private fun isHttpEdgePath(path: String): Boolean {
        return path == "/" || path == "/health" || path == "/siso" ||
            path.startsWith("/auth/") || path.startsWith("/api/") ||
            path.startsWith("/media/") || path.startsWith("/rx/") ||
            path.startsWith("/edge/")
    }

    // v2 HTTP edge owns auth, api, media, siso, rx, health and edge routes.
    // Those requests must NEVER probe the legacy text-frame TCP bus.
    // The v2 TCP SX bus uses binary 16-byte wire frames and is disabled unless explicitly
    // configured with siso_tcp_enabled.txt=1 + legacy-text protocol.
    private fun shouldUseTcpBus(urlStr: String): Boolean {
        val path = effectiveEdgePath(urlStr)
        if (isHttpEdgePath(path)) return false
        if (!sisoTcpEnabled) return false
        return sisoTcpProto == "legacy-text"
    }

    private fun mapLegacyPath(urlStr: String): String {
        // Legacy password route translates onto v2 HTTP edge `/auth/password`.
        if (urlStr.contains("/api/account/password")) {
            return urlStr.replace("/api/account/password", "/auth/password")
        }
        return urlStr
    }

    private fun isDashboardPath(urlStr: String): Boolean {
        return urlStr.startsWith("siso://dashboard") || effectiveEdgePath(urlStr) == "/api/dashboard"
    }

    private fun isInternalUrl(urlStr: String): Boolean {
        return try {
            val u = URL(urlStr)
            val h = u.host.lowercase()
            if (h == "127.0.0.1" || h == "localhost" || h == "10.0.2.2" ||
                h.startsWith("192.168.") || h.startsWith("10.")) return true
            val apiBase = context.assets.open("api_base.txt").bufferedReader().use { it.readText().trim() }
            if (apiBase.contains("://")) {
                val baseHost = URL(apiBase).host.lowercase()
                if (h == baseHost && u.port == URL(apiBase).port) return true
            }
            false
        } catch (_: Throwable) {
            false
        }
    }

    private fun splitPathAndTenant(urlStr: String): Pair<String, String> {
        return try {
            val u = URL(urlStr)
            val fullPath = u.path + (if (!u.query.isNullOrEmpty()) "?${u.query}" else "")
            val tenant = if (u.path.startsWith("/t/")) u.path.substring(3).substringBefore('/') else ""
            Pair(fullPath, tenant)
        } catch (_: Throwable) {
            Pair(urlStr, "")
        }
    }

    private fun resolveUrl(rawUrl: String): String {
        val trimmed = rawUrl.trim()
        val resolved = if (trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) {
            trimmed
        } else if (!trimmed.startsWith("/")) {
            trimmed
        } else {
            val fromActiveDev = TitanBus.getLastString(RegSymbols.REG_DEV_DEVICES, 1)?.trim()?.trimEnd('/')
            val fromApiBase = try {
                val apiBase = context.assets.open("api_base.txt").bufferedReader().use { it.readText().trim() }.trimEnd('/')
                if (apiBase.isNotEmpty()) "$apiBase$trimmed" else null
            } catch (_: Exception) { null }
            if (!fromActiveDev.isNullOrEmpty() && (fromActiveDev.startsWith("http://") || fromActiveDev.startsWith("https://"))) {
                "$fromActiveDev$trimmed"
            } else if (fromApiBase != null) {
                fromApiBase
            } else {
                val host = org.danphe.nativepro.bus.TitanNetworkUtils.getHostIps(context).firstOrNull() ?: "127.0.0.1"
                val port = org.danphe.nativepro.bus.TitanNetworkUtils.getHotpatchPort(context, 8095)
                "http://$host:$port$trimmed"
            }
        }
        return mapLegacyPath(resolved)
    }

    private fun openWithEmulatorFallback(urlStr: String, setup: (HttpURLConnection) -> Unit): HttpURLConnection {
        val activeUrl = cachedLanHost?.let { h ->
            if (urlStr.contains("://127.0.0.1:")) urlStr.replace("://127.0.0.1:", "://$h:") else urlStr
        } ?: urlStr
        return try {
            val conn = (URL(activeUrl).openConnection() as HttpURLConnection)
            setup(conn)
            conn.responseCode
            conn
        } catch (ce: java.io.IOException) {
            if (urlStr.contains("://127.0.0.1:")) {
                val hosts = org.danphe.nativepro.bus.TitanNetworkUtils.getHostIps(context)
                    .filter { it.isNotBlank() && it != "127.0.0.1" }
                for (h in hosts) {
                    try {
                        val altUrl = urlStr.replace("://127.0.0.1:", "://$h:")
                        val altConn = (URL(altUrl).openConnection() as HttpURLConnection)
                        setup(altConn)
                        altConn.connectTimeout = 2500
                        altConn.responseCode
                        cachedLanHost = h
                        return altConn
                    } catch (_: Throwable) {}
                }
            }
            throw ce
        }
    }

    fun fetch(
        urlStr: String,
        targetReg: Int = 0,
        targetSlot: Int = 0,
        isListMode: Boolean = false,
        allowTcpBus: Boolean = shouldUseTcpBus(resolveUrl(urlStr)),
        onComplete: ((Int, String) -> Unit)? = null
    ) {
        val resolvedUrl = resolveUrl(urlStr)
        if (targetReg > 0) {
            TitanBus.txString(targetReg, 1, "जडान हुँदैछ (CONNECTING)...")
            TitanBus.txString(targetReg, 3, "डेटा प्राप्त गरिँदैछ (Fetching API)...")
            TitanBus.txString(targetReg, 4, "...")
        }
        executor.execute {
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, 0)
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_CONNECTING)
            if (isDashboardPath(urlStr) || isDashboardPath(resolvedUrl)) {
                val ok = try {
                    SisoDashboardTranslator.refresh(context, resolveUrl("/siso"), targetReg)
                } catch (e: Exception) {
                    Log.e(TAG, "Dashboard SISO projection failed: ${e.message}")
                    false
                }
                val code = if (ok) 200 else STATUS_ERROR
                val msg = if (ok) "SISO dashboard projection OK" else "Dashboard projection failed"
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, code)
                TitanBus.txString(RegSymbols.GATEWAY_INBOUND_STATUS, 3, msg)
                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, code)
                    TitanBus.txString(targetReg, 1, msg)
                }
                onComplete?.invoke(code, msg)
                return@execute
            }
            if (allowTcpBus) {
                val (rpcPath, tenantSlug) = splitPathAndTenant(resolvedUrl)
                val primaryHost = try { URL(resolvedUrl).host } catch (_: Throwable) { null }
                val tcpRsp = TitanSisoTcpClient.execute(
                    context = context,
                    primaryHost = cachedLanHost ?: primaryHost,
                    method = "GET",
                    path = rpcPath,
                    tenant = tenantSlug,
                    token = getAuthToken().orEmpty(),
                    sisoBody = ""
                )
                if (tcpRsp != null) {
                    val raw = tcpRsp.raw
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, tcpRsp.status)
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 1, raw.length)
                    if (targetReg > 0) {
                        TitanBus.tx(targetReg, targetSlot, tcpRsp.status)
                        TitanBus.txString(targetReg, 1, if (tcpRsp.ok) "SISO TCP ${tcpRsp.status} OK (${raw.length} B)" else "SISO TCP ${tcpRsp.status} Error")
                        TitanBus.txString(targetReg, 2, if (raw.length > 250) raw.substring(0, 250) + "..." else raw)
                        dispatchWireResponse(raw, resolvedUrl, targetReg, isListMode)
                    } else if (tcpRsp.ok && onComplete == null) {
                        dispatchWireResponse(raw, resolvedUrl, RegSymbols.GATEWAY_INBOUND_STATUS, isListMode)
                    }
                    onComplete?.invoke(tcpRsp.status, raw)
                    return@execute
                }
            }
            var conn: HttpURLConnection? = null
            try {
                conn = openWithEmulatorFallback(resolvedUrl) { c ->
                    c.requestMethod = "GET"
                    c.connectTimeout = CONNECT_TIMEOUT_MS
                    c.readTimeout = READ_TIMEOUT_MS
                    c.useCaches = false
                    c.instanceFollowRedirects = true
                    c.setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    c.setRequestProperty("Accept", "text/x-siso, application/json, text/plain, */*")
                    c.setRequestProperty("X-Danphe-Wire", "siso")
                    applyAuthHeader(c)
                }

                val responseCode = conn.responseCode
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, responseCode)

                val stream: InputStream = if (responseCode in 200..299) conn.inputStream else conn.errorStream ?: conn.inputStream
                val responseBytes = readStream(stream)
                val responseStr = String(responseBytes, Charsets.UTF_8)

                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 1, responseBytes.size)

                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, responseCode)
                    val statusText = if (responseCode in 200..299) "HTTP $responseCode OK (${responseBytes.size} B)" else "HTTP $responseCode Error"
                    TitanBus.txString(targetReg, 1, statusText)
                    TitanBus.txString(targetReg, 2, if (responseStr.length > 250) responseStr.substring(0, 250) + "..." else responseStr)
                    dispatchWireResponse(responseStr, resolvedUrl, targetReg, isListMode)
                } else if (responseCode in 200..299 && onComplete == null) {
                    dispatchWireResponse(responseStr, resolvedUrl, RegSymbols.GATEWAY_INBOUND_STATUS, isListMode)
                }
                onComplete?.invoke(responseCode, responseStr)
                Log.i(TAG, "FETCH $resolvedUrl completed -> HTTP $responseCode (${responseBytes.size} bytes)")
            } catch (e: Exception) {
                Log.e(TAG, "FETCH $resolvedUrl failed: ${e.message}")
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_ERROR)
                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, STATUS_ERROR)
                    TitanBus.txString(targetReg, 1, "त्रुटि: ${e.message ?: "Network Error"}")
                    TitanBus.txString(targetReg, 3, "लोड असफल भयो")
                }
                onComplete?.invoke(STATUS_ERROR, e.message ?: "Network Error")
            } finally {
                conn?.disconnect()
            }
        }
    }

    fun post(
        urlStr: String,
        payload: String,
        targetReg: Int = 0,
        targetSlot: Int = 0,
        allowTcpBus: Boolean = shouldUseTcpBus(resolveUrl(urlStr)),
        onComplete: ((Int, String) -> Unit)? = null
    ) {
        val resolvedUrl = resolveUrl(urlStr)
        executor.execute {
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, 0)
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_CONNECTING)
            if (allowTcpBus) {
                val (rpcPath, tenantSlug) = splitPathAndTenant(resolvedUrl)
                val primaryHost = try { URL(resolvedUrl).host } catch (_: Throwable) { null }
                val tcpRsp = TitanSisoTcpClient.execute(
                    context = context,
                    primaryHost = cachedLanHost ?: primaryHost,
                    method = "POST",
                    path = rpcPath,
                    tenant = tenantSlug,
                    token = getAuthToken().orEmpty(),
                    sisoBody = payload
                )
                if (tcpRsp != null) {
                    val raw = tcpRsp.raw
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, tcpRsp.status)
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 1, raw.length)
                    if (targetReg > 0) {
                        TitanBus.tx(targetReg, targetSlot, tcpRsp.status)
                        TitanBus.txString(targetReg, targetSlot + 1, raw)
                        dispatchWireResponse(raw, resolvedUrl, targetReg, isListMode = false)
                    } else {
                        dispatchWireResponse(raw, resolvedUrl, RegSymbols.GATEWAY_INBOUND_STATUS, isListMode = false)
                    }
                    onComplete?.invoke(tcpRsp.status, raw)
                    return@execute
                }
            }
            var conn: HttpURLConnection? = null
            try {
                val bodyBytes = payload.toByteArray(Charsets.UTF_8)
                conn = openWithEmulatorFallback(resolvedUrl) { c ->
                    c.requestMethod = "POST"
                    c.connectTimeout = CONNECT_TIMEOUT_MS
                    c.readTimeout = READ_TIMEOUT_MS
                    c.useCaches = false
                    c.doOutput = true
                    val trimmedBody = payload.trimStart()
                    val contentType = when {
                        TitanSisoWire.isSisoWire(trimmedBody) -> "text/x-siso; charset=UTF-8"
                        trimmedBody.startsWith("{") || trimmedBody.startsWith("[") -> "application/json; charset=UTF-8"
                        else -> "application/x-www-form-urlencoded; charset=UTF-8"
                    }
                    c.setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    c.setRequestProperty("Accept", "text/x-siso, application/json, text/plain, */*")
                    c.setRequestProperty("X-Danphe-Wire", "siso")
                    c.setRequestProperty("Content-Type", contentType)
                    c.setRequestProperty("Content-Length", bodyBytes.size.toString())
                    applyAuthHeader(c)
                    c.outputStream.use { os ->
                        os.write(bodyBytes)
                        os.flush()
                    }
                }

                val responseCode = conn.responseCode
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, responseCode)

                val stream: InputStream = if (responseCode in 200..299) conn.inputStream else conn.errorStream ?: conn.inputStream
                val responseBytes = readStream(stream)
                val responseStr = String(responseBytes, Charsets.UTF_8)

                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 1, responseBytes.size)

                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, responseCode)
                    TitanBus.txString(targetReg, targetSlot + 1, responseStr)
                    dispatchWireResponse(responseStr, resolvedUrl, targetReg, isListMode = false)
                } else {
                    dispatchWireResponse(responseStr, resolvedUrl, RegSymbols.GATEWAY_INBOUND_STATUS, isListMode = false)
                }
                onComplete?.invoke(responseCode, responseStr)
                Log.i(TAG, "POST $resolvedUrl completed -> HTTP $responseCode (${responseBytes.size} bytes)")
            } catch (e: Exception) {
                Log.e(TAG, "POST $resolvedUrl failed: ${e.message}")
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_ERROR)
                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, STATUS_ERROR)
                }
                onComplete?.invoke(STATUS_ERROR, e.message ?: "Network Error")
            } finally {
                conn?.disconnect()
            }
        }
    }

    fun executeSiso(
        sisoBody: String,
        targetReg: Int = 0,
        path: String = "/siso",
        isListMode: Boolean = false,
        onComplete: ((Int, String) -> Unit)? = null
    ) {
        val resolvedUrl = resolveUrl(path)
        executor.execute {
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, if (isListMode) 0 else 1)
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_CONNECTING)
            var conn: HttpURLConnection? = null
            try {
                val bodyBytes = sisoBody.toByteArray(Charsets.UTF_8)
                conn = openWithEmulatorFallback(resolvedUrl) { c ->
                    c.requestMethod = "POST"
                    c.connectTimeout = CONNECT_TIMEOUT_MS
                    c.readTimeout = READ_TIMEOUT_MS
                    c.useCaches = false
                    c.doOutput = true
                    c.setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    c.setRequestProperty("Accept", "text/x-siso, text/plain, */*")
                    c.setRequestProperty("X-Danphe-Wire", "siso")
                    c.setRequestProperty("Content-Type", "text/x-siso; charset=UTF-8")
                    c.setRequestProperty("Content-Length", bodyBytes.size.toString())
                    applyAuthHeader(c)
                    c.outputStream.use { os ->
                        os.write(bodyBytes)
                        os.flush()
                    }
                }
                val responseCode = conn.responseCode
                val stream: InputStream = if (responseCode in 200..299) conn.inputStream else conn.errorStream ?: conn.inputStream
                val responseBytes = readStream(stream)
                val responseStr = String(responseBytes, Charsets.UTF_8)
                val parsedWire = if (TitanSisoWire.isSisoWire(responseStr)) TitanSisoWire.decodeResponse(responseStr) else null
                val effectiveCode = if (parsedWire != null && !parsedWire.ok && responseCode in 200..299) parsedWire.status else responseCode
                val statusMsg = parsedWire?.kv?.get("error") ?: parsedWire?.kv?.get("message") ?: ""
                if (statusMsg.isNotEmpty()) TitanBus.txString(RegSymbols.GATEWAY_INBOUND_STATUS, 3, statusMsg)
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 1, responseBytes.size)
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, effectiveCode)
                val reg = if (targetReg > 0) targetReg else RegSymbols.GATEWAY_INBOUND_STATUS
                if (targetReg > 0) {
                    TitanBus.tx(targetReg, 0, effectiveCode)
                    TitanBus.txString(targetReg, 1, responseStr)
                }
                dispatchWireResponse(responseStr, resolvedUrl, reg, isListMode = isListMode)
                if (effectiveCode in 200..299 && SisoOfflineOutbox.count(context) > 0) {
                    drainOfflineOutbox()
                }
                onComplete?.invoke(effectiveCode, responseStr)
            } catch (e: Exception) {
                Log.e(TAG, "SISO POST $resolvedUrl failed: ${e.message}")
                if (SisoOfflineOutbox.isMutationBody(sisoBody)) {
                    val pending = SisoOfflineOutbox.enqueue(context, path, sisoBody)
                    val qMsg = "Offline queued ($pending pending sync)"
                    TitanBus.txString(RegSymbols.GATEWAY_INBOUND_STATUS, 3, qMsg)
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, 202)
                    onComplete?.invoke(202, "S|202|1|offline-outbox\nK|message|$qMsg\n")
                } else {
                    TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_ERROR)
                    if (targetReg > 0) {
                        TitanBus.tx(targetReg, 0, STATUS_ERROR)
                    }
                    onComplete?.invoke(STATUS_ERROR, e.message ?: "Network Error")
                }
            } finally {
                conn?.disconnect()
            }
        }
    }

    fun drainOfflineOutbox(): Int {
        return SisoOfflineOutbox.drain(context) { entry ->
            var conn: HttpURLConnection? = null
            try {
                val bytes = entry.body.toByteArray(Charsets.UTF_8)
                conn = openWithEmulatorFallback(resolveUrl(entry.path)) { c ->
                    c.requestMethod = "POST"
                    c.connectTimeout = CONNECT_TIMEOUT_MS
                    c.readTimeout = READ_TIMEOUT_MS
                    c.useCaches = false
                    c.doOutput = true
                    c.setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    c.setRequestProperty("X-Danphe-Wire", "siso")
                    c.setRequestProperty("Content-Type", "text/x-siso; charset=UTF-8")
                    c.setRequestProperty("Content-Length", bytes.size.toString())
                    applyAuthHeader(c)
                    c.outputStream.use { os -> os.write(bytes); os.flush() }
                }
                conn.responseCode in 200..299
            } catch (_: Throwable) {
                false
            } finally {
                conn?.disconnect()
            }
        }
    }

    fun delete(urlStr: String, targetReg: Int = 0, targetSlot: Int = 0) {
        executor.execute {
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, 1)
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_CONNECTING)
            var conn: HttpURLConnection? = null
            try {
                val url = URL(urlStr)
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "DELETE"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    applyAuthHeader(this)
                }
                val responseCode = conn.responseCode
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, responseCode)
                if (targetReg > 0) {
                    TitanBus.tx(targetReg, targetSlot, responseCode)
                }
            } catch (e: Exception) {
                Log.e(TAG, "DELETE $urlStr failed: ${e.message}")
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_ERROR)
            } finally {
                conn?.disconnect()
            }
        }
    }

    fun stream(urlStr: String, targetReg: Int = 0, targetSlot: Int = 0) {
        executor.execute {
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, 0)
            TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_CONNECTING)
            var conn: HttpURLConnection? = null
            try {
                val url = URL(urlStr)
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = 0 // Infinite stream
                    useCaches = false
                    setRequestProperty("User-Agent", "Danphe-Native-Pro/2.0")
                    setRequestProperty("Accept", "text/event-stream, application/octet-stream")
                }

                val responseCode = conn.responseCode
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, responseCode)
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 2, STATUS_RECEIVING)

                val reader = conn.inputStream.bufferedReader()
                var line: String? = reader.readLine()
                while (line != null) {
                    if (targetReg > 0) {
                        TitanBus.txString(targetReg, targetSlot, line)
                    }
                    line = reader.readLine()
                }
            } catch (e: Exception) {
                Log.e(TAG, "STREAM $urlStr error: ${e.message}")
                TitanBus.tx(RegSymbols.GATEWAY_INBOUND_STATUS, 0, STATUS_ERROR)
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun dispatchWireResponse(
        responseStr: String,
        urlStr: String,
        targetReg: Int,
        isListMode: Boolean,
        tokenOnly: Boolean = false
    ) {
        val trimmed = responseStr.trim()
        if (TitanSisoWire.isSisoWire(trimmed)) {
            val resp = TitanSisoWire.decodeResponse(trimmed)
            if (isListMode && TitanCppDiskBridge.isAvailable()) {
                registerBaseUrl(targetReg, urlStr)
                TitanCppDiskBridge.initDisk(context)
                TitanCppDiskBridge.nativeClearRows(targetReg)
                val primaryRows = resp.sections["rows"] ?: resp.sections.values.firstOrNull().orEmpty()
                for (rowMap in primaryRows) {
                    val pairs = rowMap.entries.map { "${it.key}\u001F${it.value}" }.toTypedArray()
                    TitanCppDiskBridge.nativeAppendRowFields(targetReg, pairs)
                }
                val totalRows = TitanCppDiskBridge.nativeGetRowCount(targetReg)
                TitanBus.tx(targetReg, 0, totalRows)
                TitanBus.txString(targetReg, 1, "SISO ${resp.status} OK — $totalRows rows in C++ Disk")
                return
            }
            TitanSisoWire.dispatchToBus(resp, targetReg, tokenOnly)
            if (!getAuthToken().isNullOrEmpty()) {
                PushNotificationBridge.start(context, this, notifDriver)
            }
            return
        }
        // External REST JSON Edge translator (0x0407 TitanJsonSisoEdge)
        if ((!trimmed.startsWith("{") && !trimmed.startsWith("[")) || !TitanCppDiskBridge.isAvailable()) return
        try {
            if (isListMode) {
                registerBaseUrl(targetReg, urlStr)
                TitanCppDiskBridge.initDisk(context)
                val totalRows = TitanCppDiskBridge.nativeIngestJsonToRows(trimmed, targetReg, append = false)
                TitanBus.tx(targetReg, 0, totalRows)
                TitanBus.txString(targetReg, 1, "HTTP 200 OK — $totalRows rows in C++ Disk")
                return
            }
            val sisoFields = TitanCppDiskBridge.nativeConvertJsonToSiso(trimmed, targetReg)
            TitanBus.tx(RegSymbols.RELAY_JSON_TO_SISO, 1, sisoFields.size)
            for (entry in sisoFields) {
                val parts = entry.split('|', limit = 4)
                if (parts.size != 4) continue
                val regId = parts[0].toIntOrNull() ?: targetReg
                val slotIdx = parts[1].toIntOrNull() ?: continue
                val keyName = parts[2]
                val valueStr = parts[3]
                if (keyName.equals("token", true) || keyName.equals("accessToken", true) || keyName.equals("jwt", true)) {
                    saveAuthToken(valueStr)
                    if (valueStr.isNotBlank()) PushNotificationBridge.start(context, this, notifDriver)
                }
                if (tokenOnly) continue
                TitanBus.txString(regId, slotIdx + 2, valueStr)
                TitanBus.txKey(regId, keyName, valueStr)
                valueStr.toIntOrNull()?.let { TitanBus.tx(regId, slotIdx + 2, it) }
            }
        } catch (e: Exception) {
            Log.w(TAG, "C++ JSON->SISO notice: ${e.message}")
        }
    }

    private fun readStream(stream: InputStream): ByteArray {
        val buffer = ByteArray(4096)
        val out = ByteArrayOutputStream()
        var len: Int
        while (stream.read(buffer).also { len = it } != -1) {
            out.write(buffer, 0, len)
        }
        return out.toByteArray()
    }
}
