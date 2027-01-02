package org.danphe.nativepro.ui

import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference
import kotlin.math.abs

/**
 * NativeRightRail.kt
 * 100% Dynamic, Zero-Hardcode Kuaishou-Style Full-Screen Horizontal-Drag Right Rail.
 * - Drag left from ANY screen area (center/left/right) to pull out the app's own JSX rail
 * - Smoothly pushes main content view alongside the rail (60-120 FPS translationX)
 * - Drag right anywhere, tap scrim, or press Back to dismiss
 */
object NativeRightRail {

    private var mainViewRef: WeakReference<View>? = null
    private var scrimRef: WeakReference<View>? = null
    private var panelRef: WeakReference<FrameLayout>? = null
    private var railWidthPx: Int = 0
    private var boundReg: Int = 0
    private var boundSlot: Int = 0
    private var shrinkAnim: ValueAnimator? = null
    var isOpen: Boolean = false
        private set

    @Volatile var enabled: Boolean = true
        private set

    fun setEnabled(enable: Boolean) {
        this.enabled = enable
        if (!enable) {
            close(notifyBus = false)
            shrinkAnim?.cancel()
            applyContentShrink(0)
        }
    }

    fun attach(activity: Activity, targetBody: View? = null, enabled: Boolean = true) {
        this.enabled = enabled
        isOpen = false
        boundReg = 0
        boundSlot = 0
        if (!enabled) return
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        val existingAppView = targetBody ?: if (contentRoot.childCount > 0) contentRoot.getChildAt(0) else null
        val hostParent = (existingAppView?.parent as? ViewGroup) ?: contentRoot
        val existingIndex = if (existingAppView != null) hostParent.indexOfChild(existingAppView) else -1
        val existingLp = existingAppView?.layoutParams ?: FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        )
        railWidthPx = dp(activity, 88)

        val host = RailDragHost(activity)
        if (existingAppView != null) {
            hostParent.removeView(existingAppView)
            host.addView(existingAppView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
        }

        val scrim = View(activity).apply {
            setBackgroundColor(0x55000000)
            visibility = View.GONE
            alpha = 0f
            setOnClickListener { close() }
        }
        host.addView(scrim, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))

        val panel = FrameLayout(activity).apply {
            visibility = View.GONE
            translationX = railWidthPx.toFloat()
            elevation = dp(activity, 14).toFloat()
            background = GradientDrawable().apply {
                setColor(0xEB0F172A.toInt())
                val r = dp(activity, 18).toFloat()
                cornerRadii = floatArrayOf(r, r, 0f, 0f, 0f, 0f, r, r)
                setStroke(dp(activity, 1), 0xFF334155.toInt())
            }
        }

        val panelLp = FrameLayout.LayoutParams(
            railWidthPx,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.END
        ).apply {
            topMargin = dp(activity, 6)
            bottomMargin = dp(activity, 6)
        }
        host.addView(panel, panelLp)
        if (existingIndex >= 0) {
            hostParent.addView(host, existingIndex, existingLp)
        } else {
            hostParent.addView(host, existingLp)
        }

