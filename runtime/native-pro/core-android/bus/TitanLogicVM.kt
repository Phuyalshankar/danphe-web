package org.danphe.nativepro.bus

import org.danphe.nativepro.drivers.RegSymbols

/**
 * TitanLogicVM.kt
 * Danphe-Native Pro
 *
 * Pure 16-bit/Fixed-Point Register Bytecode VM (Zero-JS, Zero-GC, Zero-Regex).
 * Executes compiled `logic(() => { ... })` and `onClick={() => { ... }}` blocks
 * across opcodes 1..29 inside TitanBus registers in < 1 microsecond.
 * Strictly <= 260 lines.
 */
object TitanLogicVM {
    private const val OP_PUSH_INT   = 1
    private const val OP_LOAD_REG   = 2
    private const val OP_STORE_REG  = 3
    private const val OP_ADD        = 4
    private const val OP_SUB        = 5
    private const val OP_MUL        = 6
    private const val OP_DIV        = 7
    private const val OP_MOD        = 8
    private const val OP_EQ         = 9
    private const val OP_NEQ        = 10
    private const val OP_LT         = 11
    private const val OP_LTE        = 12
    private const val OP_GT         = 13
    private const val OP_GTE        = 14
    private const val OP_AND        = 15
    private const val OP_OR         = 16
    private const val OP_NOT        = 17
    private const val OP_JZ         = 18
    private const val OP_JMP        = 19
    private const val OP_PUSH_FIXED = 20
    private const val OP_LOAD_STR   = 21
    private const val OP_STORE_STR  = 22
    private const val OP_ARR_LEN    = 23
    private const val OP_ARR_GET    = 24
    private const val OP_CLAMP      = 25
    private const val OP_SCALE      = 26
    private const val OP_TRIG_SIN   = 27
    private const val OP_FMT_NUM    = 28
    private const val OP_EMIT_TX    = 29
    private const val OP_ARR_NEW    = 30
    private const val OP_ARR_PUSH   = 31
    private const val OP_ARR_SET    = 32
    private const val OP_ARR_DEL    = 33
    private const val OP_ARR_CLEAR  = 34

    private const val MAX_STEPS = 512
    private const val MAX_CASCADE_DEPTH = 16
    private val cascadeDepth = ThreadLocal.withInitial { 0 }

    // Quarter-wave sin LUT (0..90 deg scaled x1000) for zero-alloc waveform/dial math
    private val SIN_Q1_LUT = intArrayOf(
        0, 17, 35, 52, 70, 87, 105, 122, 139, 156, 174, 191, 208, 225, 242, 259,
        276, 292, 309, 326, 342, 358, 375, 391, 407, 423, 438, 454, 469, 485, 500, 515,
        530, 545, 559, 574, 588, 602, 616, 629, 643, 656, 669, 682, 695, 707, 719, 731,
        743, 755, 766, 777, 788, 799, 809, 819, 829, 839, 848, 857, 866, 875, 883, 891,
        899, 906, 914, 921, 927, 934, 940, 946, 951, 956, 961, 966, 970, 974, 978, 982,
        985, 988, 990, 993, 995, 996, 998, 999, 999, 1000, 1000
    )

    private fun sinDegX1000(degInput: Int): Int {
        var d = degInput % 360
        if (d < 0) d += 360
        return when {
            d <= 90 -> SIN_Q1_LUT[d]
            d <= 180 -> SIN_Q1_LUT[180 - d]
            d <= 270 -> -SIN_Q1_LUT[d - 180]
            else -> -SIN_Q1_LUT[360 - d]
        }
    }

    private fun parseOps(opsStr: String): IntArray {
        val clean = opsStr.trim()
        if (clean.isEmpty()) return IntArray(0)
        val parts = clean.split(",")
        val out = IntArray(parts.size)
        for (i in parts.indices) {
            out[i] = parts[i].trim().toIntOrNull() ?: 0
        }
        return out
    }

    private fun parseStringTable(tail: String?): Array<String> {
        if (tail.isNullOrEmpty() || !tail.startsWith("strs:")) return emptyArray()
        val raw = tail.substring(5)
        if (raw.isEmpty()) return emptyArray()
        val parts = raw.split('\u001f')
        return Array(parts.size) { idx -> parts[idx].replace("\\x7c", "|") }
    }

