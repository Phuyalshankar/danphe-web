package org.danphe.nativepro.layout

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.danphe.nativepro.drivers.TitanAssetLoader
import java.lang.ref.WeakReference

/**
 * DolphinThemeEngine.kt
 * Danphe-Native Pro — Product-Neutral DolphinCSS 2.0 Heritage & Ambient Theme Engine
 *
 * Implements DolphinCSS MainCss/premium-bg.css + darkVariable.css + titan-opcodes.js
 * theme tokens natively without WebView, CSS files, regex, or JSON.
 */
object DolphinThemeEngine {

    enum class ThemeId {
        DEFAULT,
        DANPHE,
        LALIGURANS,
        SAGARMATHA,
        TILICHO,
        MUNAL,
        MUSTANG,
        MACHHAPUCHHRE,
        LUMBINI,
        EVEREST,
        LIGHT
    }

    data class ThemePalette(
        val id: ThemeId,
        val baseBg: Int,
        val surfaceBg: Int,
        val glowTopLeft: Int,
        val glowBottomRight: Int,
        val accent: Int,
        val glassTop: Int,
        val glassBottom: Int,
        val glassBorder: Int,
        val specularEdge: Int,
        val chromeBarBg: Int,
        val primaryText: Int,
        val mutedText: Int,
        val isLight: Boolean = false,
        val wallpaperAsset: String? = null
    )

