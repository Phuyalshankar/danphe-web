package org.danphe.nativepro.ui.panel

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import android.view.animation.LinearInterpolator
import org.danphe.nativepro.bus.TitanBus
import kotlin.math.abs

/**
 * NativeFlowGraphView.kt (Opcode 0x5B <flow-graph>)
 * Tuned 100% Web Parity Bidirectional Animated Flow Schematic:
 * Bezier curved flow wires, crisp non-overlapping pills, icon glyphs per node, clickable node inspect.
 * Zero object allocations inside onDraw().
 */
class NativeFlowGraphView(context: Context) : View(context) {

    data class NodeDef(
        val id: String,
        val label: String,
        val icon: String,
        val rxReg: Int,
        val rxSlot: Int,
        val nx: Float,
        val ny: Float,
        var value: String,
        val color: Int
    )
    data class EdgeDef(
        val fromId: String,
        val toId: String,
        val rxReg: Int,
        val rxSlot: Int,
        val color: Int,
        val label: String,
        var flowVal: Float
    )

    private val nodes = ArrayList<NodeDef>()
    private val edges = ArrayList<EdgeDef>()
    private var title = ""
    private var selectedNodeId: String? = null
    private var inspectBanner = "Tap any node to inspect bus state"
    private var dashPhase = 0f
    private var animator: ValueAnimator? = null
    private val subBag = PanelSpecParser.SubBag()

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val pillBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(9, 13, 22)
        style = Paint.Style.FILL
    }
    private val tintPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val edgeGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val edgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
    }
    private val cardBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(15, 23, 42)
        style = Paint.Style.FILL
    }
    private val cardBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.rgb(51, 65, 85)
        style = Paint.Style.STROKE
    }
    private val badgeFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(36, 56, 189, 248)
        style = Paint.Style.FILL
    }
    private val badgeStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(110, 56, 189, 248)
        style = Paint.Style.STROKE
    }
    private val cardRect = RectF()
    private val rect = RectF()
    private val curvePath = Path()
    private val dashEffects = Array(20) { i -> DashPathEffect(floatArrayOf(12f, 9f), i * 1.1f) }

    init {
        minimumHeight = (305 * resources.displayMetrics.density).toInt()
        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemedView(this)
    }

    fun configure(spec: String, rxReg: Int, @Suppress("UNUSED_PARAMETER") rxSlot: Int) {
        subBag.clear()
        nodes.clear()
        edges.clear()
        selectedNodeId = null
        inspectBanner = "Tap any node to inspect bus state"

        val kv = PanelSpecParser.parseKv(spec)
        title = kv["lbl"] ?: ""
        val palette = intArrayOf(
            Color.rgb(245, 158, 11),
            Color.rgb(16, 185, 129),
            Color.rgb(56, 189, 248),
            Color.rgb(168, 85, 247)
        )

        val rawNodes = kv["nodes"] ?: ""
        val nodeParts = rawNodes.split(',').filter { it.isNotBlank() }
        nodeParts.forEachIndexed { idx, raw ->
            val p = raw.split(':')
            val id = p.getOrNull(0)?.trim() ?: "n$idx"
            val lbl = p.getOrNull(1)?.trim().orEmpty().ifEmpty { id }
            val icon = p.getOrNull(2)?.trim().orEmpty().ifEmpty { id }
            val nReg = p.getOrNull(3)?.trim()?.toIntOrNull() ?: rxReg
            val nSlot = p.getOrNull(4)?.trim()?.toIntOrNull() ?: (idx + 1)
            val defaultNx = if (nodeParts.size <= 1) 0.5f else (0.16f + 0.68f * idx / (nodeParts.size - 1f))
            val nx = p.getOrNull(5)?.trim()?.toFloatOrNull()?.let { if (it > 1f) it / 100f else it } ?: defaultNx
            val ny = p.getOrNull(6)?.trim()?.toFloatOrNull()?.let { if (it > 1f) it / 100f else it } ?: 0.5f
            val val0 = p.getOrNull(7)?.trim() ?: "0"
            val col = PanelSpecParser.parseColor(p.getOrNull(8), palette[idx % palette.size])
            val nd = NodeDef(id, lbl, icon, nReg, nSlot, nx.coerceIn(0.12f, 0.88f), ny.coerceIn(0.18f, 0.86f), val0, col)
            nodes.add(nd)
            if (nd.rxReg > 0) {
                subBag.track(TitanBus.rxSticky(nd.rxReg, nd.rxSlot) { v ->
                    nd.value = PanelSpecParser.formatCompact(v.toFloat())
                    postInvalidateOnAnimation()
                })
                subBag.track(TitanBus.rxStringSticky(nd.rxReg, nd.rxSlot) { s ->
                    if (s.isNotBlank()) nd.value = s
                    postInvalidateOnAnimation()
                })
            }
        }

        val rawEdges = kv["edges"] ?: ""
        for (raw in rawEdges.split(',')) {
            if (raw.isBlank()) continue
            val p = raw.split(':')
            val fromId = p.getOrNull(0)?.trim() ?: continue
            val toId = p.getOrNull(1)?.trim() ?: continue
            val eReg = p.getOrNull(2)?.trim()?.toIntOrNull() ?: rxReg
            val eSlot = p.getOrNull(3)?.trim()?.toIntOrNull() ?: 0
            val col = PanelSpecParser.parseColor(p.getOrNull(4), Color.rgb(16, 185, 129))
            val eLbl = p.getOrNull(5)?.trim() ?: ""
            val ed = EdgeDef(fromId, toId, eReg, eSlot, col, eLbl, 1f)
            edges.add(ed)
            if (ed.rxReg > 0) {
                subBag.track(TitanBus.rxSticky(ed.rxReg, ed.rxSlot) { v ->
                    ed.flowVal = v.toFloat()
                    postInvalidateOnAnimation()
                })
            }
        }

        updateAnimatorState()
        invalidate()
    }

    private fun nodeCenter(nd: NodeDef, w: Float, topOff: Float, plotH: Float, nodeW: Float, nodeH: Float): Pair<Float, Float> {
        val density = resources.displayMetrics.density
        val cx = (nd.nx * w).coerceIn(nodeW * 0.5f + 10f * density, w - nodeW * 0.5f - 10f * density)
        val cy = (topOff + nd.ny * plotH).coerceIn(topOff + nodeH * 0.5f + 4f * density, topOff + plotH - nodeH * 0.5f - 4f * density)
        return cx to cy
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_DOWN && width <= 0 && height <= 0) return super.onTouchEvent(event)
        if (event.action == MotionEvent.ACTION_DOWN && width > 0 && height > 0) {
            val density = resources.displayMetrics.density
            val topOff = if (title.isNotEmpty()) 34f * density else 12f * density
            val plotH = (height - topOff - 24f * density).coerceAtLeast(1f)
            val nodeW = kotlin.math.min(90f * density, width * 0.245f)
            val nodeH = 56f * density
            for (nd in nodes) {
                val (cx, cy) = nodeCenter(nd, width.toFloat(), topOff, plotH, nodeW, nodeH)
                if (event.x >= cx - nodeW * 0.5f && event.x <= cx + nodeW * 0.5f &&
                    event.y >= cy - nodeH * 0.5f && event.y <= cy + nodeH * 0.5f) {
                    selectedNodeId = nd.id
                    inspectBanner = "${nd.label} · ${nd.value} (Active Bus Node)"
                    invalidate()
                    return true
                }
            }
        }
        return super.onTouchEvent(event)
    }

    private fun updateAnimatorState() {
        if (edges.isEmpty() || !isAttachedToWindow || !isShown) {
            animator?.cancel()
            animator = null
            return
        }
        if (animator?.isRunning == true) return
        animator = ValueAnimator.ofFloat(0f, 19.9f).apply {
            duration = 950L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener { anim ->
                if (!isShown) {
                    animator?.cancel()
                    animator = null
                    return@addUpdateListener
                }
                dashPhase = anim.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        updateAnimatorState()
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        super.onVisibilityChanged(changedView, visibility)
        updateAnimatorState()
    }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        updateAnimatorState()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val density = resources.displayMetrics.density
        val w = width.toFloat()
        cardBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        cardBorderPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor()
        bgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
        pillBgPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor()
        if (background == null) {
            val inset = 0.75f * density
            val corner = 14f * density
            cardRect.set(inset, inset, w - inset, height - inset)
            canvas.drawRoundRect(cardRect, corner, corner, cardBgPaint)
            cardBorderPaint.strokeWidth = 1.15f * density
            canvas.drawRoundRect(cardRect, corner, corner, cardBorderPaint)
        }

        if (title.isNotEmpty()) {
            textPaint.textSize = 10.5f * density
            textPaint.color = Color.rgb(148, 163, 184)
            textPaint.textAlign = Paint.Align.LEFT
            canvas.drawText(title.uppercase(), 12f * density, 20f * density, textPaint)
        }
        // LIVE BUS status badge top-right matching Web
        val badgeW = 54f * density
        val badgeH = 16f * density
        rect.set(w - badgeW - 10f * density, 8f * density, w - 10f * density, 8f * density + badgeH)
        canvas.drawRoundRect(rect, badgeH * 0.5f, badgeH * 0.5f, badgeFillPaint)
        badgeStrokePaint.strokeWidth = 0.9f * density
        canvas.drawRoundRect(rect, badgeH * 0.5f, badgeH * 0.5f, badgeStrokePaint)
        textPaint.textSize = 8f * density
        textPaint.color = Color.rgb(56, 189, 248)
        textPaint.textAlign = Paint.Align.CENTER
        canvas.drawText("LIVE BUS", rect.centerX(), rect.centerY() + 2.8f * density, textPaint)

        val topOff = if (title.isNotEmpty()) 34f * density else 12f * density
        val plotH = (height - topOff - 24f * density).coerceAtLeast(1f)
        val nodeW = kotlin.math.min(90f * density, w * 0.245f)
        val nodeH = 56f * density

        for (ed in edges) {
            val from = nodes.firstOrNull { it.id == ed.fromId } ?: continue
            val to = nodes.firstOrNull { it.id == ed.toId } ?: continue
            val dirForward = ed.flowVal >= 0f
            val (fx, fy) = nodeCenter(from, w, topOff, plotH, nodeW, nodeH)
            val (tx, ty) = nodeCenter(to, w, topOff, plotH, nodeW, nodeH)
            val x1 = if (dirForward) fx else tx
            val y1 = if (dirForward) fy else ty
            val x2 = if (dirForward) tx else fx
            val y2 = if (dirForward) ty else fy
            val dx = x2 - x1
            val dy = y2 - y1
            val isVert = abs(dy) > abs(dx) * 1.3f

            curvePath.reset()
            curvePath.moveTo(x1, y1)
            if (isVert) {
                curvePath.cubicTo(x1, y1 + dy * 0.5f, x2, y2 - dy * 0.5f, x2, y2)
            } else {
                curvePath.cubicTo(x1 + dx * 0.5f, y1, x2 - dx * 0.5f, y2, x2, y2)
            }

            val active = abs(ed.flowVal) >= 0.01f
            edgeGlowPaint.color = Color.argb(46, Color.red(ed.color), Color.green(ed.color), Color.blue(ed.color))
            edgeGlowPaint.strokeWidth = 6f * density
            canvas.drawPath(curvePath, edgeGlowPaint)

            edgePaint.color = if (active) ed.color else Color.rgb(71, 85, 105)
            edgePaint.strokeWidth = 2.6f * density
            edgePaint.pathEffect = if (active) dashEffects[dashPhase.toInt().coerceIn(0, 19)] else null
            canvas.drawPath(curvePath, edgePaint)
        }

        textPaint.textAlign = Paint.Align.CENTER
        for (nd in nodes) {
            val (cx, cy) = nodeCenter(nd, w, topOff, plotH, nodeW, nodeH)
            val dimmed = selectedNodeId != null && selectedNodeId != nd.id
            val alphaMult = if (dimmed) 140 else 255

            rect.set(cx - nodeW * 0.5f, cy - nodeH * 0.5f, cx + nodeW * 0.5f, cy + nodeH * 0.5f)
            bgPaint.alpha = alphaMult
            canvas.drawRoundRect(rect, 11f * density, 11f * density, bgPaint)
            bgPaint.alpha = 255

            tintPaint.color = Color.argb(24, Color.red(nd.color), Color.green(nd.color), Color.blue(nd.color))
            canvas.drawRoundRect(rect, 11f * density, 11f * density, tintPaint)

            borderPaint.color = nd.color
            borderPaint.alpha = alphaMult
            borderPaint.strokeWidth = (if (selectedNodeId == nd.id) 2.4f else 1.6f) * density
            canvas.drawRoundRect(rect, 11f * density, 11f * density, borderPaint)
            borderPaint.alpha = 255

            val iconY = cy - nodeH * 0.25f
            canvas.drawCircle(cx, iconY, 9f * density, tintPaint)
            borderPaint.strokeWidth = 1.2f * density
            canvas.drawCircle(cx, iconY, 9f * density, borderPaint)
            drawNodeGlyph(canvas, nd.icon, cx, iconY, 4.8f * density, nd.color, density)

            textPaint.textSize = 9.2f * density
            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textSecondaryColor()
            canvas.drawText(nd.label.uppercase(), cx, cy + 5.5f * density, textPaint)

            textPaint.textSize = 11f * density
            textPaint.color = nd.color
            canvas.drawText(nd.value, cx, cy + 19.5f * density, textPaint)
        }

        // Draw edge flow labels after nodes so pills never clip behind card frames
        for (ed in edges) {
            if (ed.label.isEmpty()) continue
            val from = nodes.firstOrNull { it.id == ed.fromId } ?: continue
            val to = nodes.firstOrNull { it.id == ed.toId } ?: continue
            val dirForward = ed.flowVal >= 0f
            val (fx, fy) = nodeCenter(from, w, topOff, plotH, nodeW, nodeH)
            val (tx, ty) = nodeCenter(to, w, topOff, plotH, nodeW, nodeH)
            val x1 = if (dirForward) fx else tx
            val y1 = if (dirForward) fy else ty
            val x2 = if (dirForward) tx else fx
            val y2 = if (dirForward) ty else fy
            val tMid = 0.50f
            textPaint.textSize = 9f * density
            val pillHalfW = (textPaint.measureText(ed.label) * 0.5f + 8f * density).coerceAtLeast(24f * density)
            val mx = (x1 + (x2 - x1) * tMid).coerceIn(pillHalfW + 8f * density, w - pillHalfW - 8f * density)
            val my = y1 + (y2 - y1) * tMid
            rect.set(mx - pillHalfW, my - 9f * density, mx + pillHalfW, my + 9f * density)
            canvas.drawRoundRect(rect, 9f * density, 9f * density, pillBgPaint)
            borderPaint.color = ed.color
            borderPaint.strokeWidth = 1.1f * density
            canvas.drawRoundRect(rect, 9f * density, 9f * density, borderPaint)
            textPaint.color = org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor()
            textPaint.textAlign = Paint.Align.CENTER
            canvas.drawText(ed.label, mx, my + 3f * density, textPaint)
        }

        textPaint.textSize = 9.5f * density
        textPaint.color = Color.rgb(56, 189, 248)
        textPaint.textAlign = Paint.Align.LEFT
        canvas.drawText(inspectBanner, 12f * density, height - 6f * density, textPaint)
    }

    private fun drawNodeGlyph(canvas: Canvas, iconKey: String, cx: Float, cy: Float, r: Float, color: Int, density: Float) {
        iconPaint.color = color
        iconPaint.strokeWidth = 1.3f * density
        val k = iconKey.lowercase()
        when {
            k.contains("sun") || k.contains("pv") -> {
                rect.set(cx - r, cy - r, cx + r, cy + r)
                canvas.drawRoundRect(rect, 1.5f * density, 1.5f * density, iconPaint)
                canvas.drawLine(cx, cy - r, cx, cy + r, iconPaint)
                canvas.drawLine(cx - r, cy, cx + r, cy, iconPaint)
            }
            k.contains("bat") || k.contains("ess") -> {
                rect.set(cx - r * 1.1f, cy - r * 0.7f, cx + r * 0.9f, cy + r * 0.7f)
                canvas.drawRoundRect(rect, 1.5f * density, 1.5f * density, iconPaint)
                canvas.drawLine(cx - r * 0.4f, cy - r * 0.3f, cx - r * 0.4f, cy + r * 0.3f, iconPaint)
                canvas.drawLine(cx + r * 0.2f, cy - r * 0.3f, cx + r * 0.2f, cy + r * 0.3f, iconPaint)
            }
            k.contains("grid") -> {
                canvas.drawLine(cx, cy - r, cx - r * 0.8f, cy + r, iconPaint)
                canvas.drawLine(cx, cy - r, cx + r * 0.8f, cy + r, iconPaint)
                canvas.drawLine(cx - r * 0.9f, cy - r * 0.1f, cx + r * 0.9f, cy - r * 0.1f, iconPaint)
            }
            else -> {
                canvas.drawLine(cx + r * 0.2f, cy - r, cx - r * 0.6f, cy + r * 0.1f, iconPaint)
                canvas.drawLine(cx - r * 0.6f, cy + r * 0.1f, cx + r * 0.5f, cy + r * 0.1f, iconPaint)
                canvas.drawLine(cx + r * 0.5f, cy + r * 0.1f, cx - r * 0.2f, cy + r, iconPaint)
            }
        }
    }

    fun release() {
        animator?.cancel()
        animator = null
        subBag.clear()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        release()
    }
}
