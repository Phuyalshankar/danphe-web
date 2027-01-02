package org.danphe.nativepro.drivers

import android.content.Context
import org.danphe.nativepro.bus.TitanBus
import java.io.File

/**
 * StorageDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Storage & Pure C++ Virtual Disk Bridge.
 * Wires 0x0300 (KV DataIO), 0x0320 (WAL Compact), and 0x0360 (File Ops)
 * directly to C++17 TitanDataIO & TitanMediaDisk via TitanCppDiskBridge.
 * Strictly <= 115 lines.
 */
class StorageDriver(private val context: Context) {

    companion object {
        const val REG_STORAGE_CTRL = 0x0300
        const val REG_STORAGE_KEY  = 0x0301
        const val REG_STORAGE_VAL  = 0x0302
        const val REG_WAL_CTRL     = 0x0320
        const val REG_FILE         = 0x0360

        const val OP_GET       = 1
        const val OP_SET       = 2
        const val OP_KV_DELETE = 3
        const val OP_CLEAR     = 4
        const val OP_FLUSH     = 5
        const val OP_LIST      = 6
        const val OP_COUNT     = 7

        // Legacy 0x0360 file constants (aligned with Bank01_FileIO.js)
        const val OP_OPEN      = 1
        const val OP_READ      = 2
        const val OP_WRITE     = 3
        const val OP_DELETE    = 4

        const val STATUS_IDLE      = 0
        const val STATUS_SUCCESS   = 2
        const val STATUS_NOT_FOUND = 3
        const val STATUS_ERROR     = 4
    }

    private var currentKey: String = ""
    private var currentVal: String = ""
    private var targetPath: String? = null
    private val worker = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val prefs by lazy { context.getSharedPreferences("danphe_kv_fallback", Context.MODE_PRIVATE) }