        mainViewRef = existingAppView?.let { WeakReference(it) }
        scrimRef = WeakReference(scrim)
        panelRef = WeakReference(panel)
    }

    fun bindContentView(view: View, reg: Int = 0, slot: Int = 0) {
        if (!enabled) return
        val panel = panelRef?.get() ?: return
        boundReg = reg
        boundSlot = slot
        val currentParent = view.parent as? ViewGroup
        if (currentParent != panel) {
            currentParent?.removeView(view)
            panel.removeAllViews()
            panel.addView(view, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
        }
        view.visibility = View.VISIBLE
    }

    fun showBoundView(view: View, reg: Int = 0, slot: Int = 0) {
        bindContentView(view, reg, slot)
        open()
    }

    fun handleAction(activity: Activity, action: String) {
        if (!enabled) return
        when (action) {
            "rail:open" -> open(activity)
            "rail:close" -> close()
            "rail:toggle" -> if (isOpen) close() else open(activity)
        }
    }

    private fun applyContentShrink(marginRightPx: Int) {
        val main = mainViewRef?.get() ?: return
        val lp = main.layoutParams as? FrameLayout.LayoutParams ?: return
        if (lp.rightMargin != marginRightPx) {
            lp.rightMargin = marginRightPx
            main.layoutParams = lp
        }
    }

    private fun animateContentShrink(targetMarginPx: Int, durationMs: Long) {
        shrinkAnim?.cancel()
        val main = mainViewRef?.get() ?: return
        val lp = main.layoutParams as? FrameLayout.LayoutParams ?: return
        val start = lp.rightMargin
        if (start == targetMarginPx) return
        shrinkAnim = ValueAnimator.ofInt(start, targetMarginPx).apply {
            duration = durationMs
            addUpdateListener { anim ->
                applyContentShrink(anim.animatedValue as Int)
            }
            start()
        }
    }

    fun open(activity: Activity? = null) {
        if (!enabled) return
        val scrim = scrimRef?.get() ?: return
        val panel = panelRef?.get() ?: return
        if (isOpen) return
        isOpen = true
        scrim.visibility = View.VISIBLE
        panel.visibility = View.VISIBLE
        scrim.animate().cancel()
        panel.animate().cancel()
        animateContentShrink(railWidthPx, 180)
        scrim.animate().alpha(1f).setDuration(180).start()
        panel.animate().translationX(0f).setDuration(180).start()
    }

    fun close(notifyBus: Boolean = true) {
        val scrim = scrimRef?.get() ?: return
        val panel = panelRef?.get() ?: return
        val wasOpen = isOpen
        isOpen = false
        if (!wasOpen && panel.visibility != View.VISIBLE) return
        if (notifyBus && wasOpen && boundReg > 0) {
            TitanBus.tx(boundReg, boundSlot, 0)
        }
        scrim.animate().cancel()
        panel.animate().cancel()
        animateContentShrink(0, 160)
        scrim.animate().alpha(0f).setDuration(160).withEndAction {
            if (!isOpen) scrim.visibility = View.GONE
        }.start()
        panel.animate().translationX(railWidthPx.toFloat()).setDuration(160).withEndAction {
            if (!isOpen) panel.visibility = View.GONE
        }.start()
    }

    private fun updateDragProgress(tx: Float) {
        val scrim = scrimRef?.get() ?: return
        val panel = panelRef?.get() ?: return
        if (scrim.visibility != View.VISIBLE) scrim.visibility = View.VISIBLE
        if (panel.visibility != View.VISIBLE) panel.visibility = View.VISIBLE
        val clamped = tx.coerceIn(0f, railWidthPx.toFloat())
        panel.translationX = clamped
        applyContentShrink((railWidthPx.toFloat() - clamped).toInt().coerceIn(0, railWidthPx))
        scrim.alpha = 1f - (clamped / railWidthPx.toFloat())
    }

    private class RailDragHost(private val act: Activity) : FrameLayout(act) {
        private val touchSlop = ViewConfiguration.get(act).scaledTouchSlop
        private var downX = 0f
        private var downY = 0f
        private var dragging = false
        private var suppressForHScroll = false

        private fun isInsideHScroll(view: View, rawX: Float, rawY: Float, loc: IntArray): Boolean {
            if (!view.isShown) return false
            view.getLocationOnScreen(loc)
            if (rawX < loc[0] || rawX > loc[0] + view.width || rawY < loc[1] || rawY > loc[1] + view.height) return false
            if ((view is android.widget.HorizontalScrollView || view is android.webkit.WebView) &&
                (view.canScrollHorizontally(1) || view.canScrollHorizontally(-1))
            ) return true
            if (view is ViewGroup) {
                for (i in view.childCount - 1 downTo 0) {
                    if (isInsideHScroll(view.getChildAt(i), rawX, rawY, loc)) return true
                }
            }
            return false
        }

        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
            if (!enabled) return false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = ev.rawX
                    downY = ev.rawY
                    dragging = false
                    suppressForHScroll = !isOpen && isInsideHScroll(this, ev.rawX, ev.rawY, IntArray(2))
                }
                MotionEvent.ACTION_MOVE -> {
                    if (suppressForHScroll) return false
                    val dx = ev.rawX - downX
                    val dy = ev.rawY - downY
                    val horizontal = abs(dx) > touchSlop && abs(dx) > abs(dy) * 1.25f
                    if (horizontal && ((!isOpen && dx < 0f) || (isOpen && dx > 0f))) {
                        dragging = true
                        return true
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> suppressForHScroll = false
            }
            return super.onInterceptTouchEvent(ev)
        }

        override fun onTouchEvent(ev: MotionEvent): Boolean {
            if (!enabled) return false
            if (!dragging) return super.onTouchEvent(ev)
            val dx = ev.rawX - downX
            when (ev.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    val tx = if (isOpen) dx else (railWidthPx + dx)
                    updateDragProgress(tx)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    val panel = panelRef?.get()
                    val curTx = panel?.translationX ?: railWidthPx.toFloat()
                    if (curTx < railWidthPx * 0.65f) open(act) else close()
                }
            }
            return true
        }
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()
}