    fun registerReactive(actionStr: String) {
        if (!actionStr.startsWith("logic:")) return
        val payload = actionStr.substring(6)
        val sep = payload.indexOf('|')
        if (sep < 0) return
        val depsPart = payload.substring(0, sep).trim()
        val rest = payload.substring(sep + 1)
        val sep2 = rest.indexOf('|')
        val opsPart = if (sep2 >= 0) rest.substring(0, sep2) else rest
        val strs = if (sep2 >= 0) parseStringTable(rest.substring(sep2 + 1)) else emptyArray()
        val ops = parseOps(opsPart)
        if (ops.isEmpty()) return

        if (depsPart.isNotEmpty()) {
            for (dep in depsPart.split(",")) {
                val dot = dep.indexOf('.')
                if (dot <= 0) continue
                val reg = dep.substring(0, dot).trim().toIntOrNull() ?: continue
                val slot = dep.substring(dot + 1).trim().toIntOrNull() ?: 0
                TitanBus.rx(reg, slot) { execute(ops, strs) }
            }
        }
        execute(ops, strs)
    }

    fun executeCalc(actionStr: String) {
        if (!actionStr.startsWith("calc:")) return
        val rest = actionStr.substring(5)
        val sep = rest.indexOf('|')
        val opsPart = if (sep >= 0) rest.substring(0, sep) else rest
        val strs = if (sep >= 0) parseStringTable(rest.substring(sep + 1)) else emptyArray()
        val ops = parseOps(opsPart)
        if (ops.isNotEmpty()) execute(ops, strs)
    }

