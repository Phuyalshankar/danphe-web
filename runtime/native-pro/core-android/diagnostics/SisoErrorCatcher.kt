package org.danphe.nativepro.diagnostics

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols

/**
 * SisoErrorCatcher.kt
 * Danphe-Native Pro — Standalone SISO Line-by-Line Error Catcher Module (0x00F0 - 0x00F3)
 *
 * Captures runtime bank exceptions and compile/app line-level diagnostics with exact
 * `fileName` + `lineNumber`, stores them in a bounded ring, and emits binary SISO
 * registers onto TitanBus (and outbound SISO relay via NativeSisoEngine):
 *  - 0x00F0 (REG_ERR_CODE)    : Slot 0=errorCode, Slot 1=lineNumber, Slot 2=colOrFaultReg, Slot 3=totalCount
 *  - 0x00F1 (REG_ERR_SOURCE)  : Slot 0="fileName:lineNumber"
 *  - 0x00F2 (REG_ERR_MESSAGE) : Slot 0=message, Slot 1=bankName or source snippet
 *  - 0x00F3 (REG_ERR_CTRL)    : Slot 0 -> 1=Clear, 2=Replay last error
 *
 * Portable: zero Android framework imports (runs on plain JVM & Android).
 * Re-entrancy guarded so a fault inside an error listener can never cause recursion.
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
object SisoErrorCatcher {
    private const val BANK = "SisoErrorCatcher"
    private const val CAPACITY = 128

    const val CMD_CLEAR = 1
    const val CMD_REPLAY_LAST = 2

    const val ERR_RUNTIME_BANK = 1001
    const val ERR_COMPILE_SYNTAX = 2001

    data class ErrorEntry(
        val code: Int,
        val fileName: String,
        val lineNumber: Int,
        val colOrFaultReg: Int,
        val message: String,
        val context: String,
        val timestampMs: Long
    )

    private val ring = ArrayDeque<ErrorEntry>(CAPACITY)
    private var totalCount: Int = 0
    private var initialized: Boolean = false
    private val inCapture = ThreadLocal.withInitial { false }

    @Synchronized
    fun initialize() {
        if (initialized) return
        initialized = true
        TitanBus.bindOnce("SisoErrorCatcher.ctrl", RegSymbols.REG_ERR_CTRL, 0, BANK) { cmd ->
            when (cmd) {
                CMD_CLEAR -> clear()
                CMD_REPLAY_LAST -> replayLast()
            }
        }
    }

    /**
     * Capture a runtime Throwable from a fault-isolated TitanBus bank/driver.
     * Extracts the first org.danphe.* stack frame (or top frame) for exact file:line.
     */
    fun capture(bankName: String, faultReg: Int, faultSlot: Int, err: Throwable, code: Int = ERR_RUNTIME_BANK) {
        if (inCapture.get() == true) return
        val frames = err.stackTrace
        val frame = frames.firstOrNull { f ->
            val cls = f.className ?: ""
            cls.startsWith("org.danphe.") &&
                !cls.startsWith("org.danphe.nativepro.bus.TitanBus") &&
                !cls.startsWith("org.danphe.nativepro.bus.SisoRingTracer") &&
                !cls.startsWith("org.danphe.nativepro.diagnostics.SisoErrorCatcher")
        } ?: frames.firstOrNull()

        val fileName = frame?.fileName ?: bankName
        val lineNumber = (frame?.lineNumber ?: 0).coerceAtLeast(0)
        val msg = err.message?.takeIf { it.isNotBlank() } ?: err.javaClass.simpleName
        val ctx = "$bankName(reg=0x${(faultReg and 0xFFFF).toString(16).uppercase()}:$faultSlot)"

        captureLine(fileName, lineNumber, faultReg and 0xFFFF, code, msg, ctx)
    }

    /**
     * Capture any explicit line-by-line error (runtime, hotpatch, or compiler).
     */
    fun captureLine(
        fileName: String,
        lineNumber: Int,
        colOrFaultReg: Int,
        code: Int,
        message: String,
        context: String = ""
    ) {
        if (inCapture.get() == true) return
        inCapture.set(true)
        try {
            val entry = ErrorEntry(
                code = code,
                fileName = fileName,
                lineNumber = lineNumber.coerceAtLeast(0),
                colOrFaultReg = colOrFaultReg,
                message = message,
                context = context,
                timestampMs = System.currentTimeMillis()
            )
            val countSnapshot: Int
            synchronized(ring) {
                if (ring.size >= CAPACITY) ring.removeFirst()
                ring.addLast(entry)
                totalCount++
                countSnapshot = totalCount
            }
            emitToBus(entry, countSnapshot)
        } finally {
            inCapture.set(false)
        }
    }

    fun getLastError(): ErrorEntry? = synchronized(ring) { ring.lastOrNull() }

    fun getRecent(limit: Int = 20): List<ErrorEntry> = synchronized(ring) {
        val n = limit.coerceAtMost(ring.size)
        if (n <= 0) emptyList() else ring.toList().takeLast(n)
    }

    fun getTotalCount(): Int = synchronized(ring) { totalCount }

    fun replayLast() {
        val last = getLastError() ?: return
        val cnt = getTotalCount()
        if (inCapture.get() == true) return
        inCapture.set(true)
        try {
            emitToBus(last, cnt)
        } finally {
            inCapture.set(false)
        }
    }

    fun clear() {
        synchronized(ring) {
            ring.clear()
            totalCount = 0
        }
        if (inCapture.get() == true) return
        inCapture.set(true)
        try {
            TitanBus.tx(RegSymbols.REG_ERR_CODE, 0, 0, BANK)
            TitanBus.tx(RegSymbols.REG_ERR_CODE, 1, 0, BANK)
            TitanBus.tx(RegSymbols.REG_ERR_CODE, 2, 0, BANK)
            TitanBus.tx(RegSymbols.REG_ERR_CODE, 3, 0, BANK)
            TitanBus.txString(RegSymbols.REG_ERR_SOURCE, 0, "", BANK)
            TitanBus.txString(RegSymbols.REG_ERR_MESSAGE, 0, "", BANK)
            TitanBus.txString(RegSymbols.REG_ERR_MESSAGE, 1, "", BANK)
        } finally {
            inCapture.set(false)
        }
    }

    private fun emitToBus(entry: ErrorEntry, count: Int) {
        val sourceLoc = if (entry.lineNumber > 0) "${entry.fileName}:${entry.lineNumber}" else entry.fileName
        TitanBus.tx(RegSymbols.REG_ERR_CODE, 0, entry.code, BANK)
        TitanBus.tx(RegSymbols.REG_ERR_CODE, 1, entry.lineNumber, BANK)
        TitanBus.tx(RegSymbols.REG_ERR_CODE, 2, entry.colOrFaultReg, BANK)
        TitanBus.tx(RegSymbols.REG_ERR_CODE, 3, count, BANK)
        TitanBus.txString(RegSymbols.REG_ERR_SOURCE, 0, sourceLoc, BANK)
        TitanBus.txString(RegSymbols.REG_ERR_MESSAGE, 0, entry.message, BANK)
        TitanBus.txString(RegSymbols.REG_ERR_MESSAGE, 1, entry.context, BANK)
    }
}
