package org.danphe.nativepro.gl

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.opengl.GLES30
import android.opengl.GLUtils
import org.danphe.nativepro.drivers.TitanAssetLoader
import org.danphe.nativepro.vector.DanpheThorVGBridge

/**
 * GlSpriteAtlas.kt
 * Danphe-Native Pro — 100% Generic, Zero-Hardcode OpenGL ES 3.0 Texture Loader (GL_TEXTURE_2D)
 *
 * Loads ANY developer-supplied PNG/WebP image (from assets/, disk://, http://, or raw bytes)
 * or ANY SVG string (rasterized via C++ ThorVG) directly into an OpenGL ES 3.0 GPU texture.
 * Zero game-specific art is hardcoded in the engine.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
object GlSpriteAtlas {
    /**
     * Upload any Android Bitmap to an OpenGL ES 3.0 GL_TEXTURE_2D handle.
     * Must be called on the GL thread.
     */
    fun uploadBitmap(bitmap: Bitmap): Int {
        val ids = IntArray(1)
        GLES30.glGenTextures(1, ids, 0)
        val texId = ids[0]
        if (texId == 0) return 0
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, texId)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
        GLUtils.texImage2D(GLES30.GL_TEXTURE_2D, 0, bitmap, 0)
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, 0)
        return texId
    }

    /**
     * Decode PNG/WebP/JPEG bytes into a Bitmap (off-GL-thread safe).
     */
    fun decodeImageBytes(bytes: ByteArray): Bitmap? =
        try {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (_: Throwable) {
            null
        }

    /**
     * Rasterize any SVG string into an ARGB_8888 Bitmap via C++ ThorVG (off-GL-thread safe).
     */
    fun rasterizeSvg(svgXml: String, widthPx: Int = 256, heightPx: Int = 256): Bitmap? {
        if (!svgXml.trimStart().startsWith("<svg") || widthPx <= 0 || heightPx <= 0) return null
        val bmp = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val code = DanpheThorVGBridge.renderSvgCode(bmp, svgXml)
        return if (code == 0) bmp else {
            bmp.recycle()
            null
        }
    }

    /**
     * Asynchronously resolve a developer-supplied sprite sheet (assets/, disk://, http://, or inline <svg>)
     * and invoke onReady(bitmap) on completion so the GL view can upload it via queueEvent { uploadBitmap(bmp) }.
     */
    fun loadSourceAsync(context: Context, source: String, onReady: (Bitmap) -> Unit) {
        val trimmed = source.trim()
        if (trimmed.isEmpty()) return
        if (trimmed.startsWith("<svg")) {
            Thread {
                rasterizeSvg(trimmed)?.let { onReady(it) }
            }.start()
            return
        }
        TitanAssetLoader.resolveBytesAsync(context, trimmed) { bytes ->
            if (bytes != null && bytes.isNotEmpty()) {
                val bmp = decodeImageBytes(bytes)
                if (bmp != null) onReady(bmp)
            }
        }
    }
}
