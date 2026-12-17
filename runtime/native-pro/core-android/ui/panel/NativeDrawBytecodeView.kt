package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanLogicVM

/**
 * NativeDrawBytecodeView.kt (Opcode 0x5E <draw-vm>)
 * Zero-allocation pure Canvas Draw Micro-VM executed from compiled .dolp bytecode.
 * Strictly zero objects created during onDraw().
 */
class NativeDrawBytecodeView(context: Context) : View(context) {

    companion object {
        private const val DRAW_COLOR      = 1
        private const val DRAW_STROKE     = 2
        private const val DRAW_LINE       = 3
        private const val DRAW_RECT       = 4
        private const val DRAW_CIRCLE     = 5
        private const val DRAW_ARC        = 6
        private const val DRAW_PATH_BEGIN = 7
        private const val DRAW_PATH_PT    = 8
        private const val DRAW_PATH_END   = 9
        private const val DRAW_TEXT       = 10
        private const val DRAW_BIND_REG   = 11
    }

    private var vbWidth = 1000f
    private var vbHeight = 400f
    private var ops = IntArray(0)
    private var strTable = emptyArray<String>()
    private var actionSpec = ""
    private val subBag = PanelSpecParser.SubBag()

    // Live bound register scalar cache (max 16 active bindings per draw widget)
    private val bindRegs = IntArray(16)
    private val bindSlots = IntArray(16)
    private val bindValues = IntArray(16)
    private var bindCount = 0