    fun execute(ops: IntArray, strTable: Array<String> = emptyArray()) {
        val depth = cascadeDepth.get() ?: 0
        if (depth >= MAX_CASCADE_DEPTH) return
        cascadeDepth.set(depth + 1)
        try {
            val stack = IntArray(64)
            val locals = IntArray(32)
            var sp = 0
            var pc = 0
            var steps = 0
            var lastStr = ""
            val n = ops.size
            while (pc < n && steps++ < MAX_STEPS) {
                when (ops[pc++]) {
                    OP_PUSH_INT, OP_PUSH_FIXED -> if (pc < n && sp < 64) stack[sp++] = ops[pc++]
                    OP_LOAD_REG -> if (pc + 1 < n && sp < 64) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        stack[sp++] = if (r == 0xFE00 && s in 0..31) locals[s] else TitanBus.getLastInt(r, s, 0)
                    }
                    OP_STORE_REG -> if (pc + 1 < n && sp > 0) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        val v = stack[--sp]
                        if (r == 0xFE00 && s in 0..31) locals[s] = v else TitanBus.tx(r, s, v)
                    }
                    OP_ADD -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = stack[sp - 1] + b }
                    OP_SUB -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = stack[sp - 1] - b }
                    OP_MUL -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = stack[sp - 1] * b }
                    OP_DIV -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (b != 0) stack[sp - 1] / b else 0 }
                    OP_MOD -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (b != 0) stack[sp - 1] % b else 0 }
                    OP_EQ  -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] == b) 1 else 0 }
                    OP_NEQ -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] != b) 1 else 0 }
                    OP_LT  -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] < b) 1 else 0 }
                    OP_LTE -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] <= b) 1 else 0 }
                    OP_GT  -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] > b) 1 else 0 }
                    OP_GTE -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] >= b) 1 else 0 }
                    OP_AND -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] != 0 && b != 0) 1 else 0 }
                    OP_OR  -> if (sp >= 2) { val b = stack[--sp]; stack[sp - 1] = if (stack[sp - 1] != 0 || b != 0) 1 else 0 }
                    OP_NOT -> if (sp >= 1) { stack[sp - 1] = if (stack[sp - 1] == 0) 1 else 0 }
                    OP_JZ  -> if (pc < n && sp > 0) {
                        val target = ops[pc++]
                        if (stack[--sp] == 0) pc = target
                    }
                    OP_JMP -> if (pc < n) pc = ops[pc++]
                    OP_LOAD_STR -> if (pc + 1 < n && sp < 64) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        lastStr = TitanBus.getLastString(r, s) ?: ""
                        stack[sp++] = lastStr.toIntOrNull() ?: lastStr.length
                    }
                    OP_STORE_STR -> if (pc + 2 < n) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        val strIdx = ops[pc++]
                        val outStr = if (strIdx in strTable.indices) strTable[strIdx] else lastStr
                        TitanBus.txString(r, s, outStr)
                    }
                    OP_ARR_LEN -> if (pc + 1 < n && sp < 64) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        stack[sp++] = TitanBus.getArrayLen(r, s)
                    }
                    OP_ARR_GET -> if (pc + 1 < n && sp > 0) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        stack[sp - 1] = TitanBus.getArrayItem(r, s, stack[sp - 1])
                    }
                    OP_ARR_NEW -> if (pc + 1 < n) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        TitanBus.newArray(r, s)
                    }
                    OP_ARR_PUSH -> if (pc + 1 < n && sp > 0) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        TitanBus.pushArrayItem(r, s, stack[--sp])
                    }
                    OP_ARR_SET -> if (pc + 1 < n && sp >= 2) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        val value = stack[--sp]
                        val idx = stack[--sp]
                        TitanBus.setArrayItem(r, s, idx, value)
                    }
                    OP_ARR_DEL -> if (pc + 1 < n && sp > 0) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        TitanBus.deleteArrayItem(r, s, stack[--sp])
                    }
                    OP_ARR_CLEAR -> if (pc + 1 < n) {
                        val r = ops[pc++]
                        val s = ops[pc++]
                        TitanBus.clearArray(r, s)
                    }
                    OP_CLAMP -> if (sp >= 3) {
                        val maxV = stack[--sp]
                        val minV = stack[--sp]
                        val v = stack[sp - 1]
                        stack[sp - 1] = if (v < minV) minV else if (v > maxV) maxV else v
                    }
                    OP_SCALE -> if (sp >= 5) {
                        val outMax = stack[--sp]
                        val outMin = stack[--sp]
                        val inMax = stack[--sp]
                        val inMin = stack[--sp]
                        val v = stack[sp - 1]
                        val den = inMax - inMin
                        stack[sp - 1] = if (den == 0) outMin else (outMin + ((v.toLong() - inMin) * (outMax - outMin) / den)).toInt()
                    }
                    OP_TRIG_SIN -> if (sp >= 1) {
                        stack[sp - 1] = sinDegX1000(stack[sp - 1])
                    }
                    OP_FMT_NUM -> if (pc + 3 < n && sp > 0) {
                        val dec = ops[pc++]
                        val r = ops[pc++]
                        val s = ops[pc++]
                        val unitIdx = ops[pc++]
                        val rawVal = stack[--sp]
                        val unit = if (unitIdx in strTable.indices) strTable[unitIdx] else ""
                        val formatted = formatFixed(rawVal, dec, unit)
                        lastStr = formatted
                        TitanBus.txString(r, s, formatted)
                    }
                    OP_EMIT_TX -> if (pc + 2 < n && sp > 0) {
                        val kind = ops[pc++]
                        val r = ops[pc++]
                        val s = ops[pc++]
                        val v = stack[--sp]
                        when (kind) {
                            1 -> {
                                val resolvedReg = if (r > 0) r else RegSymbols.AUDIO_FILE_CTRL
                                TitanBus.tx(resolvedReg, s, v)
                                if (lastStr.isNotEmpty()) TitanBus.txString(RegSymbols.AUDIO_FILE_URI, s, lastStr)
                            }
                            2 -> TitanBus.tx(if (r > 0) r else RegSymbols.REG_NAV_CTRL, s, v)
                            else -> TitanBus.tx(r, s, v)
                        }
                    }
                    else -> break
                }
            }
        } finally {
            cascadeDepth.set(depth)
        }
    }

    private fun formatFixed(raw: Int, decimals: Int, unit: String): String {
        val sb = StringBuilder(24)
        if (decimals <= 0) {
            sb.append(raw)
        } else {
            val absV = kotlin.math.abs(raw.toLong())
            if (raw < 0) sb.append('-')
            val whole = absV / 1000L
            val fracMilli = (absV % 1000L).toInt()
            sb.append(whole).append('.')
            when (decimals) {
                1 -> sb.append((fracMilli + 50) / 100 % 10)
                2 -> {
                    val f = ((fracMilli + 5) / 10).coerceIn(0, 99)
                    if (f < 10) sb.append('0')
                    sb.append(f)
                }
                else -> {
                    if (fracMilli < 100) sb.append('0')
                    if (fracMilli < 10) sb.append('0')
                    sb.append(fracMilli)
                }
            }
        }
        if (unit.isNotEmpty()) sb.append(' ').append(unit)
        return sb.toString()
    }
}