    fun initialize() {
        TitanHistoryDriver.initialize()
        TitanClockDriver.initialize()
        TitanRelLinkDriver.initialize(context)
        // Optional modular External Display pack (packs/titan-display/, 0 bytes when -Pdisplay=false)
        try {
            val cls = Class.forName("org.danphe.nativepro.display.TitanExtDisplayDriver")
            cls.getMethod("initialize", Context::class.java).invoke(null, context)
        } catch (_: Throwable) {}
        // Pure SISO: never block or load C++ eagerly at boot; lazily attach on first storage op.
        TitanBus.rxString(REG_STORAGE_KEY, 2) { currentKey = it }
        TitanBus.rxString(REG_STORAGE_VAL, 3) { currentVal = it }

        // 0x0300 Slot 0: KV OP_CODE (1=GET,2=SET,3=DELETE,4=CLEAR,5=FLUSH,6=LIST,7=COUNT)
        TitanBus.rx(REG_STORAGE_CTRL, 0) { op ->
            val keySnap = currentKey
            val valSnap = currentVal
            worker.execute {
                val cppReady = TitanCppDiskBridge.initDisk(context)
                when (op) {
                    OP_GET -> {
                        val v = if (cppReady) TitanCppDiskBridge.nativeGetKV(keySnap) else prefs.getString(keySnap, null)
                        if (v != null) {
                            TitanBus.txString(REG_STORAGE_VAL, 3, v)
                            TitanBus.tx(REG_STORAGE_CTRL, 2, STATUS_SUCCESS)
                        } else {
                            TitanBus.txString(REG_STORAGE_VAL, 3, "")
                            TitanBus.tx(REG_STORAGE_CTRL, 2, STATUS_NOT_FOUND)
                        }
                    }
                    OP_SET -> {
                        val saved = if (cppReady) TitanCppDiskBridge.nativePutKV(keySnap, valSnap)
                                    else prefs.edit().putString(keySnap, valSnap).commit()
                        TitanBus.tx(REG_STORAGE_CTRL, 2, if (saved) STATUS_SUCCESS else STATUS_ERROR)
                    }
                    OP_KV_DELETE -> {
                        val removed = if (cppReady) TitanCppDiskBridge.nativeDeleteKV(keySnap)
                                      else prefs.edit().remove(keySnap).commit()
                        TitanBus.tx(REG_STORAGE_CTRL, 2, if (removed) STATUS_SUCCESS else STATUS_NOT_FOUND)
                    }
                    OP_CLEAR -> {
                        val ok = if (cppReady) {
                            val rows = TitanCppDiskBridge.nativeGetRangeKV(0, 200)
                            var n = 0
                            for (line in rows) {
                                val eq = line.indexOf('=')
                                val k = if (eq >= 0) line.substring(0, eq) else line
                                if (k.isNotEmpty() && TitanCppDiskBridge.nativeDeleteKV(k)) n++
                            }
                            n >= 0
                        } else prefs.edit().clear().commit()
                        TitanBus.tx(REG_STORAGE_CTRL, 2, if (ok) STATUS_SUCCESS else STATUS_ERROR)
                    }
                    OP_FLUSH -> {
                        if (cppReady) TitanCppDiskBridge.safePushSisoInt(REG_STORAGE_CTRL, 5, 1)
                        TitanBus.tx(REG_STORAGE_CTRL, 2, STATUS_SUCCESS)
                    }
                    OP_LIST -> {
                        val text = if (cppReady) {
                            val rows = TitanCppDiskBridge.nativeGetRangeKV(0, 100)
                            buildString {
                                for (i in rows.indices) {
                                    if (i > 0) append('\n')
                                    append(rows[i])
                                }
                            }
                        } else {
                            val all = prefs.all
                            buildString {
                                var first = true
                                for ((k, v) in all) {
                                    if (!first) append('\n')
                                    append(k)
                                    append('=')
                                    append(v?.toString() ?: "")
                                    first = false
                                }
                            }
                        }
                        TitanBus.txString(REG_STORAGE_VAL, 3, text)
                        TitanBus.tx(REG_STORAGE_CTRL, 2, STATUS_SUCCESS)
                    }
                    OP_COUNT -> {
                        val count = if (cppReady) {
                            val stats = TitanCppDiskBridge.nativeGetStats()
                            if (stats.isNotEmpty()) stats[0] else 0
                        } else prefs.all.size
                        TitanBus.tx(REG_STORAGE_CTRL, 1, count)
                        TitanBus.txString(REG_STORAGE_VAL, 3, count.toString())
                        TitanBus.tx(REG_STORAGE_CTRL, 2, STATUS_SUCCESS)
                    }
                }
            }
        }

        // 0x0320 Slot 2: WAL Checkpoint / Compact via SISO
        TitanBus.rx(REG_WAL_CTRL, 2) { trigger ->
            if (trigger == 1) {
                worker.execute {
                    if (TitanCppDiskBridge.initDisk(context)) {
                        TitanCppDiskBridge.safePushSisoInt(REG_WAL_CTRL, 1, 1)
                    }
                }
            }
        }

        // 0x0440 Slot 0: C++ UDP SISO Telemetry Listener (start/stop purely via SISO register!)
        TitanBus.rx(RegSymbols.REG_UDP_TELEMETRY_CTRL, 0) { portOrStop ->
            worker.execute {
                TitanCppDiskBridge.safePushSisoInt(RegSymbols.REG_UDP_TELEMETRY_CTRL, 0, portOrStop)
            }
        }

        // 0x0360: Legacy File Ops
        TitanBus.rxString(REG_FILE, 3) { targetPath = it }
        TitanBus.rx(REG_FILE, 0) { op ->
            val path = targetPath ?: return@rx
            val file = if (path.startsWith("/")) File(path) else File(context.filesDir, path)
            if (op == 1) {
                if (file.exists()) {
                    TitanBus.tx(REG_FILE, 2, file.length().toInt())
                    TitanBus.tx(REG_FILE, 4, 1)
                } else {
                    TitanBus.tx(REG_FILE, 4, 3)
                }
            } else if (op == OP_DELETE) {
                TitanBus.tx(REG_FILE, 4, if (file.exists() && file.delete()) 1 else 3)
            }
        }
    }
}
