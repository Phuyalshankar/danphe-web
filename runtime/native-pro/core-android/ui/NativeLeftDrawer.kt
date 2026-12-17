package org.danphe.nativepro.ui

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.os.PanelKioskController
import java.lang.ref.WeakReference
import kotlin.math.abs

/**
 * NativeLeftDrawer.kt
 * 100% Generic, Zero-Hardcode Native Slide-Out SideDrawer (hosts <aside> 0x1E & drawer.left 0x0563).
 * - Smooth 60-120 FPS translationX drawer + dark scrim
 * - Swipe left inside drawer, tap scrim, switch route, or press Back to close
 * - Sleek bottom-start "Menu" trigger pill attached automatically when drawer content is bound
 */
object NativeLeftDrawer {

    private var scrimRef: WeakReference<View>? = null
    private var panelRef: WeakReference<LeftDragHost>? = null
    private var slotContainerRef: WeakReference<LinearLayout>? = null
    private var triggerPillRef: WeakReference<TextView>? = null
    private var boundViewRef: WeakReference<View>? = null
    private var drawerWidthPx: Int = 0
    private var boundReg: Int = 0
    private var boundSlot: Int = 0
    var isOpen: Boolean = false
        private set

    fun attach(activity: Activity) {
        isOpen = false
        boundReg = 0
        boundSlot = 0
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        val screenW = activity.resources.displayMetrics.widthPixels
        drawerWidthPx = (screenW * 0.90f).toInt().coerceIn(dp(activity, 280), dp(activity, 420))

        val scrim = View(activity).apply {
            setBackgroundColor(0x66000000)
            visibility = View.GONE
            isClickable = false
            alpha = 0f
            setOnClickListener { close() }
        }
        contentRoot.addView(scrim, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))