    private val PALETTES: Map<ThemeId, ThemePalette> = mapOf(
        ThemeId.DEFAULT to ThemePalette(
            id = ThemeId.DEFAULT,
            baseBg = Color.rgb(7, 13, 25),
            surfaceBg = Color.rgb(10, 18, 32),
            glowTopLeft = Color.argb(48, 56, 189, 248),
            glowBottomRight = Color.argb(38, 99, 102, 241),
            accent = Color.rgb(245, 158, 11),
            glassTop = Color.argb(206, 26, 36, 58),
            glassBottom = Color.argb(188, 13, 20, 36),
            glassBorder = Color.argb(66, 148, 163, 184),
            specularEdge = Color.argb(64, 255, 255, 255),
            chromeBarBg = Color.rgb(9, 13, 22),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(148, 163, 184)
        ),
        ThemeId.DANPHE to ThemePalette(
            id = ThemeId.DANPHE,
            baseBg = Color.rgb(10, 9, 28),
            surfaceBg = Color.rgb(13, 11, 35),
            glowTopLeft = Color.argb(68, 139, 92, 246),
            glowBottomRight = Color.argb(52, 16, 185, 129),
            accent = Color.rgb(167, 139, 250),
            glassTop = Color.argb(202, 34, 27, 68),
            glassBottom = Color.argb(184, 18, 15, 42),
            glassBorder = Color.argb(74, 167, 139, 250),
            specularEdge = Color.argb(72, 233, 213, 255),
            chromeBarBg = Color.rgb(12, 10, 30),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(196, 181, 253)
        ),
        ThemeId.LALIGURANS to ThemePalette(
            id = ThemeId.LALIGURANS,
            baseBg = Color.rgb(20, 6, 15),
            surfaceBg = Color.rgb(27, 8, 19),
            glowTopLeft = Color.argb(72, 244, 63, 94),
            glowBottomRight = Color.argb(52, 190, 18, 60),
            accent = Color.rgb(251, 113, 133),
            glassTop = Color.argb(198, 62, 18, 40),
            glassBottom = Color.argb(182, 38, 11, 26),
            glassBorder = Color.argb(76, 251, 113, 133),
            specularEdge = Color.argb(72, 254, 205, 211),
            chromeBarBg = Color.rgb(24, 7, 18),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(253, 164, 175)
        ),
        ThemeId.SAGARMATHA to ThemePalette(
            id = ThemeId.SAGARMATHA,
            baseBg = Color.rgb(5, 16, 29),
            surfaceBg = Color.rgb(8, 21, 33),
            glowTopLeft = Color.argb(66, 56, 189, 248),
            glowBottomRight = Color.argb(56, 3, 105, 161),
            accent = Color.rgb(56, 189, 248),
            glassTop = Color.argb(200, 15, 42, 68),
            glassBottom = Color.argb(182, 9, 26, 44),
            glassBorder = Color.argb(74, 56, 189, 248),
            specularEdge = Color.argb(72, 186, 230, 253),
            chromeBarBg = Color.rgb(6, 18, 32),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(125, 211, 252)
        ),
        ThemeId.EVEREST to ThemePalette(
            id = ThemeId.EVEREST,
            baseBg = Color.rgb(7, 13, 25),
            surfaceBg = Color.argb(206, 10, 19, 34),
            glowTopLeft = Color.argb(68, 125, 211, 252),
            glowBottomRight = Color.argb(52, 56, 189, 248),
            accent = Color.rgb(125, 211, 252),
            glassTop = Color.argb(176, 16, 26, 46),
            glassBottom = Color.argb(154, 10, 17, 30),
            glassBorder = Color.argb(92, 184, 214, 240),
            specularEdge = Color.argb(90, 224, 242, 254),
            chromeBarBg = Color.rgb(8, 15, 28),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(186, 230, 253),
            wallpaperAsset = "sagarmatha.jpg"
        ),
        ThemeId.TILICHO to ThemePalette(
            id = ThemeId.TILICHO,
            baseBg = Color.rgb(4, 18, 15),
            surfaceBg = Color.rgb(7, 26, 22),
            glowTopLeft = Color.argb(64, 45, 212, 191),
            glowBottomRight = Color.argb(54, 13, 148, 136),
            accent = Color.rgb(45, 212, 191),
            glassTop = Color.argb(198, 13, 50, 44),
            glassBottom = Color.argb(182, 8, 32, 28),
            glassBorder = Color.argb(74, 45, 212, 191),
            specularEdge = Color.argb(72, 153, 246, 228),
            chromeBarBg = Color.rgb(5, 21, 18),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(94, 234, 212)
        ),
        ThemeId.MUNAL to ThemePalette(
            id = ThemeId.MUNAL,
            baseBg = Color.rgb(16, 10, 28),
            surfaceBg = Color.rgb(21, 13, 36),
            glowTopLeft = Color.argb(66, 168, 85, 247),
            glowBottomRight = Color.argb(44, 245, 158, 11),
            accent = Color.rgb(192, 132, 252),
            glassTop = Color.argb(198, 46, 26, 74),
            glassBottom = Color.argb(182, 28, 16, 48),
            glassBorder = Color.argb(74, 192, 132, 252),
            specularEdge = Color.argb(70, 243, 232, 255),
            chromeBarBg = Color.rgb(18, 11, 32),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(216, 180, 254)
        ),
        ThemeId.MUSTANG to ThemePalette(
            id = ThemeId.MUSTANG,
            baseBg = Color.rgb(21, 12, 5),
            surfaceBg = Color.rgb(28, 16, 8),
            glowTopLeft = Color.argb(64, 251, 191, 36),
            glowBottomRight = Color.argb(56, 154, 52, 18),
            accent = Color.rgb(251, 191, 36),
            glassTop = Color.argb(198, 58, 34, 15),
            glassBottom = Color.argb(182, 36, 21, 10),
            glassBorder = Color.argb(74, 251, 191, 36),
            specularEdge = Color.argb(70, 254, 243, 199),
            chromeBarBg = Color.rgb(24, 14, 6),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(252, 211, 77)
        ),
        ThemeId.MACHHAPUCHHRE to ThemePalette(
            id = ThemeId.MACHHAPUCHHRE,
            baseBg = Color.rgb(15, 23, 42),
            surfaceBg = Color.rgb(30, 41, 59),
            glowTopLeft = Color.argb(58, 226, 232, 240),
            glowBottomRight = Color.argb(48, 100, 116, 139),
            accent = Color.rgb(226, 232, 240),
            glassTop = Color.argb(202, 40, 52, 72),
            glassBottom = Color.argb(184, 22, 31, 48),
            glassBorder = Color.argb(74, 203, 213, 225),
            specularEdge = Color.argb(80, 248, 250, 252),
            chromeBarBg = Color.rgb(17, 25, 44),
            primaryText = Color.WHITE,
            mutedText = Color.rgb(203, 213, 225)
        ),
        ThemeId.LUMBINI to ThemePalette(
            id = ThemeId.LUMBINI,
            baseBg = Color.rgb(254, 252, 232),
            surfaceBg = Color.rgb(255, 255, 255),
            glowTopLeft = Color.argb(90, 253, 224, 71),
            glowBottomRight = Color.argb(60, 251, 191, 36),
            accent = Color.rgb(217, 119, 6),
            glassTop = Color.argb(232, 255, 255, 255),
            glassBottom = Color.argb(204, 254, 249, 195),
            glassBorder = Color.argb(140, 252, 211, 77),
            specularEdge = Color.argb(220, 255, 255, 255),
            chromeBarBg = Color.rgb(254, 249, 195),
            primaryText = Color.rgb(15, 23, 42),
            mutedText = Color.rgb(71, 85, 105),
            isLight = true
        ),
        ThemeId.LIGHT to ThemePalette(
            id = ThemeId.LIGHT,
            baseBg = Color.rgb(238, 242, 247),
            surfaceBg = Color.rgb(255, 255, 255),
            glowTopLeft = Color.argb(64, 56, 189, 248),
            glowBottomRight = Color.argb(52, 129, 140, 248),
            accent = Color.rgb(2, 132, 199),
            glassTop = Color.argb(236, 255, 255, 255),
            glassBottom = Color.argb(206, 241, 245, 249),
            glassBorder = Color.argb(180, 203, 213, 225),
            specularEdge = Color.argb(235, 255, 255, 255),
            chromeBarBg = Color.rgb(248, 250, 252),
            primaryText = Color.rgb(15, 23, 42),
            mutedText = Color.rgb(71, 85, 105),
            isLight = true
        )
    )

