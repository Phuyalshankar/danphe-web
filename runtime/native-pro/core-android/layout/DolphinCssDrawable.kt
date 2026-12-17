package org.danphe.nativepro.layout

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable

/**
 * DolphinCssDrawable.kt
 * Danphe-Native Pro — Authentic DolphinCSS 2.0 Surface, Glass, Glow & FX Drawable
 *
 * Renders MainCss/varient.css, glass.css, glow.css, card.css & kpi.css effects
 * natively on Canvas without WebView:
 *   1 = GLASS / fx-glass      (translucent frosted gradient + top specular sheen)
 *   2 = GLOW                  (tinted surface + luminous outer halo)
 *   3 = FX_NEON               (deep surface + neon accent glow + luminous rim)
 *   4 = FX_FLARE              (solar warm gold-orange-rose diagonal gradient + glow)
 *   5 = FX_AQUA               (deep oceanic cyan-sky gradient + glossy edge)
 *   6 = FX_CRYSTAL            (icy diamond frost + bright top-left sheen)
 *   7 = FX_AURORA             (emerald-violet frosted aurora sheen)
 *   8 = FX_HOLO               (holographic purple-cyan dual wash)
 *   9 = FX_METAL              (liquid mercury brushed chrome sheen + bevel)
 *  10 = FX_CYBER              (cyber indigo-magenta electric sheen + neon rim)
 *  11 = FX_NEBULA             (cosmic violet-sky gradient + glow)
 *  12 = FX_RAINBOW            (5-stop spectrum gradient)
 *  13 = FX_FLOAT              (elevated floating frost card + bright top rim)
 *  14 = KPI_CARD              (dashboard glass KPI card + left accent stripe)
 */