    // Pre-allocated drawing state (Zero-GC onDraw)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(56, 189, 248)
        strokeWidth = 3f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textSize = 28f
    }
    private val cardBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(190, 15, 23, 42)
        style = Paint.Style.FILL
    }
    private val cardBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(51, 65, 85)
        style = Paint.Style.STROKE
    }
    private val cardRect = RectF()
    private val rect = RectF()
    private val path = Path()

    init {
        val density = resources.displayMetrics.density
        minimumHeight = (44 * density).toInt()
        minimumWidth = (120 * density).toInt()
        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemedView(this)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val density = resources.displayMetrics.density
        val defaultW = (340 * density).toInt()
        val w = resolveSize(defaultW, widthMeasureSpec)
        val hMode = MeasureSpec.getMode(heightMeasureSpec)
        val desiredH = if (vbWidth > 0f) {
            ((w * (vbHeight / vbWidth)).toInt()).coerceAtLeast((40 * density).toInt())
        } else {
            (120 * density).toInt()
        }
        val h = if (hMode == MeasureSpec.EXACTLY) MeasureSpec.getSize(heightMeasureSpec)
        else resolveSize(desiredH, heightMeasureSpec)
        setMeasuredDimension(w, h)
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int, action: String = "") {
        subBag.clear()
        bindCount = 0
        actionSpec = action

        if (!spec.startsWith("draw:")) {
            ops = IntArray(0)
            invalidate()
            return
        }
        val body = spec.substring(5)
        val p1 = body.indexOf('|')
        val vbStr = if (p1 > 0) body.substring(0, p1) else "1000x400"
        val rest = if (p1 >= 0) body.substring(p1 + 1) else ""
        val xIdx = vbStr.indexOf('x')
        if (xIdx > 0) {
            vbWidth = vbStr.substring(0, xIdx).toFloatOrNull()?.coerceAtLeast(1f) ?: 1000f
            vbHeight = vbStr.substring(xIdx + 1).toFloatOrNull()?.coerceAtLeast(1f) ?: 400f
        }
        val p2 = rest.indexOf('|')
        val opsRaw = if (p2 >= 0) rest.substring(0, p2) else rest
        val strsRaw = if (p2 >= 0) rest.substring(p2 + 1) else ""
        ops = PanelSpecParser.parseIntList(opsRaw)
        strTable = PanelSpecParser.parseStringTable(strsRaw)

        scanBindings(rxReg, rxSlot)
        if (actionSpec.startsWith("calc:") || actionSpec.startsWith("bus:")) {
            isClickable = true
            setOnClickListener {
                if (actionSpec.startsWith("calc:")) TitanLogicVM.executeCalc(actionSpec)
                else if (rxReg > 0) TitanBus.tx(rxReg, rxSlot, 1)
            }
        }
        invalidate()
    }

    private fun scanBindings(defaultReg: Int, defaultSlot: Int) {
        var i = 0
        val n = ops.size
        while (i < n) {
            when (ops[i++]) {
                DRAW_COLOR -> i += 1
                DRAW_STROKE -> i += 2
                DRAW_LINE -> i += 4
                DRAW_RECT -> i += 5
                DRAW_CIRCLE -> i += 3
                DRAW_ARC -> i += 7
                DRAW_PATH_BEGIN -> {}
                DRAW_PATH_PT -> i += 3
                DRAW_PATH_END -> i += 1
                DRAW_TEXT -> i += 5
                DRAW_BIND_REG -> {
                    if (i + 6 < n && bindCount < 16) {
                        val r = ops[i]
                        val s = ops[i + 1]
                        val idx = bindCount++
                        bindRegs[idx] = r
                        bindSlots[idx] = s
                        bindValues[idx] = TitanBus.getLastInt(r, s, 0)
                        subBag.track(TitanBus.rxSticky(r, s) { v ->
                            bindValues[idx] = v
                            postInvalidateOnAnimation()
                        })
                        subBag.track(TitanBus.rxStringSticky(r, s) { str ->
                            val num = str.trim().substringBefore(' ').toFloatOrNull()
                            if (num != null) {
                                bindValues[idx] = kotlin.math.round(num).toInt()
                                postInvalidateOnAnimation()
                            }
                        })
                    }
                    i += 7
                }
                else -> break
            }
        }
        if (defaultReg > 0) {
            subBag.track(TitanBus.rxSticky(defaultReg, defaultSlot) {
                postInvalidateOnAnimation()
            })
        }
    }

    private fun findBindValue(r: Int, s: Int): Int {
        for (idx in 0 until bindCount) {
            if (bindRegs[idx] == r && bindSlots[idx] == s) return bindValues[idx]
        }
        return TitanBus.getLastInt(r, s, 0)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val density = resources.displayMetrics.density
        cardBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        cardBorderPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        if (background == null) {
            val inset = 0.75f * density
            val corner = 12f * density
            cardRect.set(inset, inset, width - inset, height - inset)
            canvas.drawRoundRect(cardRect, corner, corner, cardBgPaint)
            cardBorderPaint.strokeWidth = 1f * density
            canvas.drawRoundRect(cardRect, corner, corner, cardBorderPaint)
        }
        if (ops.isEmpty()) return

        val pad = 6f * density
        val availW = (width - pad * 2f).coerceAtLeast(1f)
        val availH = (height - pad * 2f).coerceAtLeast(1f)
        val sx = availW / vbWidth
        val sy = availH / vbHeight
        val scaleUni = kotlin.math.min(sx, sy)
        val offX = pad + (availW - vbWidth * scaleUni) * 0.5f
        val offY = pad + (availH - vbHeight * scaleUni) * 0.5f

        var hasBind = false
        var bindField = 0
        var bindMapped = 0f

        var pc = 0
        val n = ops.size
        while (pc < n) {
            when (ops[pc++]) {
                DRAW_COLOR -> if (pc < n) {
                    val col = ops[pc++]
                    paint.color = col
                    textPaint.color = col
                }
                DRAW_STROKE -> if (pc + 1 < n) {
                    val w10 = ops[pc++]
                    val st = ops[pc++]
                    paint.strokeWidth = (w10 / 10f) * scaleUni
                    paint.style = when (st) {
                        0 -> Paint.Style.FILL
                        2 -> Paint.Style.FILL_AND_STROKE
                        else -> Paint.Style.STROKE
                    }
                }
                DRAW_BIND_REG -> if (pc + 6 < n) {
                    val r = ops[pc++]
                    val s = ops[pc++]
                    bindField = ops[pc++]
                    val inMin = ops[pc++]
                    val inMax = ops[pc++]
                    val outMin = ops[pc++]
                    val outMax = ops[pc++]
                    val raw = findBindValue(r, s)
                    val clamped = raw.coerceIn(kotlin.math.min(inMin, inMax), kotlin.math.max(inMin, inMax))
                    val den = (inMax - inMin)
                    bindMapped = if (den == 0) outMin.toFloat() else outMin + (clamped - inMin).toFloat() * (outMax - outMin) / den.toFloat()
                    hasBind = true
                }
                DRAW_LINE -> if (pc + 3 < n) {
                    val x1 = ops[pc++] * scaleUni + offX
                    val y1 = ops[pc++] * scaleUni + offY
                    var x2 = ops[pc++] * scaleUni + offX
                    var y2 = ops[pc++] * scaleUni + offY
                    if (hasBind) {
                        if (bindField == 2) x2 = bindMapped * scaleUni + offX
                        else if (bindField == 3) y2 = bindMapped * scaleUni + offY
                        hasBind = false
                    }
                    canvas.drawLine(x1, y1, x2, y2, paint)
                }
                DRAW_RECT -> if (pc + 4 < n) {
                    val l = ops[pc++] * scaleUni + offX
                    val t = ops[pc++] * scaleUni + offY
                    val r = ops[pc++] * scaleUni + offX
                    val b = ops[pc++] * scaleUni + offY
                    val rx = ops[pc++] * scaleUni
                    rect.set(l, t, r, b)
                    canvas.drawRoundRect(rect, rx, rx, paint)
                    hasBind = false
                }
                DRAW_CIRCLE -> if (pc + 2 < n) {
                    var cx = ops[pc++] * scaleUni + offX
                    var cy = ops[pc++] * scaleUni + offY
                    var rad = ops[pc++] * scaleUni
                    if (hasBind) {
                        when (bindField) {
                            2 -> cx = bindMapped * scaleUni + offX
                            3 -> cy = bindMapped * scaleUni + offY
                            5 -> rad = kotlin.math.max(1f, bindMapped * scaleUni)
                        }
                        hasBind = false
                    }
                    canvas.drawCircle(cx, cy, rad, paint)
                }
                DRAW_ARC -> if (pc + 6 < n) {
                    val l = ops[pc++] * scaleUni + offX
                    val t = ops[pc++] * scaleUni + offY
                    val r = ops[pc++] * scaleUni + offX
                    val b = ops[pc++] * scaleUni + offY
                    val startDeg = ops[pc++].toFloat()
                    var sweepDeg = ops[pc++].toFloat()
                    val useCenter = ops[pc++] != 0
                    if (hasBind && bindField == 1) {
                        sweepDeg = bindMapped
                        hasBind = false
                    }
                    rect.set(l, t, r, b)
                    canvas.drawArc(rect, startDeg, sweepDeg, useCenter, paint)
                }
                DRAW_PATH_BEGIN -> path.reset()
                DRAW_PATH_PT -> if (pc + 2 < n) {
                    val cmd = ops[pc++]
                    val x = ops[pc++] * scaleUni + offX
                    val y = ops[pc++] * scaleUni + offY
                    if (cmd == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
                DRAW_PATH_END -> if (pc < n) {
                    if (ops[pc++] != 0) path.close()
                    canvas.drawPath(path, paint)
                }
                DRAW_TEXT -> if (pc + 4 < n) {
                    val x = ops[pc++] * scaleUni + offX
                    val y = ops[pc++] * scaleUni + offY
                    val sz = ops[pc++] * scaleUni
                    val align = ops[pc++]
                    val sIdx = ops[pc++]
                    textPaint.textSize = kotlin.math.max(8f, sz)
                    textPaint.textAlign = when (align) {
                        1 -> Paint.Align.CENTER
                        2 -> Paint.Align.RIGHT
                        else -> Paint.Align.LEFT
                    }
                    val txt = if (hasBind && bindField == 5) {
                        hasBind = false
                        PanelSpecParser.formatCompact(bindMapped)
                    } else if (sIdx in strTable.indices) {
                        strTable[sIdx]
                    } else ""
                    if (txt.isNotEmpty()) canvas.drawText(txt, x, y, textPaint)
                }
                else -> break
            }
        }
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
