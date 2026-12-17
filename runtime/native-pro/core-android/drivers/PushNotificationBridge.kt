package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import org.danphe.nativepro.bus.SisoV2BinaryClient
import org.danphe.nativepro.bus.TitanBus
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * PushNotificationBridge.kt
 * Zero-dependency Push Token Registration (0x0650 NOTIF_FCM_TOKEN) + Live RX
 * Alert Listener (/rx/stream SSE or v2-binary TCP 0x0710) wired to NotificationDriver.
 */
object PushNotificationBridge {
    private const val TAG = "DanphePushBridge"
    private const val PREF_NAME = "danphe_push_bridge"
    private const val KEY_TOKEN = "device_push_token"

    private val running = AtomicBoolean(false)
    private val tcpWired = AtomicBoolean(false)
    private val nextNotifId = AtomicInteger(2100)
    @Volatile private var streamThread: Thread? = null
    @Volatile private var registeredForAuth: String = ""

    fun getOrCreateDeviceToken(context: Context): String {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_TOKEN, null)?.trim()
        if (!existing.isNullOrEmpty()) {
            TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, existing)
            return existing
        }
        val created = "dpk-${UUID.randomUUID().toString().replace("-", "").take(24)}"
        prefs.edit().putString(KEY_TOKEN, created).apply()
        TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, created)
        return created
    }

    /** Called by FirebaseMessagingService (if linked) or SISO token provider. */
    fun onNewPushToken(context: Context, externalToken: String) {
        val clean = externalToken.trim()
        if (clean.isEmpty()) return
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().putString(KEY_TOKEN, clean).apply()
        TitanBus.txString(RegSymbols.NOTIF_FCM_TOKEN, 0, clean)
        registeredForAuth = ""
    }

    fun start(context: Context, httpDriver: HttpDriver, notifDriver: NotificationDriver) {
        wireTcpPushListeners(notifDriver)
        val token = getOrCreateDeviceToken(context)
        val auth = HttpDriver.getAuthToken().orEmpty()
        if (auth.isEmpty()) return

        registerDeviceToken(httpDriver, token, auth)
        if (!running.compareAndSet(false, true)) return

        val sisoTcpOn = readAsset(context, "siso_tcp_enabled.txt") == "1"
        val proto = readAsset(context, "siso_tcp_proto.txt").ifEmpty { "v2-binary" }
        val tenant = readTenantSlug(context)
        if (sisoTcpOn && proto == "v2-binary") {
            Thread({
                SisoV2BinaryClient.subscribeRx(context, auth, tenant, entityReg = 0, lastSeq = 0)
            }, "PushV2TcpSub").apply { isDaemon = true; start() }
        }
        startSseRxLoop(httpDriver, notifDriver)
    }

    fun stop() {
        running.set(false)
        registeredForAuth = ""
        try { streamThread?.interrupt() } catch (_: Throwable) {}
        streamThread = null
    }

    private fun wireTcpPushListeners(notifDriver: NotificationDriver) {
        if (!tcpWired.compareAndSet(false, true)) return
        SisoV2BinaryClient.addRxListener { delta ->
            if (delta.seq > 0 && delta.entityReg > 0) {
                TitanBus.txString(RegSymbols.NOTIF_CONTENT, 0, "Live Sync Update")
                TitanBus.txString(RegSymbols.NOTIF_CONTENT, 1, "Record #${delta.recordId} updated (seq ${delta.seq})")
                notifDriver.postNotification(
                    nextNotifId.incrementAndGet(),
                    NotificationDriver.CHANNEL_ALERTS,
                    "Live Sync Update",
                    "Record #${delta.recordId} updated (seq ${delta.seq})"
                )
            }
        }
        SisoV2BinaryClient.addCmdListener { cmdId, payload ->
            val text = String(payload, Charsets.UTF_8).trim().ifEmpty { "Remote command #$cmdId" }
            notifDriver.postNotification(nextNotifId.incrementAndGet(), NotificationDriver.CHANNEL_ALERTS, "Server Alert", text)
        }
    }

    private fun registerDeviceToken(httpDriver: HttpDriver, deviceToken: String, auth: String) {
        if (registeredForAuth == auth) return
        registeredForAuth = auth
        val body = "K|op|PUT\nK|entity|device_tokens\nK|f_token|$deviceToken\nK|f_platform|android\n"
        httpDriver.post("/siso", body) { code, _ ->
            Log.i(TAG, "Push token registered (0x0650) -> HTTP $code")
        }
    }

    private fun startSseRxLoop(httpDriver: HttpDriver, notifDriver: NotificationDriver) {
        val baseStreamUrl = httpDriver.resolveSseUrl("/rx/stream")
        val t = Thread({
            var backoffMs = 2000L
            while (running.get()) {
                val auth = HttpDriver.getAuthToken().orEmpty()
                if (auth.isEmpty()) {
                    try { Thread.sleep(2000L) } catch (_: InterruptedException) { break }
                    continue
                }
                var conn: HttpURLConnection? = null
                try {
                    val u = if (baseStreamUrl.contains("?")) "$baseStreamUrl&token=$auth" else "$baseStreamUrl?token=$auth"
                    conn = (URL(u).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 5000
                        readTimeout = 0
                        useCaches = false
                        setRequestProperty("Accept", "text/event-stream")
                        setRequestProperty("Authorization", "Bearer $auth")
                    }
                    val code = conn.responseCode
                    if (code in 200..299) {
                        backoffMs = 2000L
                        val br = conn.inputStream.bufferedReader()
                        while (running.get()) {
                            val line = br.readLine() ?: break
                            if (line.startsWith("data:")) {
                                val data = line.substring(5).trim()
                                if (data.isNotEmpty() && data != ":ok") {
                                    notifDriver.postNotification(
                                        nextNotifId.incrementAndGet(),
                                        NotificationDriver.CHANNEL_ALERTS,
                                        "Live Event",
                                        data.replace("\\n", " · ").take(120)
                                    )
                                }
                            }
                        }
                    } else if (code == 401 || code == 403) {
                        break
                    }
                } catch (_: Throwable) {
                } finally {
                    conn?.disconnect()
                }
                if (!running.get()) break
                try { Thread.sleep(backoffMs) } catch (_: InterruptedException) { break }
                backoffMs = (backoffMs * 2L).coerceAtMost(30_000L)
            }
            running.set(false)
        }, "DanpheSsePushLoop")
        t.isDaemon = true
        streamThread = t
        t.start()
    }

    private fun readAsset(context: Context, name: String): String =
        try { context.assets.open(name).bufferedReader().use { it.readText().trim() } } catch (_: Throwable) { "" }

    private fun readTenantSlug(context: Context): String {
        val base = readAsset(context, "api_base.txt")
        val idx = base.indexOf("/t/")
        if (idx >= 0) {
            val rest = base.substring(idx + 3).substringBefore('/')
            if (rest.isNotEmpty()) return rest
        }
        return "default"
    }
}