    @Volatile
    private var currentThemeId: ThemeId = ThemeId.DANPHE
    @Volatile
    private var appCtxRef: Context? = null
    @Volatile
    private var wallpaperAssetLoaded: String? = null
    @Volatile
    private var wallpaperBitmap: Bitmap? = null
    @Volatile
    private var loadingWallpaperAsset: String? = null

    private data class NeutralSurfaceEntry(
        val ref: WeakReference<View>,
        val drawable: android.graphics.drawable.GradientDrawable,
        val origBgColor: Int,
        val isDeepShade: Boolean,
        val borderWidthPx: Int,
        val origBorderColor: Int
    )

    private data class ListenerEntry(
        val ref: WeakReference<View>,
        val onTheme: () -> Unit
    )

    private val attachedRoots = mutableListOf<WeakReference<View>>()
    private val themedDrawables = mutableListOf<WeakReference<View>>()
    private val lightReadableTexts = mutableListOf<WeakReference<TextView>>()
    private val lightReadableIcons = mutableListOf<WeakReference<android.widget.ImageView>>()
    private val neutralSurfaces = mutableListOf<NeutralSurfaceEntry>()
    private val themeListeners = mutableListOf<ListenerEntry>()
    private val chromeListeners = mutableListOf<ListenerEntry>()

    fun current(): ThemePalette = PALETTES[currentThemeId] ?: PALETTES.getValue(ThemeId.DEFAULT)

    fun isLight(): Boolean = current().isLight