        val panel = LeftDragHost(activity).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            isClickable = true
            translationX = -drawerWidthPx.toFloat()
            elevation = dp(activity, 16).toFloat()
            val panelBg = GradientDrawable().apply {
                setColor(0xF50B1120.toInt())
                val r = dp(activity, 18).toFloat()
                cornerRadii = floatArrayOf(0f, 0f, r, r, r, r, 0f, 0f)
                setStroke(dp(activity, 1), 0xFF334155.toInt())
            }
            background = panelBg
            org.danphe.nativepro.layout.DolphinThemeEngine.registerChromeListener(this) {
                val pal = org.danphe.nativepro.layout.DolphinThemeEngine.current()
                val fill = if (pal.isLight) Color.argb(248, 248, 250, 252) else Color.argb(245, Color.red(pal.baseBg), Color.green(pal.baseBg), Color.blue(pal.baseBg))
                val stroke = if (pal.isLight) Color.rgb(203, 213, 225) else pal.glassBorder
                panelBg.setColor(fill)
                panelBg.setStroke(dp(activity, 1), stroke)
                panelBg.invalidateSelf()
            }
        }

        val scroll = ScrollView(activity).apply {
            isFillViewport = true
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        val slotContainer = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setPadding(dp(activity, 4), dp(activity, 8), dp(activity, 4), dp(activity, 16))
        }
        scroll.addView(slotContainer)
        panel.addView(scroll, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.MATCH_PARENT
        ))

        val panelLp = FrameLayout.LayoutParams(
            drawerWidthPx,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.START
        ).apply {
            topMargin = dp(activity, 4)
            bottomMargin = dp(activity, 4)
        }
        contentRoot.addView(panel, panelLp)

        val pill = TextView(activity).apply {
            tag = "danphe_menu_drawer_pill"
            text = "≡ Menu"
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            visibility = View.GONE
            alpha = 0.88f
            setPadding(dp(activity, 14), dp(activity, 9), dp(activity, 14), dp(activity, 9))
            minimumHeight = dp(activity, 40)
            background = GradientDrawable().apply {
                setColor(0xD80F172A.toInt())
                cornerRadius = dp(activity, 16).toFloat()
                setStroke(dp(activity, 1), 0xFF38BDF8.toInt())
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                val mask = GradientDrawable().apply {
                    setColor(Color.WHITE)
                    cornerRadius = dp(activity, 16).toFloat()
                }
                foreground = android.graphics.drawable.RippleDrawable(
                    android.content.res.ColorStateList.valueOf(0x5538BDF8), null, mask
                )
            }
            setOnClickListener { toggle() }
        }
        val pillLp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM or Gravity.START
        ).apply {
            leftMargin = dp(activity, 12)
            bottomMargin = dp(activity, 14)
        }
        if (!PanelKioskController.isBootEnabled(activity)) {
            contentRoot.addView(pill, pillLp)
        }

        scrimRef = WeakReference(scrim)
        panelRef = WeakReference(panel)
        slotContainerRef = WeakReference(slotContainer)
        triggerPillRef = WeakReference(pill)
    }

    fun bindContentView(view: View, reg: Int = 0, slot: Int = 0) {
        val container = slotContainerRef?.get() ?: return
        boundReg = reg
        boundSlot = slot
        boundViewRef = WeakReference(view)
        val isAllowed = view.visibility == View.VISIBLE
        val currentParent = view.parent as? ViewGroup
        if (currentParent != container) {
            currentParent?.removeView(view)
            container.removeAllViews()
            container.addView(view, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ))
        }
        view.visibility = if (isAllowed) View.VISIBLE else View.GONE
        triggerPillRef?.get()?.visibility = if (isAllowed) View.VISIBLE else View.GONE
    }

    fun syncVisibility() {
        val bv = boundViewRef?.get() ?: return
        val vis = bv.visibility == View.VISIBLE
        if (!vis && isOpen) close(notifyBus = false)
        val pill = triggerPillRef?.get()
        pill?.post {
            pill.visibility = if (vis) View.VISIBLE else View.GONE
            pill.requestLayout()
            (pill.parent as? View)?.requestLayout()
        }
    }

    fun reset() {
        close(notifyBus = false)
        boundReg = 0
        boundSlot = 0
        boundViewRef = null
        slotContainerRef?.get()?.removeAllViews()
        triggerPillRef?.get()?.visibility = View.GONE
    }

    fun handleAction(action: String) {
        when (action) {
            "drawer:open", "aside:open" -> open()
            "drawer:close", "aside:close" -> close()
            "drawer:toggle", "aside:toggle" -> toggle()
        }
    }

    fun toggle() {
        if (isOpen) close() else open()
    }

    fun open() {
        val scrim = scrimRef?.get() ?: return
        val panel = panelRef?.get() ?: return
        val container = slotContainerRef?.get() ?: return
        if (container.childCount == 0 || isOpen) return
        isOpen = true
        scrim.isClickable = true
        scrim.visibility = View.VISIBLE
        panel.visibility = View.VISIBLE
        (container.parent as? ScrollView)?.scrollTo(0, 0)
        scrim.animate().cancel()
        panel.animate().cancel()
        scrim.animate().alpha(1f).setDuration(180).start()
        panel.animate().translationX(0f).setDuration(180).start()
    }

    fun close(notifyBus: Boolean = true) {
        val scrim = scrimRef?.get() ?: return
        val panel = panelRef?.get() ?: return
        val wasOpen = isOpen
        isOpen = false
        scrim.isClickable = false
        if (!wasOpen && panel.visibility != View.VISIBLE) return
        if (notifyBus && wasOpen && boundReg > 0) TitanBus.tx(boundReg, boundSlot, 0)
        scrim.animate().cancel()
        panel.animate().cancel()
        if (!notifyBus) {
            scrim.alpha = 0f
            scrim.visibility = View.GONE
            panel.translationX = -drawerWidthPx.toFloat()
            panel.visibility = View.GONE
            return
        }
        scrim.animate().alpha(0f).setDuration(160).withEndAction {
            if (!isOpen) scrim.visibility = View.GONE
        }.start()
        panel.animate().translationX(-drawerWidthPx.toFloat()).setDuration(160).withEndAction {
            if (!isOpen) panel.visibility = View.GONE
        }.start()
    }

    private class LeftDragHost(ctx: Context) : LinearLayout(ctx) {
        private val touchSlop = ViewConfiguration.get(ctx).scaledTouchSlop
        private val dragThreshold = maxOf(dp(ctx, 28), touchSlop * 3)
        private var downX = 0f
        private var downY = 0f
        private var dragging = false

        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = ev.rawX; downY = ev.rawY; dragging = false }
                MotionEvent.ACTION_MOVE -> {
                    val dx = ev.rawX - downX
                    val dy = ev.rawY - downY
                    if (dx < -dragThreshold && abs(dx) > abs(dy) * 1.6f) {
                        dragging = true
                        return true
                    }
                }
            }
            return super.onInterceptTouchEvent(ev)
        }

        override fun onTouchEvent(ev: MotionEvent): Boolean {
            if (!dragging) return super.onTouchEvent(ev)
            val dx = (ev.rawX - downX).coerceIn(-drawerWidthPx.toFloat(), 0f)
            when (ev.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    translationX = dx
                    scrimRef?.get()?.alpha = (1f + (dx / drawerWidthPx.toFloat())).coerceIn(0f, 1f)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    if (dx < -drawerWidthPx * 0.28f) close() else open()
                }
            }
            return true
        }
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()
}
