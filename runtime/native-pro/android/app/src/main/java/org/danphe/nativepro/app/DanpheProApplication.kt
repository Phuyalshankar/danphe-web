package org.danphe.nativepro.app

import android.app.Application

/**
 * DanpheProApplication.kt
 * Danphe-Native Pro
 *
 * Modular Native Application Root.
 * Owns process-wide crash telemetry only; hardware drivers are lifecycle-owned
 * by MainActivity (single owner, torn down cleanly in onDestroy) to prevent
 * duplicate SensorEventListener / BroadcastReceiver registration.
 * STRICTLY <= 1000 LINES. ZERO JSON. ZERO REGEX.
 */
class DanpheProApplication : Application() {
    override fun onCreate() {
        super.onCreate()

        val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                val trace = android.util.Log.getStackTraceString(throwable)
                java.io.File(filesDir, "last_crash.txt").writeText(trace)
                val host = assets.open("dev_host.txt").bufferedReader().use { it.readText().trim() }
                if (host.isNotEmpty()) {
                    val t = Thread {
                        try {
                            val url = java.net.URL("http://$host:9090/log")
                            val conn = url.openConnection() as java.net.HttpURLConnection
                            conn.requestMethod = "POST"
                            conn.connectTimeout = 1500
                            conn.readTimeout = 1500
                            conn.doOutput = true
                            conn.outputStream.use { it.write("[CRASH:${thread.name}] $trace".toByteArray()) }
                            conn.responseCode
                            conn.disconnect()
                        } catch (_: Throwable) {}
                    }
                    t.start()
                    t.join(1800)
                }
            } catch (_: Throwable) {}
            prevHandler?.uncaughtException(thread, throwable)
        }
    }
}
