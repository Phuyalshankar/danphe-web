package org.danphe.nativepro.drivers

import android.content.Context
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * TitanAssetLoader.kt
 * Danphe-Native Pro
 *
 * Disk-First + Server-Backed Asset Streamer (Icons, SVGs, Images, Videos).
 * Reads from C++ TitanDataIO/vdisk_assets first; if missing, pulls from the
 * active C++/Dev Server (dev_host.txt:9090/assets/...) and caches to C++ disk.
 */
object TitanAssetLoader {
    private val ioExecutor = Executors.newFixedThreadPool(3)

    private fun normalizeKey(src: String): String {
        val s = src.trim().removePrefix("disk://").removePrefix("/").removePrefix("assets/")
        return if (s.startsWith("http://", true) || s.startsWith("https://", true)) {
            "url_" + s.hashCode().toUInt().toString(16)
        } else s
    }

    private fun readDevHost(context: Context): String? {
        return try {
            val raw = context.assets.open("dev_host.txt").bufferedReader().use { it.readText().trim() }
            raw.substringBefore(':').trim().ifEmpty { null }
        } catch (_: Exception) { null }
    }

    private fun readHttpPort(context: Context): Int {
        return try {
            val hp = context.assets.open("hotpatch_port.txt").bufferedReader().use { it.readText().trim() }.toIntOrNull()
            if (hp != null && hp > 1) hp - 1 else 9090
        } catch (_: Exception) { 9090 }
    }

    private fun resolveRemoteUrl(context: Context, src: String): String? {
        val clean = src.trim()
        if (clean.startsWith("http://", true) || clean.startsWith("https://", true)) return clean
        val host = readDevHost(context) ?: return null
        val port = readHttpPort(context)
        val path = clean.removePrefix("disk://").removePrefix("/").removePrefix("assets/")
        return "http://$host:$port/assets/$path"
    }

    fun resolveBytesSync(context: Context, src: String): ByteArray? {
        val appCtx = context.applicationContext
        TitanCppDiskBridge.initDisk(appCtx)
        val key = normalizeKey(src)

        // 1. C++ Disk Hit (0-APK-Bloat Offline)
        val cached = try { TitanCppDiskBridge.nativeReadAsset(key) } catch (_: Throwable) { null }
        if (cached != null && cached.isNotEmpty()) return cached

        // 2. Pull from Server & Persist to C++ Disk
        val urlStr = resolveRemoteUrl(appCtx, src)
        if (urlStr != null) {
            try {
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8000
                    readTimeout = 12000
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) Danphe-Native-Pro/2.0")
                    setRequestProperty("Accept", "image/*,*/*")
                }
                if (conn.responseCode in 200..299) {
                    val bytes = conn.inputStream.use { it.readBytes() }
                    conn.disconnect()
                    if (bytes.isNotEmpty()) {
                        try {
                            TitanCppDiskBridge.nativeWriteAsset(key, bytes)
                            enforceDiskCacheCap(appCtx)
                        } catch (_: Throwable) {}
                        return bytes
                    }
                } else {
                    conn.disconnect()
                }
            } catch (_: Throwable) {}
        }

        // 3. Optional local APK asset fallback
        return try {
            val path = src.trim().removePrefix("disk://").removePrefix("/").removePrefix("assets/")
            appCtx.assets.open(path).use { it.readBytes() }
        } catch (_: Throwable) { null }
    }

    private fun enforceDiskCacheCap(context: Context, maxBytes: Long = 100L * 1024L * 1024L) {
        val dir = java.io.File(context.filesDir, "vdisk_assets")
        if (!dir.exists() || !dir.isDirectory) return
        val files = dir.listFiles()?.filter { it.isFile } ?: return
        var total = files.sumOf { it.length() }
        if (total <= maxBytes) return
        val sorted = files.sortedBy { it.lastModified() }
        for (f in sorted) {
            if (total <= maxBytes) break
            val len = f.length()
            if (f.delete()) total -= len
        }
    }

    fun resolveBytesAsync(context: Context, src: String, onReady: (ByteArray?) -> Unit) {
        ioExecutor.execute { onReady(resolveBytesSync(context, src)) }
    }

    fun resolveFilePathAsync(context: Context, src: String, onReady: (String?) -> Unit) {
        ioExecutor.execute {
            val appCtx = context.applicationContext
            TitanCppDiskBridge.initDisk(appCtx)
            val key = normalizeKey(src)
            var path = try { TitanCppDiskBridge.nativeGetAssetPath(key) } catch (_: Throwable) { null }
            if (path == null) {
                val bytes = resolveBytesSync(appCtx, src)
                if (bytes != null && bytes.isNotEmpty()) {
                    path = try { TitanCppDiskBridge.nativeGetAssetPath(key) } catch (_: Throwable) { null }
                }
            }
            onReady(path)
        }
    }
}
