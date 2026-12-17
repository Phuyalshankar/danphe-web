package org.danphe.nativepro.drivers

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/**
 * TitanVdiskManager.kt
 * Danphe-Native Pro
 *
 * Unified Tail-Driven Virtual Disk Manager (Pick -> media.vdisk -> mediaId -> DB + SISO Sync).
 * - Default scope is VIS_PRIVATE (0, Fail-Closed); VIS_PUBLIC (1) & VIS_DIRECT (2) enable SISO sync.
 * - Strictly <= 200 lines, Zero-JSON, Zero-Regex.
 */
object TitanVdiskManager {
    private const val TAG = "TitanVdiskManager"
    const val REQ_VDISK_PICK = 0x5644

    const val VIS_PRIVATE = 0
    const val VIS_PUBLIC  = 1
    const val VIS_DIRECT  = 2

    private data class PendingPick(
        val tail: String,
        val scope: Int,
        val mediaType: String,
        val targetReg: Int,
        val targetSlot: Int
    )

    private const val UDP_BEACON_PORT = 9095
    private const val TCP_SYNC_PORT   = 9096

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val netExecutor = Executors.newCachedThreadPool()
    private val tailListeners = ConcurrentHashMap<String, CopyOnWriteArrayList<(Int, String) -> Unit>>()
    @Volatile private var pendingPick: PendingPick? = null
    @Volatile private var syncLoopBound = false