    fun panelBgColor(): Int {
        val pal = current()
        return if (pal.isLight) Color.argb(242, 255, 255, 255)
        else if (pal.wallpaperAsset != null && wallpaperBitmap != null) Color.argb(188, 12, 20, 36)
        else if (pal.id == ThemeId.DEFAULT) Color.rgb(15, 23, 42)
        else blendRgb(Color.rgb(15, 23, 42), pal.surfaceBg, 0.70f)
    }

    fun panelNestedBgColor(): Int {
        val pal = current()
        return if (pal.isLight) Color.rgb(241, 245, 249)
        else if (pal.id == ThemeId.DEFAULT) Color.rgb(9, 13, 22)
        else blendRgb(Color.rgb(9, 13, 22), pal.baseBg, 0.70f)
    }

    fun panelAltRowBgColor(): Int {
        val pal = current()
        return if (pal.isLight) Color.rgb(248, 250, 252)
        else blendRgb(Color.rgb(20, 30, 48), pal.surfaceBg, 0.50f)
    }

    fun panelBorderColor(): Int {
        val pal = current()
        return if (pal.isLight) Color.rgb(203, 213, 225)
        else if (pal.id == ThemeId.DEFAULT) Color.rgb(51, 65, 85)
        else pal.glassBorder
    }

    fun panelTrackColor(): Int = if (isLight()) Color.rgb(226, 232, 240) else Color.rgb(30, 41, 59)

    fun panelGridLineColor(): Int = if (isLight()) Color.argb(135, 148, 163, 184) else Color.argb(65, 148, 163, 184)

    fun textPrimaryColor(): Int = current().primaryText

    fun textSecondaryColor(): Int = if (isLight()) Color.rgb(51, 65, 85) else Color.rgb(203, 213, 225)

    fun textMutedColor(): Int = if (isLight()) Color.rgb(100, 116, 139) else Color.rgb(148, 163, 184)

    fun resetBindings() {
        themedDrawables.clear()
        lightReadableTexts.clear()
        lightReadableIcons.clear()
        neutralSurfaces.clear()
        themeListeners.clear()
    }

    fun registerRoot(view: View, fixedShell: Boolean = false) {
        if (appCtxRef == null) appCtxRef = view.context.applicationContext
        view.background = AmbientBackdropDrawable(fixedShell)
        pruneAndAdd(attachedRoots, view)
        ensureWallpaperLoaded()
    }

    private fun ensureWallpaperLoaded() {
        val asset = current().wallpaperAsset ?: return
        if (wallpaperAssetLoaded == asset && wallpaperBitmap != null) return
        if (loadingWallpaperAsset == asset) return
        val ctx = appCtxRef ?: return
        loadingWallpaperAsset = asset
        TitanAssetLoader.resolveBytesAsync(ctx, asset) { bytes ->
            loadingWallpaperAsset = null
            if (bytes != null && bytes.isNotEmpty()) {
                val bmp = decodeSampledWallpaper(bytes, 1440)
                if (bmp != null) {
                    wallpaperBitmap = bmp
                    wallpaperAssetLoaded = asset
                    refreshAttachedViews()
                }
            }
        }
    }