class DolphinCssDrawable(
    private val fxMode: Int,
    private val radiusPx: Float,
    private val borderWidthPx: Float,
    private val baseColor: Int,
    private val borderColor: Int,
    private val gradDir: Int,
    private val gradFromColor: Int,
    private val gradToColor: Int,
    private val hasGlow: Boolean,
    private val density: Float
) : Drawable() {

    companion object {
        const val FX_GLASS = 1
        const val FX_GLOW = 2
        const val FX_NEON = 3
        const val FX_FLARE = 4
        const val FX_AQUA = 5
        const val FX_CRYSTAL = 6
        const val FX_AURORA = 7
        const val FX_HOLO = 8
        const val FX_METAL = 9
        const val FX_CYBER = 10
        const val FX_NEBULA = 11
        const val FX_RAINBOW = 12
        const val FX_FLOAT = 13
        const val FX_KPI = 14
    }

    val isDarkOpaqueSurface: Boolean
        get() = fxMode == FX_NEON || fxMode == FX_FLARE || fxMode == FX_AQUA ||
            fxMode == FX_AURORA || fxMode == FX_HOLO || fxMode == FX_METAL ||
            fxMode == FX_CYBER || fxMode == FX_NEBULA || fxMode == FX_RAINBOW ||
            fxMode == FX_GLOW

    private val rectF = RectF()
    private val innerRectF = RectF()
    private val haloRectF = RectF()

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val haloPaintOuter = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val haloPaintInner = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val accentBarPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }

    private var cachedThemeId: DolphinThemeEngine.ThemeId? = null
    private var cachedW = -1
    private var cachedH = -1

    override fun onBoundsChange(bounds: Rect) {
        super.onBoundsChange(bounds)
        cachedW = -1
    }

    private fun rebuildShaders(w: Float, h: Float) {
        val pal = DolphinThemeEngine.current()
        cachedThemeId = pal.id
        cachedW = w.toInt()
        cachedH = h.toInt()

        val inset = if (hasGlow || fxMode in FX_GLOW..FX_CYBER) 2.0f * density else 0.75f * density
        rectF.set(inset, inset, (w - inset).coerceAtLeast(inset + 1f), (h - inset).coerceAtLeast(inset + 1f))
        innerRectF.set(rectF.left + density, rectF.top + density * 0.8f, rectF.right - density, rectF.top + (h * 0.42f))
        haloRectF.set(rectF.left - density * 0.9f, rectF.top - density * 0.9f, rectF.right + density * 0.9f, rectF.bottom + density * 0.9f)

        var glowColor = pal.accent
        var strokeColor = if (borderColor != Color.TRANSPARENT && borderColor != Color.BLACK) borderColor else pal.glassBorder
        val bw = if (borderWidthPx > 0f) borderWidthPx else (1.1f * density)

        fillPaint.shader = null
        fillPaint.color = pal.surfaceBg

        when (fxMode) {
            FX_GLASS, FX_FLOAT -> {
                val top = blendWithBase(pal.glassTop, baseColor, if (pal.isLight) 0.08f else 0.22f)
                val bot = blendWithBase(pal.glassBottom, baseColor, if (pal.isLight) 0.10f else 0.28f)
                fillPaint.shader = LinearGradient(0f, rectF.top, 0f, rectF.bottom, intArrayOf(top, bot), null, Shader.TileMode.CLAMP)
                glowColor = pal.accent
                specularPaint.color = pal.specularEdge
            }
            FX_GLOW -> {
                if (gradDir > 0 && gradFromColor != Color.TRANSPARENT && gradToColor != Color.TRANSPARENT) {
                    fillPaint.shader = linearByDir(w, h, gradDir, intArrayOf(gradFromColor, gradToColor))
                    glowColor = gradFromColor
                } else if (baseColor != Color.TRANSPARENT) {
                    val top = lighten(baseColor, 0.14f)
                    val bot = darken(baseColor, 0.18f)
                    fillPaint.shader = LinearGradient(0f, rectF.top, 0f, rectF.bottom, intArrayOf(top, bot), null, Shader.TileMode.CLAMP)
                    glowColor = baseColor
                } else {
                    fillPaint.shader = LinearGradient(0f, rectF.top, 0f, rectF.bottom, intArrayOf(pal.glassTop, pal.glassBottom), null, Shader.TileMode.CLAMP)
                    glowColor = pal.accent
                }
                strokeColor = withAlpha(glowColor, 180)
                specularPaint.color = Color.argb(46, 255, 255, 255)
            }
            FX_NEON -> {
                val neonAccent = pal.accent
                val c1 = blendArgb(Color.rgb(17, 24, 39), neonAccent, 0.34f)
                val c2 = Color.rgb(12, 18, 34)
                val c3 = blendArgb(Color.rgb(15, 23, 42), Color.rgb(56, 189, 248), 0.24f)
                fillPaint.shader = LinearGradient(0f, 0f, w, h, intArrayOf(c1, c2, c3), null, Shader.TileMode.CLAMP)
                glowColor = neonAccent
                strokeColor = withAlpha(neonAccent, 210)
                specularPaint.color = Color.argb(66, 255, 255, 255)
            }
            FX_FLARE -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w, h,
                    intArrayOf(
                        Color.argb(235, 245, 158, 11),
                        Color.argb(225, 234, 88, 12),
                        Color.argb(235, 225, 29, 72)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(249, 115, 22)
                strokeColor = Color.argb(180, 253, 186, 116)
                specularPaint.color = Color.argb(72, 255, 255, 255)
            }
            FX_AQUA -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w * 0.45f, h,
                    intArrayOf(
                        Color.argb(224, 14, 116, 144),
                        Color.argb(214, 15, 42, 68),
                        Color.argb(228, 2, 132, 199)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(56, 189, 248)
                strokeColor = Color.argb(165, 56, 189, 248)
                specularPaint.color = Color.argb(64, 224, 242, 254)
            }
            FX_CRYSTAL -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w, h,
                    intArrayOf(
                        Color.argb(175, 186, 230, 253),
                        Color.argb(148, 56, 189, 248),
                        Color.argb(192, 15, 23, 42)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(186, 230, 253)
                strokeColor = Color.argb(190, 224, 242, 254)
                specularPaint.color = Color.argb(95, 255, 255, 255)
            }
            FX_AURORA -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w, h,
                    intArrayOf(
                        Color.argb(215, 16, 185, 129),
                        Color.argb(195, 20, 83, 95),
                        Color.argb(220, 124, 58, 237)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(45, 212, 191)
                strokeColor = Color.argb(165, 94, 234, 212)
                specularPaint.color = Color.argb(60, 255, 255, 255)
            }
            FX_HOLO -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w, h,
                    intArrayOf(
                        Color.argb(226, 91, 33, 182),
                        Color.argb(232, 15, 23, 42),
                        Color.argb(226, 8, 145, 178)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(167, 139, 250)
                strokeColor = Color.argb(170, 167, 139, 250)
                specularPaint.color = Color.argb(56, 255, 255, 255)
            }
            FX_METAL -> {
                fillPaint.shader = LinearGradient(
                    0f, 0f, w * 0.7f, h,
                    intArrayOf(
                        Color.rgb(100, 116, 139),
                        Color.rgb(51, 65, 85),
                        Color.rgb(148, 163, 184),
                        Color.rgb(30, 41, 59)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(148, 163, 184)
                strokeColor = Color.argb(150, 226, 232, 240)
                specularPaint.color = Color.argb(90, 255, 255, 255)
            }
            FX_CYBER -> {
                fillPaint.shader = LinearGradient(
                    0f, h, w, 0f,
                    intArrayOf(
                        Color.rgb(49, 46, 129),
                        Color.rgb(15, 23, 42),
                        Color.rgb(157, 23, 77)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(236, 72, 153)
                strokeColor = Color.argb(195, 56, 189, 248)
                specularPaint.color = Color.argb(58, 255, 255, 255)
            }
            FX_NEBULA -> {
                fillPaint.shader = LinearGradient(
                    0f, h, w, 0f,
                    intArrayOf(
                        Color.rgb(88, 28, 135),
                        Color.rgb(23, 19, 46),
                        Color.rgb(3, 105, 161)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(168, 85, 247)
                strokeColor = Color.argb(150, 192, 132, 252)
                specularPaint.color = Color.argb(52, 255, 255, 255)
            }
            FX_RAINBOW -> {
                fillPaint.shader = LinearGradient(
                    0f, h, w, 0f,
                    intArrayOf(
                        Color.rgb(16, 185, 129),
                        Color.rgb(59, 130, 246),
                        Color.rgb(139, 92, 246),
                        Color.rgb(249, 115, 22),
                        Color.rgb(239, 68, 68)
                    ),
                    null,
                    Shader.TileMode.CLAMP
                )
                glowColor = Color.rgb(139, 92, 246)
                strokeColor = Color.argb(165, 255, 255, 255)
                specularPaint.color = Color.argb(66, 255, 255, 255)
            }
            FX_KPI -> {
                fillPaint.shader = LinearGradient(0f, rectF.top, 0f, rectF.bottom, intArrayOf(pal.glassTop, pal.glassBottom), null, Shader.TileMode.CLAMP)
                glowColor = pal.accent
                specularPaint.color = pal.specularEdge
                accentBarPaint.color = pal.accent
            }
        }

        borderPaint.color = strokeColor
        borderPaint.strokeWidth = bw

        val activeGlow = hasGlow || (fxMode in FX_GLOW..FX_RAINBOW)
        if (activeGlow) {
            haloPaintOuter.color = withAlpha(glowColor, 46)
            haloPaintOuter.strokeWidth = 3.2f * density
            haloPaintInner.color = withAlpha(glowColor, 92)
            haloPaintInner.strokeWidth = 1.6f * density
        } else {
            haloPaintOuter.color = Color.TRANSPARENT
            haloPaintInner.color = Color.TRANSPARENT
        }
    }

    override fun draw(canvas: Canvas) {
        val b = bounds
        val w = b.width().toFloat()
        val h = b.height().toFloat()
        if (w <= 1f || h <= 1f) return

        val pal = DolphinThemeEngine.current()
        if (cachedThemeId != pal.id || cachedW != b.width() || cachedH != b.height()) {
            rebuildShaders(w, h)
        }

        val r = radiusPx.coerceAtMost(Math.min(w, h) * 0.5f)
        if (haloPaintOuter.color != Color.TRANSPARENT) {
            canvas.drawRoundRect(haloRectF, r + density, r + density, haloPaintOuter)
            canvas.drawRoundRect(rectF, r, r, haloPaintInner)
        }
        canvas.drawRoundRect(rectF, r, r, fillPaint)

        // Specular top-edge highlight band (subtle 1dp gloss on top rim of glass/FX surfaces)
        if (specularPaint.color != Color.TRANSPARENT && h > 14f * density) {
            canvas.save()
            canvas.clipRect(rectF.left + density, rectF.top, rectF.right - density, rectF.top + (2.0f * density))
            canvas.drawRoundRect(rectF, r, r, specularPaint)
            canvas.restore()
        }

        if (fxMode == FX_KPI) {
            val barH = (h * 0.45f).coerceAtLeast(16f)
            val barTop = rectF.centerY() - barH * 0.5f
            canvas.drawRoundRect(
                rectF.left + 2f * density, barTop,
                rectF.left + 4.5f * density, barTop + barH,
                2f * density, 2f * density, accentBarPaint
            )
        }

        if (borderPaint.color != Color.TRANSPARENT && borderPaint.strokeWidth > 0f) {
            canvas.drawRoundRect(rectF, r, r, borderPaint)
        }
    }

    private fun linearByDir(w: Float, h: Float, dir: Int, colors: IntArray): Shader = when (dir) {
        1 -> LinearGradient(0f, 0f, w, 0f, colors, null, Shader.TileMode.CLAMP)
        2 -> LinearGradient(w, 0f, 0f, 0f, colors, null, Shader.TileMode.CLAMP)
        3 -> LinearGradient(0f, 0f, 0f, h, colors, null, Shader.TileMode.CLAMP)
        4 -> LinearGradient(0f, h, 0f, 0f, colors, null, Shader.TileMode.CLAMP)
        5 -> LinearGradient(0f, 0f, w, h, colors, null, Shader.TileMode.CLAMP)
        6 -> LinearGradient(w, 0f, 0f, h, colors, null, Shader.TileMode.CLAMP)
        7 -> LinearGradient(0f, h, w, 0f, colors, null, Shader.TileMode.CLAMP)
        else -> LinearGradient(w, h, 0f, 0f, colors, null, Shader.TileMode.CLAMP)
    }

    private fun blendWithBase(glassCol: Int, tint: Int, ratio: Float): Int {
        if (tint == Color.TRANSPARENT) return glassCol
        val a = Color.alpha(glassCol)
        val blended = blendArgb(glassCol, tint, ratio)
        return Color.argb(a, Color.red(blended), Color.green(blended), Color.blue(blended))
    }

    private fun blendArgb(c1: Int, c2: Int, t: Float): Int {
        val inv = 1f - t
        return Color.argb(
            (Color.alpha(c1) * inv + Color.alpha(c2) * t).toInt().coerceIn(0, 255),
            (Color.red(c1) * inv + Color.red(c2) * t).toInt().coerceIn(0, 255),
            (Color.green(c1) * inv + Color.green(c2) * t).toInt().coerceIn(0, 255),
            (Color.blue(c1) * inv + Color.blue(c2) * t).toInt().coerceIn(0, 255)
        )
    }

    private fun lighten(c: Int, f: Float) = blendArgb(c, Color.WHITE, f)
    private fun darken(c: Int, f: Float) = blendArgb(c, Color.BLACK, f)
    private fun withAlpha(c: Int, a: Int) = Color.argb(a.coerceIn(0, 255), Color.red(c), Color.green(c), Color.blue(c))

    override fun setAlpha(alpha: Int) { fillPaint.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { fillPaint.colorFilter = colorFilter }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