    private fun localLanIps(): Set<String> {
        val ips = HashSet<String>()
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return ips
            while (ifaces.hasMoreElements()) {
                val addrs = ifaces.nextElement().inetAddresses
                while (addrs.hasMoreElements()) {
                    val a = addrs.nextElement()
                    if (!a.isLoopbackAddress && a is Inet4Address) {
                        a.hostAddress?.let { ips.add(it) }
                    }
                }
            }
        } catch (_: Throwable) {}
        return ips
    }

    private fun extractTail(fullName: String): String {
        val base = fullName.substringAfterLast('/').substringBeforeLast('.')
        val d1 = base.indexOf('-')
        if (d1 < 0) return base.lowercase()
        val d2 = base.indexOf('-', d1 + 1)
        return (if (d2 < 0) base else base.substring(d2 + 1)).lowercase()
    }

    fun ensureSyncLoopBound() {
        if (syncLoopBound) return
        syncLoopBound = true

        // 1. Live UI refresh whenever C++ commits a synced blob from another phone
        TitanBus.rxString(RegSymbols.REG_ASSET_DISK, 2) { completedName ->
            if (completedName.isNotEmpty()) {
                val tail = extractTail(completedName)
                val diskUri = "disk://$completedName"
                tailListeners[tail]?.forEach { cb ->
                    try { cb(0, diskUri) } catch (_: Throwable) {}
                }
            }
        }

        // 2. TCP 64KB Chunk Server (serves VS_CHUNK_REQ directly from media.vdisk; C++ blocks private!)
        netExecutor.execute {
            try {
                val server = ServerSocket().apply {
                    reuseAddress = true
                    bind(InetSocketAddress(TCP_SYNC_PORT))
                }
                while (true) {
                    val client = server.accept()
                    netExecutor.execute {
                        try {
                            client.soTimeout = 10000
                            val inp = DataInputStream(client.getInputStream())
                            val out = DataOutputStream(client.getOutputStream())
                            while (true) {
                                val reqLen = inp.readInt()
                                if (reqLen <= 0 || reqLen > 131072) break
                                val reqBuf = ByteArray(reqLen)
                                inp.readFully(reqBuf)
                                val reply = TitanCppDiskBridge.nativeHandleSyncFrame(reqBuf) ?: break
                                if (reply.isEmpty()) break
                                out.writeInt(reply.size)
                                out.write(reply)
                                out.flush()
                            }
                        } catch (_: Throwable) {
                        } finally {
                            try { client.close() } catch (_: Throwable) {}
                        }
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "TCP sync server notice: ${t.message}")
            }
        }

        // 3. UDP LAN Beacon Listener (receives VS_DELTA_HEAD -> pulls missing 64KB chunks over TCP)
        netExecutor.execute {
            try {
                val sock = DatagramSocket(null).apply {
                    reuseAddress = true
                    broadcast = true
                    bind(InetSocketAddress(UDP_BEACON_PORT))
                }
                val buf = ByteArray(1024)
                while (true) {
                    val pkt = DatagramPacket(buf, buf.size)
                    sock.receive(pkt)
                    val senderIp = pkt.address?.hostAddress ?: continue
                    if (localLanIps().contains(senderIp)) continue
                    val len = pkt.length
                    if (len < 10 || buf[0] != 'V'.code.toByte() || buf[1] != 'S'.code.toByte()) continue
                    val beacon = buf.copyOf(len)
                    netExecutor.execute { pullMissingFromPeer(senderIp, beacon) }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "UDP beacon listener notice: ${t.message}")
            }
        }
    }

    private fun pullMissingFromPeer(peerIp: String, deltaHeadFrame: ByteArray) {
        try {
            var nextReq = TitanCppDiskBridge.nativeHandleSyncFrame(deltaHeadFrame) ?: return
            if (nextReq.size < 16 || nextReq[2] != 0x02.toByte()) return
            Socket().use { sock ->
                sock.connect(InetSocketAddress(peerIp, TCP_SYNC_PORT), 4000)
                sock.soTimeout = 10000
                val out = DataOutputStream(sock.getOutputStream())
                val inp = DataInputStream(sock.getInputStream())
                var guard = 0
                while (guard++ < 4096) {
                    out.writeInt(nextReq.size)
                    out.write(nextReq)
                    out.flush()
                    val respLen = inp.readInt()
                    if (respLen <= 0 || respLen > 262144) break
                    val chunkFrame = ByteArray(respLen)
                    inp.readFully(chunkFrame)
                    val ackOrNext = TitanCppDiskBridge.nativeHandleSyncFrame(chunkFrame) ?: break
                    if (ackOrNext.size >= 4 && ackOrNext[2] == 0x04.toByte()) break // VS_CHUNK_ACK (done!)
                    if (ackOrNext.size < 16 || ackOrNext[2] != 0x02.toByte()) break
                    nextReq = ackOrNext
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Peer pull from $peerIp notice: ${t.message}")
        }
    }

    private fun compressPickedImage(rawBytes: ByteArray, tail: String, origExt: String): Pair<ByteArray, String> {
        if (origExt == "png" && rawBytes.size <= 131072) return rawBytes to "png"
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
            val w = bounds.outWidth
            val h = bounds.outHeight
            if (w <= 0 || h <= 0) return rawBytes to origExt

            val maxDim = if (tail.equals("profile", true) || tail.equals("avatar", true)) 512 else 1280
            var sample = 1
            while ((w / sample) > maxDim * 2 || (h / sample) > maxDim * 2) sample *= 2

            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, opts) ?: return rawBytes to origExt
            val scaled = if (decoded.width > maxDim || decoded.height > maxDim) {
                val ratio = minOf(maxDim.toFloat() / decoded.width, maxDim.toFloat() / decoded.height)
                val nw = maxOf(1, (decoded.width * ratio).toInt())
                val nh = maxOf(1, (decoded.height * ratio).toInt())
                Bitmap.createScaledBitmap(decoded, nw, nh, true).also {
                    if (it !== decoded) decoded.recycle()
                }
            } else decoded

            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 82, baos)
            scaled.recycle()
            val out = baos.toByteArray()
            if (out.isNotEmpty() && out.size < rawBytes.size) out to "jpg" else rawBytes to origExt
        } catch (_: Throwable) {
            rawBytes to origExt
        }
    }

    fun parseScope(raw: String?): Int {
        val s = raw?.trim()?.lowercase() ?: return VIS_PRIVATE
        return when (s) {
            "public" -> VIS_PUBLIC
            "direct", "friends" -> VIS_DIRECT
            else -> VIS_PRIVATE
        }
    }

    fun onTailUpdated(tail: String, listener: (mediaId: Int, diskUri: String) -> Unit) {
        val key = tail.trim().lowercase()
        if (key.isEmpty()) return
        tailListeners.getOrPut(key) { CopyOnWriteArrayList() }.add(listener)
    }

    fun resolveLatestUri(context: Context, tail: String, scopeFilter: Int = -1): String? {
        val appCtx = context.applicationContext
        if (!TitanCppDiskBridge.initDisk(appCtx)) return null
        ensureSyncLoopBound()
        val res = try {
            TitanCppDiskBridge.nativeGetLatestMediaByTail(tail.trim(), scopeFilter)
        } catch (_: Throwable) { null } ?: return null
        val sep = res.indexOf('|')
        if (sep <= 0 || sep + 1 >= res.length) return null
        return "disk://" + res.substring(sep + 1)
    }

    fun openPicker(
        activity: Activity,
        tail: String,
        scope: Int = VIS_PRIVATE,
        mediaType: String = "image",
        targetReg: Int = 0,
        targetSlot: Int = 0
    ) {
        val safeTail = tail.trim().ifEmpty { "media" }
        val mime = when (mediaType.lowercase()) {
            "video" -> "video/*"
            "music", "audio" -> "audio/*"
            else -> "image/*"
        }
        pendingPick = PendingPick(safeTail, scope, mediaType.lowercase(), targetReg, targetSlot)
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mime
            }
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, REQ_VDISK_PICK)
        } catch (t: Throwable) {
            Log.w(TAG, "Picker launch failed: ${t.message}")
            pendingPick = null
        }
    }

    fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQ_VDISK_PICK) return false
        val req = pendingPick
        pendingPick = null
        if (resultCode != Activity.RESULT_OK || req == null) return true
        val uri: Uri = data?.data ?: return true

        val appCtx = activity.applicationContext
        ioExecutor.execute {
            try {
                if (!TitanCppDiskBridge.initDisk(appCtx)) return@execute
                val rawBytes = appCtx.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@execute
                if (rawBytes.isEmpty()) return@execute

                val mime = appCtx.contentResolver.getType(uri) ?: ""
                val origExt = when {
                    mime.contains("png") -> "png"
                    mime.contains("webp") -> "webp"
                    mime.contains("mp4") -> "mp4"
                    mime.contains("mpeg") || mime.contains("mp3") -> "mp3"
                    mime.contains("m4a") || mime.contains("aac") -> "m4a"
                    req.mediaType == "video" -> "mp4"
                    req.mediaType == "music" -> "m4a"
                    else -> "jpg"
                }

                val (bytes, ext) = if (req.mediaType == "image") {
                    compressPickedImage(rawBytes, req.tail, origExt)
                } else {
                    rawBytes to origExt
                }

                ensureSyncLoopBound()
                val saved = TitanCppDiskBridge.nativePutMediaWithTail(req.mediaType, req.tail, ext, bytes, req.scope)
                    ?: return@execute
                val sep = saved.indexOf('|')
                if (sep <= 0 || sep + 1 >= saved.length) return@execute
                val mediaId = saved.substring(0, sep).toIntOrNull() ?: return@execute
                val fullName = saved.substring(sep + 1)
                val diskUri = "disk://$fullName"

                // Store lightweight per-pick metadata record in TitanDataIO DB (timestamp + tail + scope + mediaId)
                val ts = (System.currentTimeMillis() / 1000L).toString()
                TitanCppDiskBridge.nativePutKV(
                    "pick:${req.tail}:$mediaId",
                    "mediaId=$mediaId|name=$fullName|tail=${req.tail}|scope=${req.scope}|ts=$ts",
                    if (req.targetReg > 0) req.targetReg else RegSymbols.REG_ASSET_DISK,
                    req.targetSlot,
                    mediaId
                )

                // Publish mediaId + diskUri onto SISO TitanBus for DB/UI consumers
                if (req.targetReg > 0) {
                    TitanBus.tx(req.targetReg, 0, mediaId)
                    TitanBus.txString(req.targetReg, req.targetSlot, diskUri)
                }
                TitanBus.tx(RegSymbols.REG_ASSET_DISK, 0, mediaId)
                TitanBus.txString(RegSymbols.REG_ASSET_DISK, 1, diskUri)

                // Notify all live <image tail="..."> views immediately
                tailListeners[req.tail.lowercase()]?.forEach { cb ->
                    try { cb(mediaId, diskUri) } catch (_: Throwable) {}
                }

                // Trigger SISO Delta Beacon if non-private (public or direct)
                if (req.scope != VIS_PRIVATE) {
                    broadcastDeltaBeacon(req.tail, req.scope == VIS_DIRECT)
                }
            } catch (t: Throwable) {
                Log.w(TAG, "VDisk pick ingest error: ${t.message}")
            }
        }
        return true
    }

    fun setLatestScope(context: Context, tail: String, newScope: Int, onDone: ((Boolean) -> Unit)? = null) {
        val appCtx = context.applicationContext
        ioExecutor.execute {
            val ok = try {
                if (!TitanCppDiskBridge.initDisk(appCtx)) false
                else {
                    val latest = TitanCppDiskBridge.nativeGetLatestMediaByTail(tail.trim(), -1)
                    val id = latest?.substringBefore('|')?.toIntOrNull() ?: 0
                    if (id > 0 && TitanCppDiskBridge.nativeSetMediaScope(id, newScope)) {
                        if (newScope != VIS_PRIVATE) broadcastDeltaBeacon(tail.trim(), newScope == VIS_DIRECT)
                        true
                    } else false
                }
            } catch (_: Throwable) { false }
            onDone?.invoke(ok)
        }
    }

    fun broadcastDeltaBeacon(tail: String, includeDirect: Boolean = false) {
        ensureSyncLoopBound()
        netExecutor.execute {
            try {
                val frame = TitanCppDiskBridge.nativeBuildSyncDeltaFrame(tail, includeDirect) ?: return@execute
                if (frame.isEmpty()) return@execute
                DatagramSocket().use { sock ->
                    sock.broadcast = true
                    val pkt = DatagramPacket(frame, frame.size, InetAddress.getByName("255.255.255.255"), UDP_BEACON_PORT)
                    sock.send(pkt)
                }
            } catch (t: Throwable) {
                Log.w(TAG, "Delta beacon broadcast notice: ${t.message}")
            }
        }
    }
}
