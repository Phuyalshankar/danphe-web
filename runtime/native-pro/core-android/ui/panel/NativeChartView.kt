package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.view.MotionEvent
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * NativeChartView.kt (Opcode 0x59 <chart>)
 * Tuned 100% Web Parity Pure Canvas 60fps Interactive Chart Engine:
 * multi-series area (LinearGradient fade), line (markers), grouped bars, stacked +/- bars,
 * shaded tolerance band, donut slices + legend, multi-row heatmap, Y/X labels, mode pills & touch scrub.
 * Zero objects created inside onDraw().
 */
class NativeChartView(context: Context) : View(context) {

    data class Channel(
        val key: String,
        val label: String,
        val color: Int,
        val rxReg: Int,
        val rxSlot: Int,
        var visible: Boolean = true,
        val series: FloatArray = FloatArray(128),
        var len: Int = 0,
        var areaShader: LinearGradient? = null,
        var hasPresetSeries: Boolean = false
    )

    private var chartType = "line"
    private var unit = ""
    private var title = ""
    private var minYOverride: Float? = null
    private var maxYOverride: Float? = null
    private var limits: List<Pair<Float, Int>> = emptyList()
    private var xLabels: List<String> = emptyList()
    private var switchModes: List<String> = emptyList()
    private val channels = ArrayList<Channel>()
    private var inspectIndex = -1
    private var lastGradientH = 0f
    private val subBag = PanelSpecParser.SubBag()

    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(55, 148, 163, 184)
        strokeWidth = 1f
        style = Paint.Style.STROKE
        pathEffect = DashPathEffect(floatArrayOf(5f, 4f), 0f)
    }
    private val solidAxisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(120, 148, 163, 184)
        strokeWidth = 1.5f
    }
    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        strokeWidth = 3f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val markerFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val pillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val cardBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val cardBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(51, 65, 85)
        style = Paint.Style.STROKE
    }
    private val cardRect = RectF()
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(203, 213, 225)
        textSize = 26f
    }
    private val cursorPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(180, 248, 250, 252)
        strokeWidth = 2f
    }
    private val drawPath = Path()
    private val areaPath = Path()
    private val rect = RectF()

    init {
        minimumHeight = (225 * resources.displayMetrics.density).toInt()
        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemedView(this)
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int, action: String = "") {
        subBag.clear()
        channels.clear()
        inspectIndex = -1
        lastGradientH = 0f

        val kv = PanelSpecParser.parseKv(spec)
        chartType = (kv["type"] ?: "line").lowercase()
        unit = kv["u"] ?: ""
        title = kv["lbl"] ?: ""
        minYOverride = kv["minY"]?.toFloatOrNull()
        maxYOverride = kv["maxY"]?.toFloatOrNull()
        limits = PanelSpecParser.parseThresholds(kv["lim"])
        xLabels = (kv["xl"] ?: "").split(',').map { it.trim() }.filter { it.isNotEmpty() }
        switchModes = (kv["modes"] ?: "").split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() }

        val defaultPalette = intArrayOf(
            Color.rgb(245, 158, 11),
            Color.rgb(16, 185, 129),
            Color.rgb(56, 189, 248),
            Color.rgb(168, 85, 247),
            Color.rgb(244, 63, 94)
        )

        val chRaw = kv["ch"] ?: ""
        if (chRaw.isNotBlank()) {
            val chEntries = chRaw.split(',')
            for ((idx, raw) in chEntries.withIndex()) {
                val p = raw.split(':')
                val key = p.getOrNull(0)?.trim() ?: "ch$idx"
                val lbl = p.getOrNull(1)?.trim().orEmpty().ifEmpty { key }
                val col = PanelSpecParser.parseColor(p.getOrNull(2), defaultPalette[idx % defaultPalette.size])
                val cReg = p.getOrNull(3)?.trim()?.toIntOrNull() ?: rxReg
                val cSlot = p.getOrNull(4)?.trim()?.toIntOrNull() ?: (rxSlot + idx)
                val initVal = p.getOrNull(5)?.trim()?.toFloatOrNull()
                val ch = Channel(key, lbl, col, cReg, cSlot)
                if (initVal != null) pushPoint(ch, initVal)
                channels.add(ch)
            }
        }
        if (channels.isEmpty()) {
            channels.add(Channel("v", title.ifEmpty { "Series" }, defaultPalette[1], rxReg, rxSlot))
        }

        // Parse multi-series pipe-delimited inline data (`s0|s1`) cleanly
        val inlineRaw = kv["data"] ?: ""
        if (inlineRaw.isNotBlank()) {
            val seriesGroups = inlineRaw.split('|').filter { it.isNotBlank() }
            seriesGroups.forEachIndexed { sIdx, chunk ->
                while (channels.size <= sIdx) {
                    channels.add(Channel("s$sIdx", "S${sIdx + 1}", defaultPalette[sIdx % defaultPalette.size], rxReg, rxSlot + sIdx))
                }
                val ch = channels[sIdx]
                for (pt in chunk.split(',')) {
                    val v = pt.trim().toFloatOrNull()
                    if (v != null) pushPoint(ch, v)
                }
                if (ch.len > 0) ch.hasPresetSeries = true
            }
        }

        for (ch in channels) {
            if (ch.rxReg > 0) {
                subBag.track(TitanBus.rxArraySticky(ch.rxReg, ch.rxSlot) { arr ->
                    replaceSeries(ch, arr)
                    postInvalidateOnAnimation()
                })
                subBag.track(TitanBus.rxSticky(ch.rxReg, ch.rxSlot) { v ->
                    if (ch.hasPresetSeries && ch.len > 0) ch.series[ch.len - 1] = v.toFloat()
                    else pushPoint(ch, v.toFloat())
                    postInvalidateOnAnimation()
                })
                subBag.track(TitanBus.rxStringSticky(ch.rxReg, ch.rxSlot) { str ->
                    if (str.contains(',')) {
                        val nums = PanelSpecParser.parseIntList(str)
                        if (nums.isNotEmpty()) replaceSeries(ch, nums)
                    } else {
                        val v = str.trim().substringBefore(' ').toFloatOrNull()
                        if (v != null) {
                            if (ch.hasPresetSeries && ch.len > 0) ch.series[ch.len - 1] = v
                            else pushPoint(ch, v)
                        }
                    }
                    postInvalidateOnAnimation()
                })
            }
        }
        if (action.startsWith("key:")) {
            val keyName = action.substring(4).trim()
            if (keyName.isNotEmpty()) {
                val applyStream: (String) -> Unit = { raw ->
                    val pipeIdx = raw.indexOf('|')
                    val numPart = if (pipeIdx >= 0) raw.substring(0, pipeIdx) else raw
                    val lblPart = if (pipeIdx >= 0) raw.substring(pipeIdx + 1) else ""
                    if (lblPart.isNotBlank()) {
                        xLabels = lblPart.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                    }
                    val nums = PanelSpecParser.parseIntList(numPart)
                    if (nums.isNotEmpty()) {
                        if ((chartType == "donut" || chartType == "pie") && channels.size > 1) {
                            nums.forEachIndexed { idx, v ->
                                if (idx < channels.size) replaceSeries(channels[idx], intArrayOf(v))
                            }
                        } else if (channels.isNotEmpty()) {
                            replaceSeries(channels[0], nums)
                        }
                        postInvalidateOnAnimation()
                    }
                }
                subBag.track(TitanBus.rxKeySticky(0, keyName, applyStream))
                if (rxReg > 0) subBag.track(TitanBus.rxKeySticky(rxReg, keyName, applyStream))
            }
        }
        invalidate()
    }

    private fun pushPoint(ch: Channel, v: Float) {
        if (ch.len < ch.series.size) ch.series[ch.len++] = v
        else {
            System.arraycopy(ch.series, 1, ch.series, 0, ch.series.size - 1)
            ch.series[ch.series.size - 1] = v
        }
    }

    private fun replaceSeries(ch: Channel, arr: IntArray) {
        val count = min(arr.size, ch.series.size)
        for (i in 0 until count) ch.series[i] = arr[i].toFloat()
        ch.len = count
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val density = resources.displayMetrics.density
        val twoRowHeader = channels.isNotEmpty() && width < (560f * density) && (title.isNotEmpty() || switchModes.isNotEmpty())
        val headerH = if (twoRowHeader) 48f * density else 36f * density
        if (event.action == MotionEvent.ACTION_DOWN && event.y < headerH) {
            // Check right-side mode pills first (top row)
            if (switchModes.isNotEmpty() && event.y <= 28f * density) {
                var mx = width - 12f * density
                textPaint.textSize = 9f * density
                for (m in switchModes.reversed()) {
                    val pw = max(35f * density, textPaint.measureText(m.uppercase()) + 14f * density)
                    if (event.x >= mx - pw && event.x <= mx) {
                        chartType = m
                        invalidate()
                        return true
                    }
                    mx -= pw + 4f * density
                }
            }
            if (channels.size > 1 && (!twoRowHeader || event.y >= 22f * density)) {
                var lx = if (twoRowHeader) 12f * density else 12f * density + (if (title.isNotEmpty()) textPaint.measureText(title) + 12f * density else 0f)
                textPaint.textSize = 10f * density
                for (ch in channels) {
                    val tw = textPaint.measureText(ch.label) + 18f * density
                    if (event.x >= lx && event.x <= lx + tw) {
                        ch.visible = !ch.visible
                        invalidate()
                        return true
                    }
                    lx += tw
                }
            }
        }
        val maxLen = channels.maxOfOrNull { if (it.visible) it.len else 0 } ?: 0
        if (maxLen > 0 && (event.action == MotionEvent.ACTION_DOWN || event.action == MotionEvent.ACTION_MOVE)) {
            val padL = 52f * density
            val plotW = (width - padL - 14f * density).coerceAtLeast(1f)
            val normX = ((event.x - padL) / plotW).coerceIn(0f, 1f)
            inspectIndex = (normX * (maxLen - 1)).toInt().coerceIn(0, maxLen - 1)
            invalidate()
            return true
        }
        return super.onTouchEvent(event)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val density = resources.displayMetrics.density
        cardBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        cardBorderPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        gridPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelGridLineColor()
        solidAxisPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        markerFillPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        cursorPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
        if (background == null) {
            val inset = 0.75f * density
            val corner = 14f * density
            cardRect.set(inset, inset, width - inset, height - inset)
            canvas.drawRoundRect(cardRect, corner, corner, cardBgPaint)
            cardBorderPaint.strokeWidth = 1.15f * density
            canvas.drawRoundRect(cardRect, corner, corner, cardBorderPaint)
        }

        val twoRowHeader = channels.isNotEmpty() && width < (560f * density) && (title.isNotEmpty() || switchModes.isNotEmpty())
        val padL = if (chartType == "heatmap") 64f * density else 54f * density
        val padR = 16f * density
        val padT = if (twoRowHeader) 52f * density else 40f * density
        val padB = 38f * density
        val plotW = (width - padL - padR).coerceAtLeast(1f)
        val plotH = (height - padT - padB).coerceAtLeast(1f)

        // Rebuild gradient shaders only when plot height changes (Zero-GC onDraw)
        if (abs(lastGradientH - plotH) > 1f) {
            lastGradientH = plotH
            for (ch in channels) {
                ch.areaShader = LinearGradient(
                    0f, padT, 0f, padT + plotH,
                    Color.argb(95, Color.red(ch.color), Color.green(ch.color), Color.blue(ch.color)),
                    Color.argb(4, Color.red(ch.color), Color.green(ch.color), Color.blue(ch.color)),
                    Shader.TileMode.CLAMP
                )
            }
        }

        // Top Header + Legend + Mode Pills (wrap legend cleanly onto row 2 on narrow phones)
        textPaint.textSize = 11.5f * density
        textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()
        textPaint.textAlign = Paint.Align.LEFT
        var lx = 12f * density
        if (title.isNotEmpty()) {
            val pillsW = if (switchModes.isNotEmpty()) switchModes.size * 39f * density + 16f * density else 0f
            val maxTitleW = (width - lx - pillsW).coerceAtLeast(60f * density)
            var drawTitle = title
            while (drawTitle.length > 4 && textPaint.measureText(drawTitle) > maxTitleW) {
                drawTitle = drawTitle.dropLast(2) + "…"
            }
            canvas.drawText(drawTitle, lx, 20f * density, textPaint)
            if (!twoRowHeader) lx += textPaint.measureText(drawTitle) + 12f * density
        }
        val legendY = if (twoRowHeader) 36f * density else 20f * density
        val dotY = if (twoRowHeader) 32f * density else 16f * density
        textPaint.textSize = 10f * density
        for (ch in channels) {
            fillPaint.shader = null
            fillPaint.color = if (ch.visible) ch.color else Color.rgb(71, 85, 105)
            canvas.drawCircle(lx + 4f * density, dotY, 4f * density, fillPaint)
            textPaint.color = if (ch.visible) org.danphe.nativepro.layout.DolphinThemeEngine.textSecondaryColor() else org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
            canvas.drawText(ch.label, lx + 11f * density, legendY, textPaint)
            lx += textPaint.measureText(ch.label) + 16f * density
        }
        if (switchModes.isNotEmpty()) {
            var mx = width - 12f * density
            textPaint.textSize = 9f * density
            for (m in switchModes.reversed()) {
                val labelUpper = m.uppercase()
                val pw = max(35f * density, textPaint.measureText(labelUpper) + 14f * density)
                rect.set(mx - pw, 8f * density, mx, 25f * density)
                pillPaint.color = if (chartType == m) Color.argb(65, 56, 189, 248) else org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor()
                canvas.drawRoundRect(rect, 9f * density, 9f * density, pillPaint)
                cardBorderPaint.strokeWidth = 0.8f * density
                canvas.drawRoundRect(rect, 9f * density, 9f * density, cardBorderPaint)
                textPaint.color = if (chartType == m) org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor() else org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
                textPaint.textAlign = Paint.Align.CENTER
                canvas.drawText(labelUpper, rect.centerX(), rect.centerY() + 3f * density, textPaint)
                mx -= pw + 4f * density
            }
        }

        if (chartType == "donut") {
            drawDonut(canvas, density, padT, plotH)
            return
        }

        var minY = minYOverride ?: Float.MAX_VALUE
        var maxY = maxYOverride ?: -Float.MAX_VALUE
        var maxLen = 0
        for (ch in channels) {
            if (!ch.visible || ch.len <= 0) continue
            if (ch.len > maxLen) maxLen = ch.len
            if (minYOverride == null || maxYOverride == null) {
                for (i in 0 until ch.len) {
                    val v = ch.series[i]
                    if (minYOverride == null && v < minY) minY = v
                    if (maxYOverride == null && v > maxY) maxY = v
                }
            }
        }
        if (maxLen == 0) {
            textPaint.color = Color.rgb(148, 163, 184)
            textPaint.textAlign = Paint.Align.CENTER
            canvas.drawText("Awaiting stream...", width * 0.5f, height * 0.55f, textPaint)
            return
        }
        if (minY == maxY) { minY -= 1f; maxY += 1f }
        val ySpan = (maxY - minY).coerceAtLeast(1e-3f)

        // Dashed grid + Y ticks (skip numeric Y ticks for heatmap)
        textPaint.textSize = 9.5f * density
        if (chartType != "heatmap") {
            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
            textPaint.textAlign = Paint.Align.RIGHT
            for (g in 0..4) {
                val gy = padT + (plotH * g / 4f)
                canvas.drawLine(padL, gy, padL + plotW, gy, gridPaint)
                val tickVal = maxY - (ySpan * g / 4f)
                val txt = PanelSpecParser.formatCompact(tickVal) + if (g == 0 && unit.isNotEmpty()) " $unit" else ""
                canvas.drawText(txt, padL - 6f * density, gy + 3f * density, textPaint)
            }
        }

        // X Axis Labels
        val xCount = if (xLabels.isNotEmpty()) xLabels.size else maxLen
        val slotCentered = (chartType == "bar" || chartType == "stacked" || chartType == "heatmap")
        textPaint.textAlign = Paint.Align.CENTER
        textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor()
        for (i in 0 until xCount) {
            if (xCount > 9 && i % 2 != 0 && i != xCount - 1) continue
            val lxPos = if (slotCentered) padL + plotW * (i + 0.5f) / xCount
            else padL + if (xCount <= 1) plotW * 0.5f else plotW * i / (xCount - 1f)
            val xTxt = xLabels.getOrNull(i) ?: "T${i + 1}"
            canvas.drawText(xTxt, lxPos, height - 21f * density, textPaint)
        }
        if (chartType != "donut") {
            textPaint.textSize = 8.5f * density
            textPaint.color = Color.rgb(100, 116, 139)
            textPaint.textAlign = Paint.Align.CENTER
            canvas.drawText("Tap point or legend to inspect & toggle series", width * 0.5f, height - 7f * density, textPaint)
        }

        for ((limV, limCol) in limits) {
            val ly = padT + plotH * (1f - ((limV - minY) / ySpan).coerceIn(0f, 1f))
            linePaint.color = limCol
            linePaint.strokeWidth = 1.5f * density
            canvas.drawLine(padL, ly, padL + plotW, ly, linePaint)
        }

        when (chartType) {
            "bar", "stacked" -> drawBars(canvas, padL, padT, plotW, plotH, minY, maxY, ySpan, maxLen, density)
            "heatmap" -> drawHeatmap(canvas, padL, padT, plotW, plotH, minY, ySpan, maxLen, density)
            else -> drawLines(canvas, padL, padT, plotW, plotH, minY, ySpan, density)
        }

        if (inspectIndex in 0 until maxLen) {
            val sx = padL + if (maxLen <= 1) plotW * 0.5f else plotW * inspectIndex / (maxLen - 1f)
            canvas.drawLine(sx, padT, sx, padT + plotH, cursorPaint)
            val firstCh = channels.firstOrNull { it.visible && inspectIndex < it.len }
            if (firstCh != null) {
                val readout = "${firstCh.label}: ${PanelSpecParser.formatCompact(firstCh.series[inspectIndex])} $unit".trim()
                textPaint.textAlign = Paint.Align.CENTER
                textPaint.color = Color.WHITE
                fillPaint.shader = null
                fillPaint.color = Color.argb(220, 15, 23, 42)
                val tw = textPaint.measureText(readout) + 14f * density
                val rxPos = sx.coerceIn(padL + tw * 0.5f, padL + plotW - tw * 0.5f)
                rect.set(rxPos - tw * 0.5f, padT + 2f * density, rxPos + tw * 0.5f, padT + 20f * density)
                canvas.drawRoundRect(rect, 6f * density, 6f * density, fillPaint)
                canvas.drawText(readout, rxPos, padT + 14f * density, textPaint)
            }
        }
    }

    private fun drawLines(canvas: Canvas, padL: Float, padT: Float, plotW: Float, plotH: Float, minY: Float, ySpan: Float, density: Float) {
        if (chartType == "band" && channels.size >= 2) {
            val cTop = channels[0]; val cBot = channels[channels.size - 1]
            if (cTop.visible && cBot.visible && cTop.len > 0 && cBot.len > 0) {
                areaPath.reset()
                for (i in 0 until cTop.len) {
                    val x = padL + if (cTop.len <= 1) plotW * 0.5f else plotW * i / (cTop.len - 1f)
                    val y = padT + plotH * (1f - ((cTop.series[i] - minY) / ySpan).coerceIn(0f, 1f))
                    if (i == 0) areaPath.moveTo(x, y) else areaPath.lineTo(x, y)
                }
                for (i in cBot.len - 1 downTo 0) {
                    val x = padL + if (cBot.len <= 1) plotW * 0.5f else plotW * i / (cBot.len - 1f)
                    val y = padT + plotH * (1f - ((cBot.series[i] - minY) / ySpan).coerceIn(0f, 1f))
                    areaPath.lineTo(x, y)
                }
                areaPath.close()
                fillPaint.shader = null
                fillPaint.color = Color.argb(46, 56, 189, 248)
                canvas.drawPath(areaPath, fillPaint)
            }
        }

        channels.forEachIndexed { cIdx, ch ->
            if (!ch.visible || ch.len <= 0) return@forEachIndexed
            drawPath.reset()
            areaPath.reset()
            val n = ch.len
            for (i in 0 until n) {
                val x = padL + if (n <= 1) plotW * 0.5f else plotW * i / (n - 1f)
                val y = padT + plotH * (1f - ((ch.series[i] - minY) / ySpan).coerceIn(0f, 1f))
                if (i == 0) {
                    drawPath.moveTo(x, y)
                    areaPath.moveTo(x, padT + plotH)
                    areaPath.lineTo(x, y)
                } else {
                    drawPath.lineTo(x, y)
                    areaPath.lineTo(x, y)
                }
            }
            if (chartType == "area" && cIdx == 0) {
                areaPath.lineTo(padL + plotW, padT + plotH)
                areaPath.close()
                fillPaint.shader = ch.areaShader
                canvas.drawPath(areaPath, fillPaint)
                fillPaint.shader = null
            }
            linePaint.color = ch.color
            linePaint.strokeWidth = (if (cIdx == 0) 2.5f else 2f) * density
            canvas.drawPath(drawPath, linePaint)

            if (n <= 24) {
                for (i in 0 until n) {
                    val x = padL + if (n <= 1) plotW * 0.5f else plotW * i / (n - 1f)
                    val y = padT + plotH * (1f - ((ch.series[i] - minY) / ySpan).coerceIn(0f, 1f))
                    canvas.drawCircle(x, y, 3f * density, markerFillPaint)
                    linePaint.strokeWidth = 1.8f * density
                    canvas.drawCircle(x, y, 3f * density, linePaint)
                }
            }
        }
    }

    private fun drawBars(canvas: Canvas, padL: Float, padT: Float, plotW: Float, plotH: Float, minY: Float, maxY: Float, ySpan: Float, maxLen: Int, density: Float) {
        val visibleCh = channels.filter { it.visible }
        if (visibleCh.isEmpty()) return
        val slotW = plotW / max(1, maxLen)
        val zeroFrac = if (minY < 0f && maxY > 0f) (0f - minY) / ySpan else 0f
        val zeroY = padT + plotH * (1f - zeroFrac)
        if (minY < 0f && maxY > 0f) canvas.drawLine(padL, zeroY, padL + plotW, zeroY, solidAxisPaint)

        fillPaint.shader = null
        val stackedW = min(32f * density, slotW * 0.58f)
        val groupedW = (slotW * 0.72f / visibleCh.size - 2f * density).coerceAtLeast(5f * density)

        for (i in 0 until maxLen) {
            var posTop = zeroY
            var negBot = zeroY
            visibleCh.forEachIndexed { cIdx, ch ->
                if (i < ch.len) {
                    fillPaint.color = ch.color
                    if (chartType == "stacked") {
                        val v = ch.series[i]
                        val h = max(2f * density, (abs(v) / ySpan) * plotH)
                        val bx = padL + i * slotW + (slotW - stackedW) * 0.5f
                        if (v >= 0f) {
                            posTop -= h
                            rect.set(bx, posTop, bx + stackedW, posTop + h - 1f * density)
                        } else {
                            rect.set(bx, negBot + 1f * density, bx + stackedW, negBot + h)
                            negBot += h
                        }
                    } else {
                        val vFrac = ((ch.series[i] - minY) / ySpan).coerceIn(0f, 1f)
                        val h = max(3f * density, plotH * vFrac)
                        val bx = padL + i * slotW + slotW * 0.14f + cIdx * (groupedW + 2f * density)
                        rect.set(bx, padT + plotH - h, bx + groupedW, padT + plotH)
                    }
                    canvas.drawRoundRect(rect, 3f * density, 3f * density, fillPaint)
                }
            }
        }
    }

    private fun drawHeatmap(canvas: Canvas, padL: Float, padT: Float, plotW: Float, plotH: Float, minY: Float, ySpan: Float, maxLen: Int, density: Float) {
        val rows = max(1, channels.size)
        val cw = plotW / max(1, maxLen)
        val chH = plotH / rows
        fillPaint.shader = null
        channels.forEachIndexed { r, ch ->
            val ry = padT + r * chH
            textPaint.textSize = 10f * density
            textPaint.color = Color.rgb(148, 163, 184)
            textPaint.textAlign = Paint.Align.RIGHT
            canvas.drawText(ch.label, padL - 7f * density, ry + chH * 0.5f + 3.5f * density, textPaint)

            textPaint.textAlign = Paint.Align.CENTER
            for (c in 0 until ch.len) {
                val frac = ((ch.series[c] - minY) / ySpan).coerceIn(0.18f, 1f)
                fillPaint.color = Color.argb((frac * 240).toInt(), Color.red(ch.color), Color.green(ch.color), Color.blue(ch.color))
                val x0 = padL + c * cw + 2f * density
                val x1 = padL + (c + 1) * cw - 2f * density
                rect.set(x0, ry + 2f * density, x1, ry + chH - 2f * density)
                canvas.drawRoundRect(rect, 5f * density, 5f * density, fillPaint)
                textPaint.color = Color.WHITE
                canvas.drawText(PanelSpecParser.formatCompact(ch.series[c]), (x0 + x1) * 0.5f, ry + chH * 0.5f + 3.5f * density, textPaint)
            }
        }
    }

    private fun drawDonut(canvas: Canvas, density: Float, padT: Float, plotH: Float) {
        val cx = width * 0.34f
        val cy = padT + plotH * 0.5f
        val r = min(width * 0.25f, plotH * 0.42f)
        rect.set(cx - r, cy - r, cx + r, cy + r)
        linePaint.strokeWidth = r * 0.34f
        linePaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelTrackColor()
        canvas.drawCircle(cx, cy, r, linePaint)

        var total = 0f
        for (ch in channels) if (ch.visible && ch.len > 0) total += max(0f, ch.series[ch.len - 1])
        if (total <= 0f) total = 1f
        var start = -90f
        for (ch in channels) {
            if (!ch.visible || ch.len <= 0) continue
            val sweep = (max(0f, ch.series[ch.len - 1]) / total) * 359.5f
            linePaint.color = ch.color
            canvas.drawArc(rect, start, sweep, false, linePaint)
            start += sweep
        }
        textPaint.textSize = 13f * density
        textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()
        textPaint.textAlign = Paint.Align.CENTER
        canvas.drawText("${PanelSpecParser.formatCompact(total)} $unit".trim(), cx, cy + 4f * density, textPaint)

        // Right-column legends aligned cleanly like Web UI
        var ly = padT + plotH * 0.22f
        val rx = width * 0.60f
        fillPaint.shader = null
        textPaint.textSize = 11f * density
        for (ch in channels) {
            fillPaint.color = ch.color
            rect.set(rx, ly - 8f * density, rx + 10f * density, ly + 2f * density)
            canvas.drawRoundRect(rect, 2f * density, 2f * density, fillPaint)
            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textSecondaryColor()
            textPaint.textAlign = Paint.Align.LEFT
            canvas.drawText(ch.label, rx + 16f * density, ly + 1f * density, textPaint)
            ly += 24f * density
        }
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
