package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import java.nio.ByteBuffer
import java.util.concurrent.CopyOnWriteArrayList

/**
 * TitanCppDiskBridge.kt
 * Danphe-Native Pro
 *
 * Crash-Isolated, Lazy-Loaded SISO JNI Bridge to C++17 TitanEmbeddedCore
 * (DataIO + RingPool + JsonSisoEdge + SocketCore).
 * Supports Int, UTF-8 String, and Zero-Copy DirectByteBuffer SISO channels.
 * Strictly <= 110 lines.
 */
object TitanCppDiskBridge {
    @Volatile private var loadAttempted = false
    @Volatile private var loaded = false
    @Volatile private var diskInitialized = false
    private val binaryListeners = CopyOnWriteArrayList<(Int, Int, ByteArray) -> Unit>()
    private val udpMediaListeners = CopyOnWriteArrayList<(Int, Int, Int, Int, ByteArray) -> Unit>()

    @Synchronized
    fun ensureLoaded(): Boolean {
        if (loadAttempted) return loaded
        loadAttempted = true
        return try {
            System.loadLibrary("danphe_vdisk")
            loaded = true
            try { nativeBindSisoBridge() } catch (_: Throwable) {}
            true
        } catch (t: Throwable) {
            Log.e("TitanCppDiskBridge", "Native lib load notice: ${t.message}")
            loaded = false
            false
        }
    }

    @JvmStatic
    fun onNativeSisoInt(reg: Int, slot: Int, value: Int) {
        TitanBus.onReceiveInt(reg, slot, value)
    }

    @JvmStatic
    fun onNativeSisoString(reg: Int, slot: Int, value: String?) {
        if (value != null) {
            TitanBus.onReceiveString(reg, slot, value)
        }
    }

    @JvmStatic
    fun onNativeSisoBytes(reg: Int, slot: Int, buf: ByteBuffer?) {
        if (buf == null) return
        val bytes = ByteArray(buf.remaining())
        buf.get(bytes)
        for (listener in binaryListeners) {
            try { listener(reg, slot, bytes) } catch (_: Throwable) {}
        }
    }

    fun onSisoBytes(listener: (Int, Int, ByteArray) -> Unit) {
        binaryListeners.add(listener)
    }

    @JvmStatic
    fun onNativeUdpMedia(packetType: Int, senderId: Int, targetId: Int, codecId: Int, payload: ByteArray?) {
        val data = payload ?: ByteArray(0)
        for (listener in udpMediaListeners) {
            try { listener(packetType, senderId, targetId, codecId, data) } catch (_: Throwable) {}
        }
    }

    fun onUdpMedia(listener: (Int, Int, Int, Int, ByteArray) -> Unit) {
        udpMediaListeners.add(listener)
    }

    @Synchronized
    fun initDisk(context: Context): Boolean {
        if (diskInitialized) return true
        if (!ensureLoaded()) return false
        return try {
            diskInitialized = nativeInit(context.filesDir.absolutePath)
            diskInitialized
        } catch (t: Throwable) {
            Log.e("TitanCppDiskBridge", "Native disk init notice: ${t.message}")
            false
        }
    }

    fun isAvailable(): Boolean = ensureLoaded()

    fun safePushSisoInt(reg: Int, slot: Int, value: Int) {
        if (!ensureLoaded()) return
        try { nativePushSisoInt(reg, slot, value) } catch (_: Throwable) {}
    }

    external fun nativeBindSisoBridge(): Boolean
    external fun nativePushSisoInt(reg: Int, slot: Int, value: Int)
    external fun nativeInit(baseDir: String): Boolean
    external fun nativePutKV(key: String, value: String, regId: Int = 0, slot: Int = 0, mediaId: Int = 0): Boolean
    external fun nativeGetKV(key: String): String?
    external fun nativeDeleteKV(key: String): Boolean
    external fun nativeSearchKV(query: String, limit: Int = 50): Array<String>
    external fun nativeGetRangeKV(startIdx: Int, count: Int): Array<String>
    external fun nativeCompact(): Boolean
    external fun nativeGetStats(): IntArray
    external fun nativeStartUdpTelemetry(port: Int): Boolean
    external fun nativeStopUdpTelemetry()
    external fun nativeConvertJsonToSiso(json: String, baseReg: Int = 0x0410): Array<String>
    external fun nativeIngestJsonToRows(json: String, regId: Int, append: Boolean = false): Int
    external fun nativeGetRowCount(regId: Int): Int
    external fun nativeGetRowFields(regId: Int, position: Int): Array<String>
    external fun nativeUpdateRowField(regId: Int, position: Int, key: String, value: String): Boolean
    external fun nativeDeleteRow(regId: Int, position: Int): Boolean
    external fun nativeClearRows(regId: Int): Boolean
    external fun nativeAppendRowFields(regId: Int, pairs: Array<String>): Boolean
    external fun nativeWriteAsset(name: String, data: ByteArray): Boolean
    external fun nativeReadAsset(name: String): ByteArray?
    external fun nativeGetAssetPath(name: String): String?
    external fun nativePutMediaBlob(name: String, data: ByteArray): Int
    external fun nativeGetMediaBlobById(mediaId: Int): ByteArray?
    external fun nativeSetMediaQuota(maxQuotaBytes: Long)
    external fun nativeGetMediaStats(): LongArray
    external fun nativeGetMediaIndexCounts(): IntArray
    external fun nativePutMediaWithTail(mediaType: String, tail: String, ext: String, data: ByteArray, scope: Int = 0, ownerId: String = "", replaceExisting: Boolean = false): String?
    external fun nativeGetLatestMediaByTail(tail: String, scopeFilter: Int = -1, ownerFilter: String = ""): String?
    external fun nativeListMediaByTail(tail: String, limit: Int = 50, scopeFilter: Int = -1): Array<String>
    external fun nativeSetMediaScope(mediaId: Int, scope: Int): Boolean
    external fun nativeDeleteMediaById(mediaId: Int): Boolean
    external fun nativeBuildSyncDeltaFrame(tail: String, includeDirect: Boolean = false): ByteArray?
    external fun nativeBuildSyncChunkReq(mediaId: Int, offset: Int, chunkSize: Int = 65536): ByteArray?
    external fun nativeHandleSyncFrame(frame: ByteArray): ByteArray?
    external fun nativeParseDolp(dolpBytes: ByteArray): Array<ByteArray>?
    external fun nativeUnifiedBusInit(tcpHost: String?, tcpPort: Int, udpHost: String?, udpPort: Int): Boolean
    external fun nativeUnifiedBusTxInt(reg: Int, slot: Int, value: Int): Int
    external fun nativeUnifiedBusSendUdpMedia(packetType: Int, senderId: Int, targetId: Int, codecId: Int, payload: ByteArray?): Int
    external fun nativeUnifiedBusStop()
    external fun nativeDeviceFinderStart(
        listenPort: Int, flags: Int, tcpPort: Int, udpPort: Int,
        selfId: String, selfName: String, selfIp: String
    ): Boolean
    external fun nativeDeviceFinderProbe(port: Int)
    external fun nativeDeviceFinderGetPeers(): Array<String>
    external fun nativeDeviceFinderStop()
}
