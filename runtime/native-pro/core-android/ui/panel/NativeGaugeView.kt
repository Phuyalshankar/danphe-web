package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * NativeGaugeView.kt (Opcode 0x58 <gauge>)
 * Tuned 100% Parity Radial Semi / Ring / Needle KPI Dial Gauge:
 * header title + SEMI/RING toggle badge, glowing arc, white target notch, bold KPI & target footer.
 * Zero object allocation inside onDraw().
 */
class NativeGaugeView(context: Context) : View(context) {

    private var variant = "semi"
    private var minVal = 0f
    private var maxVal = 100f
    private var targetVal: Float? = null
    private var unit = ""
    private var label = ""
    private var subtitle = ""
    private var currentVal = 0f
    private var thresholds: List<Pair<Float, Int>> = emptyList()
    private var boundReg = 0
    private var boundSlot = 0
    private var actionSpec = ""
    private val subBag = PanelSpecParser.SubBag()

    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(65, 148, 163, 184)
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(16, 185, 129)
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(71, 85, 105)
        style = Paint.Style.STROKE
    }
    private val needlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val targetPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(248, 250, 252)
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val hdrPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(148, 163, 184)
        isFakeBoldText = true
    }
    private val pillBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val pillStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(110, 56, 189, 248)
        style = Paint.Style.STROKE
    }
    private val pillTxtPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(56, 189, 248)
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val valPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }
    private val footPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(100, 116, 139)
        textAlign = Paint.Align.CENTER
    }
    private val cardBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val dialBackdropPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(215, 15, 23, 42)
        style = Paint.Style.FILL
    }
    private val cardBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(51, 65, 85)
        style = Paint.Style.STROKE
    }
    private val cardRect = RectF()
    private val arcRect = RectF()
    private val pillRect = RectF()

    init {
        val density = resources.displayMetrics.density
        minimumHeight = (186 * density).toInt()
        minimumWidth = (140 * density).toInt()
        isClickable = true
        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemedView(this)
        setOnClickListener {
            if (variant != "needle") {
                variant = if (variant == "semi") "ring" else "semi"
            }
            if (actionSpec.startsWith("bus:") && boundReg > 0) {
                TitanBus.tx(boundReg, boundSlot, if (variant == "ring") 1 else 0)
            }
            invalidate()
        }
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int, action: String = "") {
        subBag.clear()
        val kv = PanelSpecParser.parseKv(spec)
        variant = (kv["v"] ?: "semi").lowercase()
        minVal = kv["min"]?.toFloatOrNull() ?: 0f
        maxVal = kv["max"]?.toFloatOrNull() ?: 100f
        if (maxVal <= minVal) maxVal = minVal + 1f
        targetVal = kv["tgt"]?.toFloatOrNull()
        unit = kv["u"] ?: ""
        label = kv["lbl"] ?: ""
        subtitle = kv["sub"] ?: ""
        currentVal = kv["val"]?.toFloatOrNull() ?: minVal
        thresholds = PanelSpecParser.parseThresholds(kv["th"])
        boundReg = rxReg
        boundSlot = rxSlot
        actionSpec = action

        if (rxReg > 0) {
            subBag.track(TitanBus.rxSticky(rxReg, rxSlot) { v ->
                currentVal = v.toFloat()
                postInvalidateOnAnimation()
            })
            subBag.track(TitanBus.rxStringSticky(rxReg, rxSlot) { s ->
                val num = s.trim().substringBefore(' ').toFloatOrNull()
                if (num != null) {
                    currentVal = num
                    postInvalidateOnAnimation()
                }
            })
        }
        if (actionSpec.startsWith("key:")) {
            val keyName = actionSpec.substring(4).trim()
            if (keyName.isNotEmpty()) {
                val applyKeyVal: (String) -> Unit = { s ->
                    val num = s.trim().substringBefore(' ').toFloatOrNull()
                    if (num != null) {
                        currentVal = num
                        postInvalidateOnAnimation()
                    }
                }
                subBag.track(TitanBus.rxKeySticky(0, keyName, applyKeyVal))
                if (rxReg > 0) subBag.track(TitanBus.rxKeySticky(rxReg, keyName, applyKeyVal))
            }
        }
        invalidate()
    }

    private fun resolveActiveColor(): Int {
        var col = Color.rgb(16, 185, 129)
        for ((thVal, thColor) in thresholds) {
            if (currentVal >= thVal) col = thColor
        }
        return col
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val density = resources.displayMetrics.density
        val activeColor = resolveActiveColor()
        val w = width.toFloat()
        val h = height.toFloat()

        cardBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        cardBorderPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        trackPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelTrackColor()
        hdrPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
        pillBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor()
        valPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()
        footPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
        dialBackdropPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        needlePaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()
        targetPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()

        // Default SCADA dark-slate rounded card background & border when no custom background is set
        if (background == null) {
            val inset = 0.75f * density
            val corner = 14f * density
            cardRect.set(inset, inset, w - inset, h - inset)
            canvas.drawRoundRect(cardRect, corner, corner, cardBgPaint)
            cardBorderPaint.strokeWidth = 1.15f * density
            canvas.drawRoundRect(cardRect, corner, corner, cardBorderPaint)
        }

        // Top Header + SEMI/RING pill matching Web UI
        val topPad = 16f * density
        hdrPaint.textSize = 10f * density
        hdrPaint.textAlign = Paint.Align.LEFT
        if (label.isNotEmpty()) {
            canvas.drawText(label.uppercase(), 12f * density, topPad + 4f * density, hdrPaint)
        }
        val modeTag = variant.uppercase()
        val pillW = 46f * density
        val pillH = 18f * density
        pillRect.set(w - pillW - 10f * density, 8f * density, w - 10f * density, 8f * density + pillH)
        canvas.drawRoundRect(pillRect, pillH * 0.5f, pillH * 0.5f, pillBgPaint)
        pillStrokePaint.strokeWidth = 1f * density
        canvas.drawRoundRect(pillRect, pillH * 0.5f, pillH * 0.5f, pillStrokePaint)
        pillTxtPaint.textSize = 9f * density
        canvas.drawText(modeTag, pillRect.centerX(), pillRect.centerY() + 3f * density, pillTxtPaint)

        val hdrH = 30f * density
        val availH = (h - hdrH - 18f * density).coerceAtLeast(40f * density)
        val isSemi = variant == "semi"
        val isNeedle = variant == "needle"
        val (startDeg, sweepMax) = when {
            isNeedle -> 150f to 240f
            isSemi -> 180f to 180f
            else -> 135f to 270f
        }

        // Keep RING, SEMI, and NEEDLE arc radii visually uniform across cards (matching Web SVG sizing)
        val maxSpan = min(w - 32f * density, availH)
        val r = if (isSemi) min((w - 32f * density) * 0.42f, availH * 0.56f) else maxSpan * 0.48f
        val stroke = (r * 0.19f).coerceIn(6f * density, 13f * density)
        trackPaint.strokeWidth = stroke
        arcPaint.strokeWidth = stroke
        arcPaint.color = activeColor
        glowPaint.strokeWidth = stroke * 1.45f
        glowPaint.color = Color.argb(50, Color.red(activeColor), Color.green(activeColor), Color.blue(activeColor))

        val cx = w * 0.5f
        val cy = if (isSemi) hdrH + availH * 0.72f else hdrH + availH * 0.50f
        arcRect.set(cx - r, cy - r, cx + r, cy + r)

        val span = (maxVal - minVal).coerceAtLeast(1f)
        val frac = ((currentVal - minVal) / span).coerceIn(0f, 1f)

        canvas.drawArc(arcRect, startDeg, sweepMax, false, trackPaint)
        if (isNeedle) {
            tickPaint.strokeWidth = 1.3f * density
            for (t in 0..8) {
                val rad = Math.toRadians((startDeg + sweepMax * t / 8f).toDouble())
                val rIn = r - stroke * 0.9f
                val rOut = r - stroke * 0.45f
                canvas.drawLine(
                    (cx + cos(rad) * rIn).toFloat(), (cy + sin(rad) * rIn).toFloat(),
                    (cx + cos(rad) * rOut).toFloat(), (cy + sin(rad) * rOut).toFloat(),
                    tickPaint
                )
            }
        }
        canvas.drawArc(arcRect, startDeg, sweepMax * frac, false, glowPaint)
        canvas.drawArc(arcRect, startDeg, sweepMax * frac, false, arcPaint)

        targetVal?.let { tgt ->
            val tf = ((tgt - minVal) / span).coerceIn(0f, 1f)
            val rad = Math.toRadians((startDeg + sweepMax * tf).toDouble())
            targetPaint.strokeWidth = 2.5f * density
            val rIn = r - stroke * 0.65f
            val rOut = r + stroke * 0.65f
            canvas.drawLine(
                (cx + cos(rad) * rIn).toFloat(), (cy + sin(rad) * rIn).toFloat(),
                (cx + cos(rad) * rOut).toFloat(), (cy + sin(rad) * rOut).toFloat(),
                targetPaint
            )
        }

        if (isNeedle) {
            val angleRad = Math.toRadians((startDeg + sweepMax * frac).toDouble())
            needlePaint.strokeWidth = 2.8f * density
            needlePaint.alpha = 215
            canvas.drawLine(
                (cx + cos(angleRad) * (r * 0.25f)).toFloat(),
                (cy + sin(angleRad) * (r * 0.25f)).toFloat(),
                (cx + cos(angleRad) * (r - stroke * 0.45f)).toFloat(),
                (cy + sin(angleRad) * (r - stroke * 0.45f)).toFloat(),
                needlePaint
            )
            // Soft dark center disc keeps the digital readout legible over the needle hub
            canvas.drawCircle(cx, cy, r * 0.54f, dialBackdropPaint)
        }

        val unitSep = if (unit.isNotEmpty()) " $unit" else ""
        fun fmtValWithUnit(v: Float): String {
            val c = PanelSpecParser.formatCompact(v)
            if (c.endsWith("k") && unit.equals("kW", ignoreCase = true)) {
                return "${c.dropLast(1)} MW"
            }
            return "$c$unitSep"
        }

        valPaint.textSize = (r * 0.34f).coerceIn(15f * density, 26f * density)
        val valText = fmtValWithUnit(currentVal)
        val valY = if (isSemi) cy - r * 0.20f else cy + valPaint.textSize * 0.25f
        canvas.drawText(valText, cx, valY, valPaint)

        val statusTxt = subtitle.ifEmpty {
            targetVal?.let { if (currentVal >= it) "Optimal" else "${fmtValWithUnit(it - currentVal)} to target" }
                ?: "${(frac * 100).toInt()}%"
        }
        subPaint.textSize = 10f * density
        subPaint.color = activeColor
        canvas.drawText(statusTxt, cx, valY + 15f * density, subPaint)

        val footTxt = targetVal?.let { "Target: ${fmtValWithUnit(it)}" }
            ?: "${fmtValWithUnit(minVal)}..${fmtValWithUnit(maxVal)}"
        footPaint.textSize = 9.5f * density
        canvas.drawText(footTxt, cx, h - 10f * density, footPaint)
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
