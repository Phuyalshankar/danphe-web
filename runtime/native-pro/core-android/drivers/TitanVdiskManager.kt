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
    private val inFlightPulls = ConcurrentHashMap.newKeySet<String>()
    private val peerIpByOwner = ConcurrentHashMap<String, String>()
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

    private fun extractOwnerId(fullName: String): String {
        // Canonical disk path: <scope>/<ownerId>/<id>-<tail>.<ext>
        val p1 = fullName.indexOf('/')
        if (p1 < 0) return ""
        val p2 = fullName.indexOf('/', p1 + 1)
        if (p2 <= p1 + 1) return ""
        return fullName.substring(p1 + 1, p2).trim()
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

        // 1. Unified Disk -> SISO (0x0310:2) live refresh for ANY owner (own AppBar + peer RightRail/Profile/Recent)
        TitanBus.rxString(RegSymbols.REG_ASSET_DISK, 2) { completedName ->
            if (completedName.isEmpty()) return@rxString
            val diskUri = "disk://$completedName"
            NativeImageLoader.onDiskAssetReady(diskUri)
            val tail = extractTail(completedName)
            val ownerId = extractOwnerId(completedName)
            val myId = TitanDeviceManager.deviceId.trim()
            if (ownerId.isNotEmpty()) {
                tailListeners["$ownerId:$tail"]?.forEach { cb ->
                    try { cb(0, diskUri) } catch (_: Exception) {}
                }
            }
            if (myId.isNotEmpty() && ownerId == myId) {
                tailListeners[tail]?.forEach { cb ->
                    try { cb(0, diskUri) } catch (_: Exception) {}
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

    private fun streamChunkLoop(peerIp: String, initialReq: ByteArray, peerPort: Int = TCP_SYNC_PORT): Boolean {
        var nextReq = initialReq
        Socket().use { sock ->
            sock.connect(InetSocketAddress(peerIp, peerPort), 4000)
            sock.soTimeout = 10000
            val out = DataOutputStream(sock.getOutputStream())
            val inp = DataInputStream(sock.getInputStream())
            var guard = 0
            while (guard++ < 4096) {
                out.writeInt(nextReq.size)
                out.write(nextReq)
                out.flush()
                val respLen = inp.readInt()
                if (respLen <= 0 || respLen > 262144) return false
                val chunkFrame = ByteArray(respLen)
                inp.readFully(chunkFrame)
                val ackOrNext = TitanCppDiskBridge.nativeHandleSyncFrame(chunkFrame) ?: return false
                if (ackOrNext.size >= 4 && ackOrNext[2] == 0x04.toByte()) return true // VS_CHUNK_ACK (done!)
                if (ackOrNext.size < 16 || ackOrNext[2] != 0x02.toByte()) return false
                nextReq = ackOrNext
            }
        }
        return false
    }

    private fun pullMissingFromPeer(peerIp: String, deltaHeadFrame: ByteArray, peerPort: Int = TCP_SYNC_PORT) {
        for (attempt in 1..2) {
            try {
                val firstReq = TitanCppDiskBridge.nativeHandleSyncFrame(deltaHeadFrame) ?: return
                if (firstReq.size < 16 || firstReq[2] != 0x02.toByte()) return
                if (streamChunkLoop(peerIp, firstReq, peerPort)) return
            } catch (t: Throwable) {
                Log.w(TAG, "Peer pull from $peerIp:$peerPort (attempt $attempt) notice: ${t.message}")
            }
            if (attempt < 2) try { Thread.sleep(500L) } catch (_: Throwable) {}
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

    fun onOwnerTailUpdated(ownerId: String, tail: String, listener: (mediaId: Int, diskUri: String) -> Unit) {
        val o = ownerId.trim()
        val t = tail.trim().lowercase()
        if (o.isEmpty() || t.isEmpty()) return
        tailListeners.getOrPut("$o:$t") { CopyOnWriteArrayList() }.add(listener)
    }

    fun notifyOwnTail(tail: String, diskUri: String) {
        val key = tail.trim().lowercase()
        if (key.isEmpty() || diskUri.isEmpty()) return
        tailListeners[key]?.forEach { cb ->
            try { cb(0, diskUri) } catch (_: Exception) {}
        }
    }

    fun resolveLatestUri(context: Context, tail: String, scopeFilter: Int = -1): String? {
        val curId = TitanDeviceManager.deviceId.trim()
        val realId = if (curId.isNotEmpty() && curId != "node_1") curId else try {
            android.provider.Settings.Secure.getString(context.contentResolver, android.provider.Settings.Secure.ANDROID_ID)?.trim().orEmpty()
        } catch (_: Exception) { "" }
        return resolveLatestUriForOwner(context, tail, realId, scopeFilter)
    }

    fun resolveLatestUriForOwner(context: Context, tail: String, ownerId: String, scopeFilter: Int = -1): String? {
        val appCtx = context.applicationContext
        if (!TitanCppDiskBridge.initDisk(appCtx)) return null
        ensureSyncLoopBound()
        val res = try {
            TitanCppDiskBridge.nativeGetLatestMediaByTail(tail.trim(), scopeFilter, ownerId.trim())
        } catch (_: Exception) { null } ?: return null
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
                val ownerId = TitanDeviceManager.deviceId.trim()
                val saved = TitanCppDiskBridge.nativePutMediaWithTail(req.mediaType, req.tail, ext, bytes, req.scope, ownerId)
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

                // Pure Disk -> SISO (0x0310): ZERO HTTP /upload; media.vdisk is the single source of truth
                if (req.targetReg > 0) {
                    TitanBus.tx(req.targetReg, 0, mediaId)
                    TitanBus.txString(req.targetReg, req.targetSlot, diskUri)
                }
                TitanBus.tx(RegSymbols.REG_ASSET_DISK, 0, mediaId)
                TitanBus.txString(RegSymbols.REG_ASSET_DISK, 1, diskUri)

                // Notify own + owner-scoped <image tail="..."> views immediately
                val tKey = req.tail.lowercase()
                tailListeners[tKey]?.forEach { cb ->
                    try { cb(mediaId, diskUri) } catch (_: Exception) {}
                }
                if (ownerId.isNotEmpty()) {
                    tailListeners["$ownerId:$tKey"]?.forEach { cb ->
                        try { cb(mediaId, diskUri) } catch (_: Exception) {}
                    }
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

    private fun extractMediaIdFromUri(diskUri: String): Int {
        val name = diskUri.removePrefix("disk://").substringAfterLast('/')
        val d1 = name.indexOf('-')
        if (d1 < 0) return 0
        val d2 = name.indexOf('-', d1 + 1)
        val seg = if (d2 > d1 + 1) name.substring(d1 + 1, d2) else name.substring(0, d1)
        return seg.toIntOrNull() ?: 0
    }

    private fun buildChunkReqBytes(mediaId: Int, offset: Int = 0, chunkSize: Int = 65536): ByteArray {
        val b = ByteArray(16)
        b[0] = 'V'.code.toByte(); b[1] = 'S'.code.toByte(); b[2] = 0x02.toByte(); b[3] = 0
        b[4] = (mediaId and 0xFF).toByte(); b[5] = ((mediaId shr 8) and 0xFF).toByte()
        b[6] = ((mediaId shr 16) and 0xFF).toByte(); b[7] = ((mediaId shr 24) and 0xFF).toByte()
        b[8] = (offset and 0xFF).toByte(); b[9] = ((offset shr 8) and 0xFF).toByte()
        b[10] = ((offset shr 16) and 0xFF).toByte(); b[11] = ((offset shr 24) and 0xFF).toByte()
        b[12] = (chunkSize and 0xFF).toByte(); b[13] = ((chunkSize shr 8) and 0xFF).toByte()
        b[14] = ((chunkSize shr 16) and 0xFF).toByte(); b[15] = ((chunkSize shr 24) and 0xFF).toByte()
        return b
    }

    /**
     * Direct owner-aware ROM pull over TCP :9096 (`VS_CHUNK_REQ`).
     * Bypasses global `remoteMaxId > localMaxId` collisions when two peers both have mediaId=1..N.
     */
    fun pullMissingUri(context: Context, peerIp: String, diskUri: String) {
        val uri = diskUri.trim()
        if (!uri.startsWith("disk://public/")) return
        val ownerId = extractOwnerId(uri.removePrefix("disk://"))
        val ip = peerIp.trim().ifEmpty { if (ownerId.isNotEmpty()) peerIpByOwner[ownerId].orEmpty() else "" }
        if (ip.isEmpty() || localLanIps().contains(ip)) return
        val remoteId = extractMediaIdFromUri(uri)
        if (remoteId <= 0) return
        if (ownerId.isNotEmpty()) peerIpByOwner[ownerId] = ip
        if (!inFlightPulls.add("$ip|$uri")) return
        val appCtx = context.applicationContext
        ensureSyncLoopBound()
        netExecutor.execute {
            try {
                if (!TitanCppDiskBridge.initDisk(appCtx)) return@execute
                val key = uri.removePrefix("disk://")
                val existing = try { TitanCppDiskBridge.nativeGetAssetPath(key) } catch (_: Exception) { null }
                if (!existing.isNullOrEmpty()) return@execute
                streamChunkLoop(ip, buildChunkReqBytes(remoteId, 0, 65536), TCP_SYNC_PORT)
            } catch (_: Exception) {
            } finally {
                inFlightPulls.remove("$ip|$uri")
            }
        }
    }

    fun broadcastDeltaBeacon(tail: String, includeDirect: Boolean = false) {
        ensureSyncLoopBound()
        netExecutor.execute {
            try {
                val frame = TitanCppDiskBridge.nativeBuildSyncDeltaFrame(tail, includeDirect) ?: return@execute
                if (frame.isEmpty()) return@execute
                val targets = LinkedHashSet<InetAddress>()
                try {
                    val ifaces = NetworkInterface.getNetworkInterfaces()
                    while (ifaces != null && ifaces.hasMoreElements()) {
                        val iface = ifaces.nextElement()
                        if (!iface.isUp || iface.isLoopback) continue
                        for (ia in iface.interfaceAddresses) {
                            if (ia.address is Inet4Address && ia.broadcast != null) targets.add(ia.broadcast)
                        }
                    }
                } catch (_: Exception) {}
                try { targets.add(InetAddress.getByName("255.255.255.255")) } catch (_: Exception) {}
                DatagramSocket().use { sock ->
                    sock.broadcast = true
                    for (dst in targets) {
                        try { sock.send(DatagramPacket(frame, frame.size, dst, UDP_BEACON_PORT)) } catch (_: Exception) {}
                    }
                }
            } catch (t: Exception) {
                Log.w(TAG, "Delta beacon broadcast notice: ${t.message}")
            }
        }
    }
}
