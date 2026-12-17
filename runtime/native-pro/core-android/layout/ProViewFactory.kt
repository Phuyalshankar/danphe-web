package org.danphe.nativepro.layout

import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.StateListAnimator
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanHotpatchReceiver

/**
 * ProViewFactory.kt
 * Danphe-Native Pro
 *
 * 100% Binary Layout & View Factory.
 * Direct-mapped 24-byte header to Native Android Views.
 * ZERO STRING POOL: No string parsing for width, height, padding, or margins.
 * Kept strictly under 180 lines.
 */
class ProViewFactory(private val context: Context) {

    val density = context.resources.displayMetrics.density

    fun dp(dpValue: Int): Int = (dpValue * density).toInt()

    /**
     * Attach instant ACTION_DOWN visual touch feedback (RippleDrawable + 0.96x press scale)
     * without interfering with ScrollView or OnClickListeners.
     */
    fun applyTouchFeedback(view: View, cornerRadiusDp: Int = 12) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && view.foreground == null) {
            val mask = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                setColor(Color.WHITE)
                cornerRadius = dp(if (cornerRadiusDp > 0) cornerRadiusDp else 12).toFloat()
            }
            view.foreground = RippleDrawable(
                ColorStateList.valueOf(0x5538BDF8),
                null,
                mask
            )
        }
        if (view.stateListAnimator == null) {
            val downSet = AnimatorSet().apply {
                playTogether(
                    ObjectAnimator.ofFloat(view, View.SCALE_X, 0.96f),
                    ObjectAnimator.ofFloat(view, View.SCALE_Y, 0.96f),
                    ObjectAnimator.ofFloat(view, View.ALPHA, 0.84f)
                )
                duration = 70L
            }
            val upSet = AnimatorSet().apply {
                playTogether(
                    ObjectAnimator.ofFloat(view, View.SCALE_X, 1f),
                    ObjectAnimator.ofFloat(view, View.SCALE_Y, 1f),
                    ObjectAnimator.ofFloat(view, View.ALPHA, 1f)
                )
                duration = 110L
            }
            view.stateListAnimator = StateListAnimator().apply {
                addState(intArrayOf(android.R.attr.state_pressed), downSet)
                addState(intArrayOf(), upSet)
            }
        }
    }

    /**
     * Create an Android View directly from a 24-byte ComponentHeader24 binary struct.
     */
    fun createView(header: ComponentHeader24, gridCols: Int = 0): View {
        val view: View = HtmlTagMatcher.createViewForOpcode(context, header.opcode, header.dir, gridCols, header.wrap)

        applyGeometryToExisting(view, header)
        applyStylingToExisting(view, header)
        if (header.opcode == 0x20) {
            applyTouchFeedback(view, header.radius)
        }
        bindRegister(view, header)

        if (header.regAddress > 0) {
            TitanHotpatchReceiver.registerView(header.regAddress, view)
        }

        return view
    }

    /**
     * Apply exact width, height, padding, margins, flex (weight), and gravity directly from binary integers.
     */
    fun applyGeometryToExisting(view: View, header: ComponentHeader24) {
        val w = when (header.width) {
            ComponentHeader24.MATCH_PARENT -> ViewGroup.LayoutParams.MATCH_PARENT
            ComponentHeader24.WRAP_CONTENT -> ViewGroup.LayoutParams.WRAP_CONTENT
            else -> dp(header.width)
        }

        val h = when (header.height) {
            ComponentHeader24.MATCH_PARENT -> ViewGroup.LayoutParams.MATCH_PARENT
            ComponentHeader24.WRAP_CONTENT -> ViewGroup.LayoutParams.WRAP_CONTENT
            else -> dp(header.height)
        }

        if (view is FlexWrapLayout) {
            view.itemGapPx = dp(header.gap)
            view.justifyMode = header.gravity
        }
        val params = (view.layoutParams as? LinearLayout.LayoutParams)
            ?: LinearLayout.LayoutParams(w, h)

        params.width = w
        params.height = h
        if (header.flex > 0) {
            params.weight = header.flex.toFloat()
        }
        if (header.gravity > 0) {
            val g = when (header.gravity) {
                1 -> Gravity.CENTER_HORIZONTAL
                2 -> Gravity.CENTER_VERTICAL
                3 -> Gravity.CENTER
                4 -> Gravity.END
                5 -> Gravity.BOTTOM
                6 -> Gravity.START
                7, 8 -> Gravity.CENTER
                9, 10, 11 -> Gravity.CENTER_VERTICAL
                else -> Gravity.NO_GRAVITY
            }
            params.gravity = g
            if (view is LinearLayout) {
                view.gravity = if (header.opcode == 0x20 && (g == Gravity.CENTER_HORIZONTAL || g == Gravity.CENTER_VERTICAL)) Gravity.CENTER else g
            }
        }
        val autoLeft = header.marginLeft == 127
        val autoRight = header.marginRight == 127
        val ml = if (autoLeft) 0 else dp(header.marginLeft)
        val mr = if (autoRight) 0 else dp(header.marginRight)
        if (autoLeft && autoRight && header.gravity == 0) {
            params.gravity = Gravity.CENTER_HORIZONTAL
        }
        params.setMargins(ml, dp(header.marginTop), mr, dp(header.marginBottom))
        view.layoutParams = params

        view.setPadding(
            dp(header.paddingLeft),
            dp(header.paddingTop),
            dp(header.paddingRight),
            dp(header.paddingBottom)
        )
        // Compact buttons with explicit small vertical padding (e.g. style={{ padding: '6px 10px' }}) keep slim web height
        if (header.opcode == 0x20 && header.height == ComponentHeader24.WRAP_CONTENT && header.paddingTop in 1..7) {
            view.minimumHeight = dp(26)
            view.minimumWidth = dp(26)
        }
    }

    /**
     * Apply background color, corner radius, borders, elevation, and opacity directly from binary struct.
     */
    fun applyStylingToExisting(view: View, header: ComponentHeader24) {
        val widthCode = (header.border shr 5) and 0x07
        val borderWidth = when (widthCode) {
            1 -> 1
            2 -> 2
            3 -> 4
            4 -> 8
            else -> 0
        }
        val borderColorId = header.border and 0x1F

        if (header.bgColorId > 0 || header.radius > 0 || borderWidth > 0) {
            val bgCol = if (header.bgColorId > 0) resolvePaletteColor(header.bgColorId, header.bgShade) else Color.TRANSPARENT
            val strokeCol = if (borderColorId > 0) resolvePaletteColor(borderColorId, 128) else Color.BLACK
            val drawable = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                if (header.bgColorId > 0) {
                    setColor(bgCol)
                }
                if (header.radius > 0) {
                    cornerRadius = dp(header.radius).toFloat()
                }
                if (borderWidth > 0) {
                    setStroke(dp(borderWidth), strokeCol)
                }
            }
            view.background = drawable
            if (header.bgColorId in 1..4 && header.bgShade >= 170) {
                DolphinThemeEngine.registerNeutralSurface(
                    view = view,
                    drawable = drawable,
                    origBgColor = bgCol,
                    isDeepShade = header.bgShade >= 216,
                    borderWidthPx = if (borderWidth > 0) dp(borderWidth) else 0,
                    origBorderColor = strokeCol
                )
            }
        }

        // Flags byte 15: Opacity (bits 7..4) | Elevation (bits 3..0)
        val lowFlags = header.flags and 0xFF
        val opacityNibble = (lowFlags shr 4) and 0x0F
        val elevNibble = lowFlags and 0x0F

        if (opacityNibble < 15) {
            view.alpha = opacityNibble / 15.0f
        }
        if (elevNibble > 0) {
            view.elevation = dp(elevNibble).toFloat()
        }
    }

    /**
     * Apply 100% Tailwind Linear Gradients and Native Keyframe Animations.
     */
    fun applyGradientAndAnimation(
        view: View,
        header: ComponentHeader24,
        gradDir: Int,
        fromColorId: Int,
        fromShade: Int,
        toColorId: Int,
        toShade: Int,
        animType: Int,
        durationMs: Int = 0,
        fxMode: Int = 0
    ) {
        val widthCode = (header.border shr 5) and 0x07
        val borderWidth = when (widthCode) {
            1 -> 1
            2 -> 2
            3 -> 4
            4 -> 8
            else -> 0
        }
        val borderColorId = header.border and 0x1F

        // 1. DolphinCSS FX Surface / Glass / Glow / Gradient
        if (fxMode > 0) {
            val baseColor = if (header.bgColorId > 0) resolvePaletteColor(header.bgColorId, header.bgShade) else Color.TRANSPARENT
            val borderCol = if (borderColorId > 0) resolvePaletteColor(borderColorId, 128) else Color.TRANSPARENT
            val fromCol = if (fromColorId > 0) resolvePaletteColor(fromColorId, fromShade) else Color.TRANSPARENT
            val toCol = if (toColorId > 0) resolvePaletteColor(toColorId, toShade) else Color.TRANSPARENT
            val lowFlags = header.flags and 0xFF
            val elevNibble = lowFlags and 0x0F
            val radiusDp = if (header.radius > 0) header.radius else 12
            view.background = DolphinCssDrawable(
                fxMode = fxMode,
                radiusPx = dp(radiusDp).toFloat(),
                borderWidthPx = if (borderWidth > 0) dp(borderWidth).toFloat() else 0f,
                baseColor = baseColor,
                borderColor = borderCol,
                gradDir = gradDir,
                gradFromColor = fromCol,
                gradToColor = toCol,
                hasGlow = elevNibble >= 12 || fxMode == DolphinCssDrawable.FX_GLOW || fxMode == DolphinCssDrawable.FX_NEON || fxMode == DolphinCssDrawable.FX_FLARE,
                density = density
            )
            // Disable dark hardware box-shadow on translucent DolphinCSS glass surfaces
            if (fxMode == DolphinCssDrawable.FX_GLASS || fxMode == DolphinCssDrawable.FX_CRYSTAL ||
                fxMode == DolphinCssDrawable.FX_AURORA || fxMode == DolphinCssDrawable.FX_FLOAT ||
                fxMode == DolphinCssDrawable.FX_KPI) {
                view.elevation = 0f
            }
            DolphinThemeEngine.registerThemedView(view)
        } else if (gradDir > 0 && fromColorId > 0 && toColorId > 0) {
            val fromColor = resolvePaletteColor(fromColorId, fromShade)
            val toColor = resolvePaletteColor(toColorId, toShade)
            val orientation = when (gradDir) {
                1 -> GradientDrawable.Orientation.LEFT_RIGHT
                2 -> GradientDrawable.Orientation.RIGHT_LEFT
                3 -> GradientDrawable.Orientation.TOP_BOTTOM
                4 -> GradientDrawable.Orientation.BOTTOM_TOP
                5 -> GradientDrawable.Orientation.TL_BR
                6 -> GradientDrawable.Orientation.TR_BL
                7 -> GradientDrawable.Orientation.BL_TR
                8 -> GradientDrawable.Orientation.BR_TL
                else -> GradientDrawable.Orientation.LEFT_RIGHT
            }
            val drawable = GradientDrawable(orientation, intArrayOf(fromColor, toColor)).apply {
                shape = GradientDrawable.RECTANGLE
                if (header.radius > 0) cornerRadius = dp(header.radius).toFloat()
                if (borderWidth > 0) {
                    val strokeColor = if (borderColorId > 0) resolvePaletteColor(borderColorId, 128) else Color.BLACK
                    setStroke(dp(borderWidth), strokeColor)
                }
            }
            view.background = drawable
        }

        // 2. Continuous & Entry 120 FPS Native Keyframe Animations (Bank11_Effects 1..11 + durationMs)
        if (animType > 0) {
            org.danphe.nativepro.ui.AnimationBinder.apply(
                view = view,
                animType = animType,
                durationMs = durationMs,
                dpScale = density
            )
        }
    }

    /**
     * Bind 16-bit register coordinate for dynamic clicks and live data streaming.
     */
    private fun bindRegister(view: View, header: ComponentHeader24) {
        if (header.regAddress == 0) return
        org.danphe.nativepro.ui.AnimationBinder.registerTarget(header.regAddress, view)

        if (view is TextView) {
            TitanBus.rx(header.regAddress, 0) { value ->
                view.post {
                    view.text = when (header.regAddress) {
                        0x4401 -> "$value%"
                        0x0121, 0x0122 -> {
                            val fVal = value / 1000.0f
                            String.format("%.2f", fVal)
                        }
                        else -> value.toString()
                    }
                }
            }
        }
    }

    fun resolvePaletteColor(colorId: Int, shade: Int): Int {
        val baseColor = when (colorId) {
            0 -> Color.TRANSPARENT
            1 -> Color.rgb(100, 116, 139) // slate
            2 -> Color.rgb(107, 114, 128) // gray
            3 -> Color.rgb(113, 113, 122) // zinc
            4 -> Color.rgb(115, 115, 115) // neutral
            5 -> Color.rgb(120, 113, 108) // stone
            6 -> Color.rgb(239, 68, 68)   // red
            7 -> Color.rgb(249, 115, 22)  // orange
            8 -> Color.rgb(245, 158, 11)  // amber
            9 -> Color.rgb(234, 179, 8)   // yellow
            10 -> Color.rgb(132, 204, 22) // lime
            11 -> Color.rgb(34, 197, 94)  // green
            12 -> Color.rgb(16, 185, 129) // emerald
            13 -> Color.rgb(20, 184, 166) // teal
            14 -> Color.rgb(6, 182, 212)  // cyan
            15 -> Color.rgb(14, 165, 233) // sky
            16 -> Color.rgb(59, 130, 246) // blue
            17 -> Color.rgb(99, 102, 241) // indigo
            18 -> Color.rgb(139, 92, 246) // violet
            19 -> Color.rgb(168, 85, 247) // purple
            20 -> Color.rgb(217, 70, 239) // fuchsia
            21 -> Color.rgb(236, 72, 153) // pink
            22 -> Color.rgb(244, 63, 94)  // rose
            23 -> Color.BLACK             // black / dark
            24 -> Color.WHITE             // white
            else -> Color.TRANSPARENT
        }

        if (colorId == 0 || shade == 0) return baseColor
        if (colorId == 23) {
            if (shade == 230 || shade <= 128) return Color.BLACK
            val alpha = ((255 - shade) * 255 / 127).coerceIn(12, 255)
            return Color.argb(alpha, 0, 0, 0)
        }
        if (colorId == 24) {
            if (shade <= 128) return Color.WHITE
            val alpha = ((255 - shade) * 255 / 127).coerceIn(12, 255)
            return Color.argb(alpha, 255, 255, 255)
        }
        if (shade == 128) return baseColor

        // Continuous analog shade blend (0..255 scale, 128 = 500 base)
        return if (shade > 128) {
            val factor = (shade - 128) / 127f
            blendColors(baseColor, Color.BLACK, factor)
        } else {
            val factor = (128 - shade) / 128f
            blendColors(baseColor, Color.WHITE, factor)
        }
    }

    private fun blendColors(from: Int, to: Int, ratio: Float): Int {
        val clampedRatio = Math.max(0f, Math.min(1f, ratio))
        val inverse = 1f - clampedRatio
        val a = (Color.alpha(from) * inverse + Color.alpha(to) * clampedRatio).toInt()
        val r = (Color.red(from) * inverse + Color.red(to) * clampedRatio).toInt()
        val g = (Color.green(from) * inverse + Color.green(to) * clampedRatio).toInt()
        val b = (Color.blue(from) * inverse + Color.blue(to) * clampedRatio).toInt()
        return Color.argb(a, r, g, b)
    }

    /**
     * Grid container child (grid-cols-N): one equal-weight column, rows auto-wrap.
     */
    fun applyGridChildLayout(
        view: View,
        grid: android.widget.GridLayout,
        meta: ComponentMeta?,
        header: ComponentHeader24? = null,
        parentHeader: ComponentHeader24? = null
    ) {
        val glp = android.widget.GridLayout.LayoutParams()
        glp.width = 0
        glp.height = ViewGroup.LayoutParams.WRAP_CONTENT
        glp.columnSpec = android.widget.GridLayout.spec(android.widget.GridLayout.UNDEFINED, 1f)
        glp.rowSpec = android.widget.GridLayout.spec(android.widget.GridLayout.UNDEFINED)
        val halfGap = if (parentHeader != null && parentHeader.gap > 0) dp(parentHeader.gap) / 2 else 0
        val mLeft = if (meta != null && meta.left != -9999) dp(meta.left) else Math.max(halfGap, if (header != null) dp(header.marginLeft) else 0)
        val mTop = if (meta != null && meta.top != -9999) dp(meta.top) else Math.max(halfGap, if (header != null) dp(header.marginTop) else 0)
        val mRight = Math.max(halfGap, if (header != null) dp(header.marginRight) else 0)
        val mBottom = Math.max(halfGap, if (header != null) dp(header.marginBottom) else 0)
        glp.setMargins(mLeft, mTop, mRight, mBottom)
        view.layoutParams = glp
    }

    /**
     * Resolve grid column count from meta byte 40 or `list:grid:N` action. 0 = not a grid.
     */
    fun resolveGridCols(meta: ComponentMeta?): Int {
        if (meta == null) return 0
        if (meta.action.startsWith("list:grid:")) {
            val n = meta.action.substring(10).trim().toIntOrNull() ?: 0
            if (n in 2..12) return n
        }
        return if (meta.gridCols in 2..12) meta.gridCols else 0
    }

    /**
     * Apply meta-driven transform & typography (v0x0301)
     * Scale, rotate, letterSpacing, lineHeight, maxWidth
     */
    fun applyMetaTransforms(view: View, meta: ComponentMeta?, header: ComponentHeader24? = null) {
        if (meta == null) return

        // Border style (byte 41: low nibble 0=solid,1=dashed,2=dotted; high nibble sideMask 1=T,2=R,4=B,8=L)
        if (meta.borderStyle > 0 && header != null) {
            val lineStyle = meta.borderStyle and 0x0F
            val sideMask = (meta.borderStyle shr 4) and 0x0F
            val widthCode = (header.border shr 5) and 0x07
            val borderWidth = when (widthCode) { 1 -> 1; 2 -> 2; 3 -> 4; 4 -> 8; else -> 0 }
            val borderColorId = header.border and 0x1F
            if (borderWidth > 0) {
                val strokeColor = if (borderColorId > 0) resolvePaletteColor(borderColorId, 128) else Color.BLACK
                if (sideMask in 1..14) {
                    val existing = view.background
                    if (existing is GradientDrawable) existing.setStroke(0, Color.TRANSPARENT)
                    val fillGd: android.graphics.drawable.Drawable? = existing ?: if (header.bgColorId > 0 || header.radius > 0) {
                        GradientDrawable().apply {
                            shape = GradientDrawable.RECTANGLE
                            if (header.bgColorId > 0) setColor(resolvePaletteColor(header.bgColorId, header.bgShade))
                            if (header.radius > 0) cornerRadius = dp(header.radius).toFloat()
                        }
                    } else null
                    view.background = DirectionalBorderDrawable(
                        fillDrawable = fillGd,
                        strokeWidthPx = dp(borderWidth).toFloat(),
                        strokeColor = strokeColor,
                        sideMask = sideMask,
                        lineStyle = lineStyle,
                        dpScale = density
                    )
                } else if (lineStyle > 0) {
                    val bg = view.background
                    if (bg is GradientDrawable) {
                        val dashW = if (lineStyle == 1) dp(6).toFloat() else dp(2).toFloat()
                        val dashG = dp(4).toFloat()
                        bg.setStroke(dp(borderWidth), strokeColor, dashW, dashG)
                    }
                }
            }
        }
        
        // Scale (fixed-point ×1000)
        if (meta.scaleFixed != 1000) {
            val scale = meta.scaleFixed / 1000f
            view.scaleX = scale
            view.scaleY = scale
        }
        
        // Rotate (degrees)
        if (meta.rotateDeg != 0) {
            view.rotation = meta.rotateDeg.toFloat()
        }
        
        // Max-width constraint
        if (meta.maxWidthDp > 0 && meta.maxWidthDp != 0xFFFF && view is TextView) {
            view.maxWidth = dp(meta.maxWidthDp)
        }
        
        // Letter spacing & line height (TextView only)
        if (view is TextView) {
            if (meta.letterSpacingFixed != 0) {
                view.letterSpacing = meta.letterSpacingFixed / 100f
            }
            if (meta.lineHeightFixed > 0) {
                view.setLineSpacing(0f, meta.lineHeightFixed / 100f)
            }
        }
    }

    /**
     * Safely attach child view to parent, wrapping multiple children of
     * ScrollView / NestedScrollView / HorizontalScrollView in a single LinearLayout.
     */
    fun addChildToParent(parentView: ViewGroup, child: View, parentHeader: ComponentHeader24?) {
        if (parentView is androidx.core.widget.NestedScrollView ||
            parentView is android.widget.ScrollView ||
            parentView is android.widget.HorizontalScrollView) {
            val inner: LinearLayout = if (parentView.childCount > 0 && parentView.getChildAt(0) is LinearLayout) {
                parentView.getChildAt(0) as LinearLayout
            } else {
                LinearLayout(context).apply {
                    orientation = if (parentView is android.widget.HorizontalScrollView) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
                    // Horizontal strips (tab bars) without w-full must wrap their
                    // content width so the HorizontalScrollView can actually scroll;
                    // MATCH_PARENT here clipped overflowing tabs permanently.
                    val innerWidth = if (parentView is android.widget.HorizontalScrollView &&
                        parentHeader != null && parentHeader.width != ComponentHeader24.MATCH_PARENT) {
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    } else {
                        ViewGroup.LayoutParams.MATCH_PARENT
                    }
                    layoutParams = ViewGroup.LayoutParams(
                        innerWidth,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                    parentView.addView(this)
                }
            }
            if (parentHeader != null && parentHeader.gap > 0 && inner.childCount > 0) {
                val lp = (child.layoutParams as? LinearLayout.LayoutParams) ?: LinearLayout.LayoutParams(child.layoutParams)
                if (inner.orientation == LinearLayout.HORIZONTAL) lp.leftMargin = Math.max(lp.leftMargin, dp(parentHeader.gap))
                else lp.topMargin = Math.max(lp.topMargin, dp(parentHeader.gap))
                child.layoutParams = lp
            }
            inner.addView(child)
        } else {
            parentView.addView(child)
        }
    }

    private class DirectionalBorderDrawable(
        private val fillDrawable: android.graphics.drawable.Drawable?,
        private val strokeWidthPx: Float,
        strokeColor: Int,
        private val sideMask: Int,
        lineStyle: Int,
        dpScale: Float
    ) : android.graphics.drawable.Drawable() {
        private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            color = strokeColor
            style = android.graphics.Paint.Style.STROKE
            strokeWidth = strokeWidthPx
            if (lineStyle == 1) {
                pathEffect = android.graphics.DashPathEffect(floatArrayOf(6f * dpScale, 4f * dpScale), 0f)
            } else if (lineStyle == 2) {
                pathEffect = android.graphics.DashPathEffect(floatArrayOf(2f * dpScale, 4f * dpScale), 0f)
            }
        }

        override fun draw(canvas: android.graphics.Canvas) {
            fillDrawable?.let {
                it.bounds = bounds
                it.draw(canvas)
            }
            val r = bounds
            val half = strokeWidthPx * 0.5f
            if ((sideMask and 1) != 0) canvas.drawLine(r.left.toFloat(), r.top + half, r.right.toFloat(), r.top + half, paint)
            if ((sideMask and 2) != 0) canvas.drawLine(r.right - half, r.top.toFloat(), r.right - half, r.bottom.toFloat(), paint)
            if ((sideMask and 4) != 0) canvas.drawLine(r.left.toFloat(), r.bottom - half, r.right.toFloat(), r.bottom - half, paint)
            if ((sideMask and 8) != 0) canvas.drawLine(r.left + half, r.top.toFloat(), r.left + half, r.bottom.toFloat(), paint)
        }

        override fun setAlpha(alpha: Int) {
            fillDrawable?.alpha = alpha
            paint.alpha = alpha
        }

        override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) {
            fillDrawable?.colorFilter = colorFilter
            paint.colorFilter = colorFilter
        }

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = android.graphics.PixelFormat.TRANSLUCENT
    }
}
