package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import kotlin.math.ceil

/**
 * NativeMetricMatrixView.kt (Opcode 0x5C <metric-matrix>)
 * Pure Canvas compact health matrix grid for strings, phases, breakers, cells, or motors.
 * Zero allocations in onDraw().
 */
class NativeMetricMatrixView(context: Context) : View(context) {

    data class ItemState(val label: String, val rxReg: Int, val rxSlot: Int, var value: Float)

    private val items = ArrayList<ItemState>()
    private var cols = 2
    private var minVal = 0f
    private var maxVal = 100f
    private var unit = ""
    private var warnThresh = Float.MAX_VALUE
    private var critThresh = Float.MAX_VALUE
    private var title = ""
    private val subBag = PanelSpecParser.SubBag()

    private val cardBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(30, 41, 59) }
    private val outerBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(51, 65, 85)
        style = Paint.Style.STROKE
    }
    private val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(15, 23, 42) }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(30, 41, 59) }
    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(16, 185, 129) }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    private val rect = RectF()

    init {
        minimumHeight = (120 * resources.displayMetrics.density).toInt()
        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemedView(this)
    }

    private fun resolveEffectiveCols(availW: Int, density: Float): Int {
        if (cols <= 2 || availW <= 0) return cols
        // Only wrap into 2 columns on narrow phones when labels actually need wider cells (e.g. Array B1 (INV-03))
        val approxCellW = availW.toFloat() / cols
        if (approxCellW < 125f * density) {
            val maxLbl = items.maxOfOrNull { it.label.length } ?: 0
            if (maxLbl > 8) return kotlin.math.min(cols, 2)
        }
        return cols
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int) {
        subBag.clear()
        items.clear()
        val kv = PanelSpecParser.parseKv(spec)
        cols = (kv["cols"]?.toIntOrNull() ?: 2).coerceIn(1, 6)
        minVal = kv["min"]?.toFloatOrNull() ?: 0f
        maxVal = kv["max"]?.toFloatOrNull() ?: 100f
        if (maxVal <= minVal) maxVal = minVal + 1f
        unit = kv["u"] ?: ""
        title = kv["lbl"] ?: ""

        val thParts = (kv["th"] ?: "").split(':')
        warnThresh = thParts.getOrNull(0)?.trim()?.toFloatOrNull() ?: Float.MAX_VALUE
        critThresh = thParts.getOrNull(1)?.trim()?.toFloatOrNull() ?: Float.MAX_VALUE

        val rawItems = kv["items"] ?: ""
        rawItems.split(',').filter { it.isNotBlank() }.forEachIndexed { idx, raw ->
            val p = raw.split(':')
            val lbl = p.getOrNull(0)?.trim() ?: "#${idx + 1}"
            val iReg = p.getOrNull(1)?.trim()?.toIntOrNull() ?: rxReg
            val iSlot = p.getOrNull(2)?.trim()?.toIntOrNull() ?: (rxSlot + idx)
            val initV = p.getOrNull(3)?.trim()?.toFloatOrNull() ?: minVal
            val st = ItemState(lbl, iReg, iSlot, initV)
            items.add(st)
            if (iReg > 0) {
                subBag.track(TitanBus.rxSticky(iReg, iSlot) { v ->
                    st.value = v.toFloat()
                    postInvalidateOnAnimation()
                })
            }
        }

        if (rxReg > 0) {
            subBag.track(TitanBus.rxArraySticky(rxReg, rxSlot) { arr ->
                if (items.isEmpty()) {
                    for (idx in arr.indices) items.add(ItemState("#${idx + 1}", rxReg, idx, arr[idx].toFloat()))
                } else {
                    for (idx in items.indices) if (idx < arr.size) items[idx].value = arr[idx].toFloat()
                }
                postInvalidateOnAnimation()
            })
        }
        requestLayout()
        invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val density = resources.displayMetrics.density
        val w = MeasureSpec.getSize(widthMeasureSpec)
        val effCols = resolveEffectiveCols(w, density).coerceAtLeast(1)
        val rows = ceil(items.size.coerceAtLeast(1) / effCols.toFloat()).toInt()
        val desiredH = ((if (title.isNotEmpty()) 26f else 8f) + rows * 58f + 10f) * density
        val hMode = MeasureSpec.getMode(heightMeasureSpec)
        val hVal = MeasureSpec.getSize(heightMeasureSpec)
        val finalH = when (hMode) {
            MeasureSpec.EXACTLY -> hVal
            MeasureSpec.AT_MOST -> kotlin.math.min(desiredH.toInt(), hVal)
            else -> desiredH.toInt()
        }
        setMeasuredDimension(w, finalH)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0 || items.isEmpty()) return

        val density = resources.displayMetrics.density
        cardBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        outerBorderPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        cardPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor()
        trackPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelTrackColor()
        if (background == null) {
            val inset = 0.75f * density
            rect.set(inset, inset, width - inset, height - inset)
            canvas.drawRoundRect(rect, 14f * density, 14f * density, cardBgPaint)
            outerBorderPaint.strokeWidth = 1f * density
            canvas.drawRoundRect(rect, 14f * density, 14f * density, outerBorderPaint)
        }

        val effCols = resolveEffectiveCols(width, density).coerceAtLeast(1)
        var topY = 8f * density
        if (title.isNotEmpty()) {
            textPaint.textSize = 11f * density
            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textSecondaryColor()
            textPaint.textAlign = Paint.Align.LEFT
            canvas.drawText(title, 10f * density, 18f * density, textPaint)
            topY = 26f * density
        }

        val gap = 7f * density
        val cellW = (width - gap * (effCols + 1)) / effCols.toFloat()
        val rows = ceil(items.size / effCols.toFloat()).toInt().coerceAtLeast(1)
        val cellH = ((height - topY - gap * (rows + 1)) / rows.toFloat()).coerceAtLeast(44f * density)
        val span = (maxVal - minVal).coerceAtLeast(1f)

        items.forEachIndexed { idx, item ->
            val r = idx / effCols
            val c = idx % effCols
            val x = gap + c * (cellW + gap)
            val y = topY + gap + r * (cellH + gap)
            val frac = ((item.value - minVal) / span).coerceIn(0f, 1f)
            val statusColor = when {
                item.value <= 0.01f || item.value >= critThresh -> Color.rgb(239, 68, 68)
                item.value >= warnThresh || frac < 0.75f -> Color.rgb(245, 158, 11)
                else -> Color.rgb(16, 185, 129)
            }
            rect.set(x, y, x + cellW, y + cellH)
            canvas.drawRoundRect(rect, 9f * density, 9f * density, cardPaint)
            borderPaint.color = Color.argb(85, Color.red(statusColor), Color.green(statusColor), Color.blue(statusColor))
            borderPaint.strokeWidth = 1.2f * density
            canvas.drawRoundRect(rect, 9f * density, 9f * density, borderPaint)

            textPaint.textSize = 10f * density
            val valStr = "${PanelSpecParser.formatCompact(item.value)}${if (unit.isNotEmpty()) " $unit" else ""}"
            val valW = textPaint.measureText(valStr)
            val maxLblW = (cellW - 18f * density - valW - 6f * density).coerceAtLeast(18f * density)
            var drawLbl = item.label
            if (textPaint.measureText(drawLbl) > maxLblW) {
                while (drawLbl.length > 3 && textPaint.measureText("$drawLbl…") > maxLblW) {
                    drawLbl = drawLbl.dropLast(1)
                }
                drawLbl = "$drawLbl…"
            }

            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textSecondaryColor()
            textPaint.textAlign = Paint.Align.LEFT
            canvas.drawText(drawLbl, x + 8f * density, y + 17f * density, textPaint)

            textPaint.color = statusColor
            textPaint.textAlign = Paint.Align.RIGHT
            canvas.drawText(valStr, x + cellW - 8f * density, y + 17f * density, textPaint)

            val barL = x + 8f * density
            val barR = x + cellW - 8f * density
            val barT = y + cellH - 13f * density
            val barB = y + cellH - 6f * density
            rect.set(barL, barT, barR, barB)
            canvas.drawRoundRect(rect, 3f * density, 3f * density, trackPaint)

            barPaint.color = statusColor
            rect.set(barL, barT, barL + (barR - barL) * frac, barB)
            canvas.drawRoundRect(rect, 3f * density, 3f * density, barPaint)
        }
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
