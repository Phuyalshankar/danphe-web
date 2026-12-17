package org.danphe.nativepro.vector

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import java.util.concurrent.Executors

/**
 * ThorVGCanvasView.kt
 * Danphe-Native Pro — 60 FPS Automotive-Ready C++ ThorVG View (<svg> / <canvas>)
 *
 * Dual-mode rendering:
 *  - Fast-path (Retained C++ Handle): static dials, needles, and icons without
 *    `{{val}}` / `{{deg}}` / `{{offset}}` placeholders are parsed ONCE into a
 *    native ThorVG handle and rotated in C++ at 60 FPS (16ms budget) with zero re-parse.
 *  - Dynamic Template Path: SVGs containing `{{val}}`, `{{deg}}`, or `{{offset}}`
 *    substitute live SISO register values at 60 FPS.
 *
 * Clean lifecycle: releases native handle & TitanBus subscriptions in onDetachedFromWindow().
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
class ThorVGCanvasView(context: Context) : View(context) {
    companion object {
        private const val FRAME_BUDGET_MS = 16L // 60 FPS automotive dash target
    }

    private var bitmap: Bitmap? = null
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private var svgTemplate: String = ""
    private var hasDynamicPlaceholders: Boolean = false
    private var nativeHandle: Long = 0L
    private var liveValue: Int = 0
    private var lastRenderMs: Long = 0L
    private val worker = Executors.newSingleThreadExecutor()
    private val subscriptions = mutableListOf<TitanBus.Subscription>()

    fun configure(initialSvg: String, rxReg: Int, rxSlot: Int) {
        clearSubscriptions()
        val trimmed = initialSvg.trim()
        if (trimmed.startsWith("<svg")) {
            setSvgSource(trimmed)
        } else if (trimmed.isNotEmpty()) {
            org.danphe.nativepro.drivers.TitanAssetLoader.resolveBytesAsync(context, trimmed) { bytes ->
                if (bytes != null && bytes.isNotEmpty()) {
                    val fetched = String(bytes, Charsets.UTF_8).trim()
                    if (fetched.startsWith("<svg")) {
                        setSvgSource(fetched)
                        scheduleRender(force = true)
                    }
                }
            }
        }
        if (rxReg > 0) {
            subscriptions.add(TitanBus.rxSticky(rxReg, rxSlot) { v ->
                liveValue = v
                scheduleRender()
            })
            subscriptions.add(TitanBus.rxStringSticky(rxReg, rxSlot) { str ->
                val clean = str.trim()
                if (clean.startsWith("<svg")) {
                    setSvgSource(clean)
                    scheduleRender(force = true)
                } else if (clean.endsWith(".svg", true) || clean.startsWith("disk://")) {
                    org.danphe.nativepro.drivers.TitanAssetLoader.resolveBytesAsync(context, clean) { bytes ->
                        if (bytes != null && bytes.isNotEmpty()) {
                            val fetched = String(bytes, Charsets.UTF_8).trim()
                            if (fetched.startsWith("<svg")) {
                                setSvgSource(fetched)
                                scheduleRender(force = true)
                            }
                        }
                    }
                }
            })
        }
        if (svgTemplate.startsWith("<svg")) {
            scheduleRender(force = true)
        }
    }

    private fun setSvgSource(rawSvg: String) {
        svgTemplate = rawSvg
        hasDynamicPlaceholders = rawSvg.contains("{{val}}") ||
            rawSvg.contains("{{deg}}") ||
            rawSvg.contains("{{offset}}")
        worker.execute {
            if (nativeHandle != 0L) {
                DanpheThorVGBridge.destroyHandle(nativeHandle)
                nativeHandle = 0L
            }
            if (!hasDynamicPlaceholders && rawSvg.startsWith("<svg")) {
                nativeHandle = DanpheThorVGBridge.createHandle(rawSvg)
            }
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val defPx = (160 * resources.displayMetrics.density).toInt()
        val w = resolveSize(defPx, widthMeasureSpec)
        val h = resolveSize(defPx, heightMeasureSpec)
        setMeasuredDimension(w, h)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w > 0 && h > 0) scheduleRender(force = true)
    }

    private fun scheduleRender(force: Boolean = false) {
        if (!svgTemplate.startsWith("<svg")) return
        val now = System.currentTimeMillis()
        if (!force && now - lastRenderMs < FRAME_BUDGET_MS) return
        lastRenderMs = now

        val w = if (width > 0) width else (160 * resources.displayMetrics.density).toInt()
        val h = if (height > 0) height else (160 * resources.displayMetrics.density).toInt()
        if (w <= 0 || h <= 0) return

        val valueSnapshot = liveValue
        val deg = ((valueSnapshot % 360) + 360) % 360
        val offset = 160 + (valueSnapshot.coerceIn(-45, 45) * 2)
        val templateSnapshot = svgTemplate
        val dynamic = hasDynamicPlaceholders

        worker.execute {
            val bmp = ensureBitmap(w, h)
            val resolvedSvg = if (dynamic) {
                templateSnapshot
                    .replace("{{val}}", valueSnapshot.toString())
                    .replace("{{deg}}", deg.toString())
                    .replace("{{offset}}", offset.toString())
            } else {
                templateSnapshot
            }
            val code = if (!dynamic && nativeHandle != 0L) {
                DanpheThorVGBridge.renderHandle(nativeHandle, bmp, deg.toFloat())
            } else {
                DanpheThorVGBridge.renderSvgCode(bmp, resolvedSvg)
            }
            if (code != 0) {
                bmp.eraseColor(0)
                val fallbackCanvas = Canvas(bmp)
                AndroidSvgFallback.draw(fallbackCanvas, resolvedSvg, w, h)
            } else if (resolvedSvg.indexOf("<text") >= 0) {
                val textCanvas = Canvas(bmp)
                AndroidSvgFallback.drawTextOnly(textCanvas, resolvedSvg, w, h)
            }
            postInvalidate()
        }
    }

    @Synchronized
    private fun ensureBitmap(w: Int, h: Int): Bitmap {
        val cur = bitmap
        if (cur != null && cur.width == w && cur.height == h) return cur
        val fresh = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        bitmap = fresh
        return fresh
    }

    private fun clearSubscriptions() {
        for (sub in subscriptions) {
            TitanBus.unsubscribe(sub)
        }
        subscriptions.clear()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        clearSubscriptions()
        worker.execute {
            if (nativeHandle != 0L) {
                DanpheThorVGBridge.destroyHandle(nativeHandle)
                nativeHandle = 0L
            }
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val bmp = bitmap
        if (bmp != null) {
            canvas.drawBitmap(bmp, null, android.graphics.Rect(0, 0, width, height), paint)
        } else if (svgTemplate.startsWith("<svg") && width > 0 && height > 0) {
            val deg = ((liveValue % 360) + 360) % 360
            val offset = 160 + (liveValue.coerceIn(-45, 45) * 2)
            val resolved = if (hasDynamicPlaceholders) {
                svgTemplate
                    .replace("{{val}}", liveValue.toString())
                    .replace("{{deg}}", deg.toString())
                    .replace("{{offset}}", offset.toString())
            } else svgTemplate
            AndroidSvgFallback.draw(canvas, resolved, width, height)
        }
    }
}
