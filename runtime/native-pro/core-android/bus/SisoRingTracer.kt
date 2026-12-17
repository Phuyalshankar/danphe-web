package org.danphe.nativepro.bus

import android.util.Log

/**
 * SisoRingTracer.kt
 * Zero-JSON, Zero-Regex debug ring tracer for TitanBus.
 * Records the last 500 TX/RX SISO register transitions for instant diagnostics.
 *
 * Ported from the telecom pack (reg-kotlin/bus/SisoRingTracer.kt) with a
 * JVM-safe symbol map (HashMap instead of SparseArray) so plain unit tests
 * can exercise it without Robolectric.
 */
object SisoRingTracer {
    private const val TAG = "SisoTrace"
    private const val CAPACITY = 500

    @Volatile
    var enabled: Boolean = true

    private val symbols = HashMap<Int, String>(256)
    private val ring = arrayOfNulls<String>(CAPACITY)
    private var cursor = 0
    private var totalCount = 0

    fun registerSymbol(reg: Int, name: String) {
        synchronized(symbols) {
            symbols[reg and 0xFFFF] = name
        }
    }

    fun resolveName(reg: Int): String {
        val key = reg and 0xFFFF
        return synchronized(symbols) { symbols[key] } ?: "0x${key.toString(16).uppercase()}"
    }

    fun record(dir: String, reg: Int, slot: Int, value: String, bankName: String) {
        if (!enabled) return
        val line = "${System.currentTimeMillis() % 100000}ms|$dir|${resolveName(reg)}($reg)|s=$slot|v=$value|$bankName"
        synchronized(ring) {
            ring[cursor] = line
            cursor = (cursor + 1) % CAPACITY
            totalCount++
        }
    }

    fun logBankError(bankName: String, reg: Int, slot: Int, err: Throwable) {
        val message = "[BANK_ERR][$bankName][${resolveName(reg)}($reg):$slot] ${err.message}"
        try {
            Log.e(TAG, message, err)
        } catch (_: Throwable) {
            System.err.println(message)
        }
        org.danphe.nativepro.diagnostics.SisoErrorCatcher.capture(bankName, reg, slot, err)
    }

    fun dumpRecent(limit: Int = 40): List<String> {
        val out = ArrayList<String>(limit)
        synchronized(ring) {
            val count = minOf(totalCount, CAPACITY, limit)
            var idx = (cursor - count + CAPACITY) % CAPACITY
            for (i in 0 until count) {
                ring[idx]?.let { out.add(it) }
                idx = (idx + 1) % CAPACITY
            }
        }
        return out
    }

    fun clear() {
        synchronized(ring) {
            for (i in 0 until CAPACITY) ring[i] = null
            cursor = 0
            totalCount = 0
        }
    }
}
