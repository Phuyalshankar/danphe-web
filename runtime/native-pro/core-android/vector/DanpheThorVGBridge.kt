package org.danphe.nativepro.vector

import android.graphics.Bitmap
import android.util.Log

/**
 * DanpheThorVGBridge.kt
 * Danphe-Native Pro — Dash-Ready C++ ThorVG JNI Bridge (libdanphe_vector.so)
 *
 * Supports both:
 *  - Retained-picture handles (createHandle / renderHandle / destroyHandle) for
 *    zero-reparse 60 FPS automotive gauges & rotating needles.
 *  - Dynamic one-shot SVG rendering (renderSvgCode / renderSvg).
 *
 * Strictly <= 1000 lines (Rule 1). ZERO JSON, ZERO REGEX.
 */
object DanpheThorVGBridge {
    @Volatile private var loadAttempted = false
    @Volatile private var loaded = false

    @Synchronized
    fun ensureLoaded(): Boolean {
        if (loadAttempted) return loaded
        loadAttempted = true
        return try {
            System.loadLibrary("danphe_vector")
            loaded = true
            true
        } catch (t: Throwable) {
            Log.e("DanpheThorVG", "ThorVG load notice: ${t.message}")
            loaded = false
            false
        }
    }

    fun createHandle(svg: String): Long {
        if (!ensureLoaded()) return 0L
        return try {
            nativeCreateHandle(svg)
        } catch (_: Throwable) {
            0L
        }
    }

    fun renderHandle(handle: Long, bitmap: Bitmap, angleDeg: Float = 0f): Int {
        if (handle == 0L || !ensureLoaded()) return -100
        return try {
            nativeRenderHandle(handle, bitmap, angleDeg)
        } catch (_: Throwable) {
            -101
        }
    }

    fun destroyHandle(handle: Long) {
        if (handle == 0L || !loaded) return
        try {
            nativeDestroyHandle(handle)
        } catch (_: Throwable) {}
    }

    fun renderSvg(bitmap: Bitmap, svg: String): Boolean {
        if (!ensureLoaded()) return false
        return try {
            nativeRenderSvg(bitmap, svg)
        } catch (_: Throwable) {
            false
        }
    }

    fun renderSvgCode(bitmap: Bitmap, svg: String): Int {
        if (!ensureLoaded()) return -100
        return try {
            nativeRenderSvgCode(bitmap, svg)
        } catch (_: Throwable) {
            -101
        }
    }

    external fun nativeCreateHandle(svgStr: String): Long
    external fun nativeRenderHandle(handlePtr: Long, bitmap: Bitmap, angleDeg: Float): Int
    external fun nativeDestroyHandle(handlePtr: Long)
    external fun nativeRenderSvgCode(bitmap: Bitmap, svgStr: String): Int
    external fun nativeRenderSvg(bitmap: Bitmap, svgStr: String): Boolean
}