    private fun decodeSampledWallpaper(bytes: ByteArray, maxDim: Int): Bitmap? {
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / sample > maxDim || bounds.outHeight / sample > maxDim) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        } catch (_: Throwable) { null }
    }

    /**
     * Attaches the live DolphinCSS ambient backdrop to unstyled / dark-canvas page roots
     * and clears redundant opaque flat-slate outer shell wrappers so glass cards reveal the glow.
     */
    fun attachShellBackdrops(topRoots: List<View>, layoutBytes: ByteArray, metaList: List<ComponentMeta>) {
        if (topRoots.size != 1 || metaList.isEmpty() || layoutBytes.size < 24) return
        val h0 = ComponentHeader24.decode(layoutBytes, 0)
        val m0 = metaList[0]
        if (m0.fxMode != 0 || m0.gradDir != 0) return
        val isDarkCanvas = h0.bgColorId == 0 || (h0.bgColorId == 1 && h0.bgShade >= 200)
        if (!isDarkCanvas) return

        val root = topRoots[0]
        registerRoot(root)
        clearFlatShellWrappers(root, 0)
    }

    private fun clearFlatShellWrappers(vg: View, depth: Int) {
        if (vg !is ViewGroup || depth > 3) return
        for (i in 0 until vg.childCount) {
            val child = vg.getChildAt(i)
            if (child !is ViewGroup) continue
            val w = child.layoutParams?.width ?: 0
            val bg = child.background
            if (w == ViewGroup.LayoutParams.MATCH_PARENT && bg is android.graphics.drawable.GradientDrawable) {
                val fillCol = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                    bg.color?.defaultColor ?: Color.TRANSPARENT
                } else {
                    Color.TRANSPARENT
                }
                val r = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) bg.cornerRadius else 0f
                val isFlatDarkSlate = r <= 0.5f && fillCol != Color.TRANSPARENT &&
                    Color.alpha(fillCol) >= 240 && Color.red(fillCol) <= 35 && Color.green(fillCol) <= 45 && Color.blue(fillCol) <= 65
                if (isFlatDarkSlate) {
                    child.setBackgroundColor(Color.TRANSPARENT)
                }
            }
            clearFlatShellWrappers(child, depth + 1)
        }
    }

    fun registerThemedView(view: View) {
        pruneAndAdd(themedDrawables, view)
    }

    fun registerReadableText(tv: TextView) {
        pruneAndAdd(lightReadableTexts, tv)
        if (current().isLight) applyContrastToText(tv)
    }

    fun registerReadableIcon(iv: android.widget.ImageView) {
        pruneAndAdd(lightReadableIcons, iv)
        if (current().isLight) applyContrastToIcon(iv)
    }

    fun registerNeutralSurface(
        view: View,
        drawable: android.graphics.drawable.GradientDrawable,
        origBgColor: Int,
        isDeepShade: Boolean,
        borderWidthPx: Int,
        origBorderColor: Int
    ) {
        val it = neutralSurfaces.iterator()
        while (it.hasNext()) {
            val v = it.next().ref.get()
            if (v == null || v === view) it.remove()
        }
        val entry = NeutralSurfaceEntry(
            ref = WeakReference(view),
            drawable = drawable,
            origBgColor = origBgColor,
            isDeepShade = isDeepShade,
            borderWidthPx = borderWidthPx,
            origBorderColor = origBorderColor
        )
        neutralSurfaces.add(entry)
        applyNeutralSurfaceTheme(entry, current())
    }

    fun registerThemeListener(view: View, onTheme: () -> Unit) {
        val it = themeListeners.iterator()
        while (it.hasNext()) {
            val v = it.next().ref.get()
            if (v == null || v === view) it.remove()
        }
        themeListeners.add(ListenerEntry(WeakReference(view), onTheme))
        onTheme()
    }

    fun registerChromeListener(view: View, onTheme: () -> Unit) {
        val it = chromeListeners.iterator()
        while (it.hasNext()) {
            val v = it.next().ref.get()
            if (v == null || v === view) it.remove()
        }
        chromeListeners.add(ListenerEntry(WeakReference(view), onTheme))
        onTheme()
    }

    private fun applyNeutralSurfaceTheme(e: NeutralSurfaceEntry, pal: ThemePalette) {
        val view = e.ref.get() ?: return
        val bg = if (pal.isLight) {
            if (e.isDeepShade) Color.rgb(241, 245, 249) else Color.argb(242, 255, 255, 255)
        } else if (pal.id == ThemeId.DEFAULT) {
            e.origBgColor
        } else if (pal.wallpaperAsset != null && wallpaperBitmap != null) {
            val target = if (e.isDeepShade) Color.argb(176, 8, 14, 26) else Color.argb(176, 12, 20, 36)
            target
        } else {
            val target = if (e.isDeepShade) pal.baseBg else pal.surfaceBg
            blendRgb(e.origBgColor, target, 0.55f)
        }
        e.drawable.setColor(bg)
        if (e.borderWidthPx > 0) {
            val stroke = if (pal.isLight) Color.rgb(203, 213, 225)
            else if (pal.id == ThemeId.DEFAULT) e.origBorderColor
            else pal.glassBorder
            e.drawable.setStroke(e.borderWidthPx, stroke)
        }
        e.drawable.invalidateSelf()
        view.invalidate()
    }

    private fun blendRgb(c1: Int, c2: Int, t: Float): Int {
        val inv = 1f - t
        return Color.argb(
            Color.alpha(c1),
            (Color.red(c1) * inv + Color.red(c2) * t).toInt().coerceIn(0, 255),
            (Color.green(c1) * inv + Color.green(c2) * t).toInt().coerceIn(0, 255),
            (Color.blue(c1) * inv + Color.blue(c2) * t).toInt().coerceIn(0, 255)
        )
    }

    fun setTheme(rawName: String?): Boolean {
        val parsed = parseThemeName(rawName) ?: return false
        if (parsed == currentThemeId) return true
        currentThemeId = parsed
        ensureWallpaperLoaded()
        refreshAttachedViews()
        return true
    }

    fun parseThemeName(raw: String?): ThemeId? {
        if (raw.isNullOrBlank()) return null
        val s = raw.trim().lowercase()
        val clean = when {
            s.startsWith("theme::") -> s.substring(7)
            s.startsWith("theme:") -> s.substring(6)
            s.startsWith("bg-") -> s.substring(3)
            else -> s
        }.removeSuffix("-glass").removeSuffix("-photo")
        return when (clean) {
            "default", "dark", "obsidian" -> ThemeId.DEFAULT
            "danphe" -> ThemeId.DANPHE
            "laligurans" -> ThemeId.LALIGURANS
            "sagarmatha" -> ThemeId.SAGARMATHA
            "everest" -> ThemeId.EVEREST
            "tilicho" -> ThemeId.TILICHO
            "munal" -> ThemeId.MUNAL
            "mustang" -> ThemeId.MUSTANG
            "machhapuchhre" -> ThemeId.MACHHAPUCHHRE
            "lumbini" -> ThemeId.LUMBINI
            "light", "ice", "day" -> ThemeId.LIGHT
            else -> null
        }
    }

    fun refreshAttachedViews() {
        val p = current()
        val nsIt = neutralSurfaces.iterator()
        while (nsIt.hasNext()) {
            val e = nsIt.next()
            val v = e.ref.get()
            if (v == null) nsIt.remove() else v.post { applyNeutralSurfaceTheme(e, p) }
        }
        val lsIt = themeListeners.iterator()
        while (lsIt.hasNext()) {
            val l = lsIt.next()
            val v = l.ref.get()
            if (v == null) lsIt.remove() else v.post { l.onTheme() }
        }
        val chIt = chromeListeners.iterator()
        while (chIt.hasNext()) {
            val l = chIt.next()
            val v = l.ref.get()
            if (v == null) chIt.remove() else v.post { l.onTheme() }
        }
        pruneAndEach(attachedRoots) { v ->
            v.post {
                v.background?.invalidateSelf()
                v.invalidate()
            }
        }
        pruneAndEach(themedDrawables) { v ->
            v.post {
                v.background?.invalidateSelf()
                v.invalidate()
            }
        }
        pruneAndEach(lightReadableTexts) { tv ->
            tv.post {
                applyContrastToText(tv, p)
            }
        }
        pruneAndEach(lightReadableIcons) { iv ->
            iv.post {
                applyContrastToIcon(iv, p)
            }
        }
    }

    private fun hasDarkSurfaceAncestor(view: View): Boolean {
        var cur: Any? = view
        for (step in 0..8) {
            val v = cur as? View ?: break
            val bg = v.background
            if (bg is AmbientBackdropDrawable) break
            if (bg is DolphinCssDrawable) {
                return bg.isDarkOpaqueSurface
            }
            if (bg is android.graphics.drawable.GradientDrawable &&
                android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                val col = bg.color?.defaultColor ?: Color.TRANSPARENT
                if (col != Color.TRANSPARENT && Color.alpha(col) >= 180) {
                    val lum = (0.299 * Color.red(col) + 0.587 * Color.green(col) + 0.114 * Color.blue(col)) / 255.0
                    return lum < 0.65
                }
            }
            cur = v.parent
        }
        return false
    }

    private fun applyContrastToText(tv: TextView, p: ThemePalette = current()) {
        val cur = tv.currentTextColor
        val origTag = tv.getTag(TAG_ORIG_COLOR) as? Int
        if (origTag == null) tv.setTag(TAG_ORIG_COLOR, cur)
        if (p.isLight && !hasDarkSurfaceAncestor(tv)) {
            val lum = (0.299 * Color.red(cur) + 0.587 * Color.green(cur) + 0.114 * Color.blue(cur)) / 255.0
            if (lum > 0.72) {
                tv.setTextColor(p.primaryText)
            } else if (lum > 0.52) {
                tv.setTextColor(p.mutedText)
            }
            if (tv is android.widget.EditText) {
                tv.setHintTextColor(textMutedColor())
                tv.setTextColor(p.primaryText)
            }
        } else if (origTag != null) {
            tv.setTextColor(origTag)
            if (tv is android.widget.EditText) {
                tv.setHintTextColor(Color.rgb(148, 163, 184))
            }
        }
        val iconFilter = if (p.isLight && !hasDarkSurfaceAncestor(tv)) {
            android.graphics.PorterDuffColorFilter(p.primaryText, android.graphics.PorterDuff.Mode.SRC_IN)
        } else null
        for (cd in tv.compoundDrawables) {
            if (cd != null) {
                cd.colorFilter = iconFilter
                cd.invalidateSelf()
            }
        }
    }

    private fun applyContrastToIcon(iv: android.widget.ImageView, p: ThemePalette = current()) {
        if (p.isLight && !hasDarkSurfaceAncestor(iv)) {
            iv.setColorFilter(p.primaryText, android.graphics.PorterDuff.Mode.SRC_IN)
        } else {
            iv.clearColorFilter()
        }
    }

    private const val TAG_ORIG_COLOR = 0x7F0A0091

    private fun <T> pruneAndAdd(list: MutableList<WeakReference<T>>, item: T) {
        val it = list.iterator()
        while (it.hasNext()) {
            val existing = it.next().get()
            if (existing == null || existing === item) it.remove()
        }
        list.add(WeakReference(item))
    }

    private inline fun <T> pruneAndEach(list: MutableList<WeakReference<T>>, block: (T) -> Unit) {
        val it = list.iterator()
        while (it.hasNext()) {
            val item = it.next().get()
            if (item == null) it.remove() else block(item)
        }
    }

    /**
     * Paints the DolphinCSS ambient backdrop: optional centered-crop wallpaper photo +
     * atmospheric scrim + solid base + soft corner RadialGradients.
     */
    private class AmbientBackdropDrawable(private val fixedShell: Boolean = false) : Drawable() {
        private val basePaint = Paint()
        private val bmpPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        private val scrimPaint = Paint()
        private val tlPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val brPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val rainbowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val srcRect = Rect()
        private val dstRect = RectF()
        private var cachedTheme: ThemeId? = null
        private var cachedBmp: Bitmap? = null
        private var cachedW = -1
        private var cachedH = -1

        override fun draw(canvas: Canvas) {
            val b = bounds
            val w = b.width()
            val h = b.height()
            if (w <= 0 || h <= 0) return

            val pal = current()
            val bmp = if (pal.wallpaperAsset != null && wallpaperAssetLoaded == pal.wallpaperAsset) wallpaperBitmap else null
            // Scrollable inner page root stays transparent so fixedShell's Everest wallpaper stays pinned
            if (!fixedShell && bmp != null) return

            if (cachedTheme != pal.id || cachedBmp !== bmp || cachedW != w || cachedH != h) {
                cachedTheme = pal.id
                cachedBmp = bmp
                cachedW = w
                cachedH = h
                basePaint.color = pal.baseBg

                if (bmp != null && bmp.width > 0 && bmp.height > 0) {
                    val viewAspect = w.toFloat() / h.toFloat()
                    val bmpAspect = bmp.width.toFloat() / bmp.height.toFloat()
                    if (bmpAspect > viewAspect) {
                        val cropW = (bmp.height * viewAspect).toInt().coerceIn(1, bmp.width)
                        val x0 = (bmp.width - cropW) / 2
                        srcRect.set(x0, 0, x0 + cropW, bmp.height)
                    } else {
                        val cropH = (bmp.width / viewAspect).toInt().coerceIn(1, bmp.height)
                        val y0 = (bmp.height - cropH) / 3
                        srcRect.set(0, y0, bmp.width, y0 + cropH)
                    }
                    dstRect.set(b.left.toFloat(), b.top.toFloat(), b.right.toFloat(), b.bottom.toFloat())
                    scrimPaint.shader = LinearGradient(
                        0f, 0f, 0f, h.toFloat(),
                        Color.argb(122, 6, 11, 22),
                        Color.argb(182, 6, 11, 22),
                        Shader.TileMode.CLAMP
                    )
                } else {
                    scrimPaint.shader = null
                }

                val r1 = (Math.max(w, h) * 0.72f).coerceAtLeast(120f)
                tlPaint.shader = RadialGradient(
                    w * 0.12f, h * 0.04f, r1,
                    intArrayOf(pal.glowTopLeft, Color.TRANSPARENT),
                    floatArrayOf(0f, 1f),
                    Shader.TileMode.CLAMP
                )
                val r2 = (Math.max(w, h) * 0.65f).coerceAtLeast(100f)
                brPaint.shader = RadialGradient(
                    w * 0.96f, h * 0.92f, r2,
                    intArrayOf(pal.glowBottomRight, Color.TRANSPARENT),
                    floatArrayOf(0f, 1f),
                    Shader.TileMode.CLAMP
                )
                if (pal.id == ThemeId.DANPHE) {
                    rainbowPaint.shader = LinearGradient(
                        0f, 0f, w.toFloat(), h.toFloat(),
                        intArrayOf(
                            Color.argb(26, 16, 185, 129),
                            Color.argb(24, 59, 130, 246),
                            Color.argb(26, 139, 92, 246),
                            Color.argb(20, 249, 115, 22)
                        ),
                        null,
                        Shader.TileMode.CLAMP
                    )
                } else {
                    rainbowPaint.shader = null
                }
            }

            if (bmp != null) {
                canvas.drawBitmap(bmp, srcRect, dstRect, bmpPaint)
                canvas.drawRect(b, scrimPaint)
            } else {
                canvas.drawRect(b, basePaint)
                if (rainbowPaint.shader != null) canvas.drawRect(b, rainbowPaint)
            }
            canvas.drawRect(b, tlPaint)
            canvas.drawRect(b, brPaint)
        }

        override fun setAlpha(alpha: Int) {
            basePaint.alpha = alpha
            tlPaint.alpha = alpha
            brPaint.alpha = alpha
        }

        override fun setColorFilter(colorFilter: ColorFilter?) {
            basePaint.colorFilter = colorFilter
            tlPaint.colorFilter = colorFilter
            brPaint.colorFilter = colorFilter
        }

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = PixelFormat.OPAQUE
    }
}
