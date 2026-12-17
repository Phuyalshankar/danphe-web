package org.danphe.nativepro.ui

import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.TitanDeviceFinder
import org.danphe.nativepro.drivers.TitanQrEngine
import java.lang.ref.WeakReference

/**
 * NativeTopRail.kt
 * 100% Native 84dp Slide-Down Top Rail (matching NativeRightRail thickness).
 * - Slides down from top & pushes main content smoothly
 * - Swipe-up or tap scrim/back to dismiss
 * - Supports JSX drawer.top (0x0562) or horizontal quick-action chips
 */
object NativeTopRail {

    private var mainViewRef: WeakReference<View>? = null
    private var scrimRef: WeakReference<View>? = null
    private var railRef: WeakReference<TopDragHost>? = null
    private var slotContainerRef: WeakReference<FrameLayout>? = null
    private var adapterRef: WeakReference<TopChipAdapter>? = null
    private var railHeightPx: Int = 0
    private var boundReg: Int = 0
    private var boundSlot: Int = 0
    private var shrinkAnim: ValueAnimator? = null
    var isOpen: Boolean = false
        private set

    fun attach(activity: Activity) {
        // Fresh activity: a previous instance may have left isOpen=true in this
        // process, which would make open() early-return forever on relaunch.
        isOpen = false
        boundReg = 0
        boundSlot = 0
        shrinkAnim?.cancel()
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        val appView = if (contentRoot.childCount > 0) contentRoot.getChildAt(0) else null
        railHeightPx = dp(activity, 84)

        val scrim = View(activity).apply {
            setBackgroundColor(0x55000000)
            visibility = View.GONE
            alpha = 0f
            setOnClickListener { close() }
        }
        contentRoot.addView(scrim, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))

        val rail = TopDragHost(activity).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            translationY = -railHeightPx.toFloat()
            elevation = dp(activity, 14).toFloat()
            setPadding(dp(activity, 10), dp(activity, 8), dp(activity, 10), dp(activity, 6))
            background = GradientDrawable().apply {
                setColor(0xEB0F172A.toInt())
                val r = dp(activity, 18).toFloat()
                cornerRadii = floatArrayOf(0f, 0f, 0f, 0f, r, r, r, r)
                setStroke(dp(activity, 1), 0xFF334155.toInt())
            }
        }

        val slotContainer = FrameLayout(activity)
        val adapter = TopChipAdapter(activity) { act ->
            when (act) {
                "dolp:paste" -> { close(); DolpPasteLoader.showDialog(activity) }
                "qr:scan" -> { close(); TitanQrEngine.launchScanner(activity) }
                "qr:pair" -> {
                    close()
                    TitanQrEngine.showQrDialog(activity, TitanQrEngine.buildDynamicPairPayload(activity), "Pair QR")
                }
                "device:find" -> TitanDeviceFinder.getDevice(activity)
                "close" -> close()
            }
        }
        val rv = RecyclerView(activity).apply {
            layoutManager = LinearLayoutManager(activity, LinearLayoutManager.HORIZONTAL, false)
            this.adapter = adapter
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        slotContainer.addView(rv, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        rail.addView(slotContainer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
        ))

        val handle = View(activity).apply {
            background = GradientDrawable().apply {
                setColor(0xFF64748B.toInt())
                cornerRadius = dp(activity, 4).toFloat()
            }
        }
        rail.addView(handle, LinearLayout.LayoutParams(dp(activity, 40), dp(activity, 4)).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = dp(activity, 4)
        })

        contentRoot.addView(rail, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            railHeightPx,
            Gravity.TOP
        ))

        mainViewRef = appView?.let { WeakReference(it) }
        scrimRef = WeakReference(scrim)
        railRef = WeakReference(rail)
        slotContainerRef = WeakReference(slotContainer)
        adapterRef = WeakReference(adapter)
    }

    fun showBoundView(view: View, reg: Int = 0, slot: Int = 0) {
        val container = slotContainerRef?.get() ?: return
        val rail = railRef?.get() ?: return
        boundReg = reg
        boundSlot = slot
        val currentParent = view.parent as? ViewGroup
        if (currentParent != container) {
            currentParent?.removeView(view)
            container.removeAllViews()
            container.addView(view, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            ))
        }
        view.visibility = View.VISIBLE
        // Size the rail to the bound content (min 84dp, max 45% of screen height)
        // instead of a fixed 84dp that clips taller bound views into a cramped box.
        val screenW = container.context.resources.displayMetrics.widthPixels
        val screenH = container.context.resources.displayMetrics.heightPixels
        val widthSpec = View.MeasureSpec.makeMeasureSpec(screenW, View.MeasureSpec.EXACTLY)
        val heightSpec = View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        view.measure(widthSpec, heightSpec)
        val measured = view.measuredHeight
        val needed = measured + dp(container.context, 30)
        val minH = dp(container.context, 48)
        val maxH = (screenH * 0.45f).toInt().coerceAtLeast(minH)
        railHeightPx = needed.coerceIn(minH, maxH)
        rail.layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            railHeightPx,
            Gravity.TOP
        )
        open()
    }

    fun handleAction(action: String) {
        when (action) {
            "toprail:open" -> open()
            "toprail:close" -> close()
            "toprail:toggle" -> if (isOpen) close() else open()
        }
    }

    private fun applyContentShrink(marginTopPx: Int) {
        val main = mainViewRef?.get() ?: return
        val lp = main.layoutParams as? FrameLayout.LayoutParams ?: return
        if (lp.topMargin != marginTopPx) {
            lp.topMargin = marginTopPx
            main.layoutParams = lp
        }
    }

    private fun animateContentShrink(targetMarginPx: Int, durationMs: Long) {
        shrinkAnim?.cancel()
        val main = mainViewRef?.get() ?: return
        val lp = main.layoutParams as? FrameLayout.LayoutParams ?: return
        val start = lp.topMargin
        if (start == targetMarginPx) return
        shrinkAnim = ValueAnimator.ofInt(start, targetMarginPx).apply {
            duration = durationMs
            addUpdateListener { anim ->
                applyContentShrink(anim.animatedValue as Int)
            }
            start()
        }
    }

    fun open() {
        val scrim = scrimRef?.get() ?: return
        val rail = railRef?.get() ?: return
        if (isOpen) return
        isOpen = true
        scrim.visibility = View.VISIBLE
        rail.visibility = View.VISIBLE
        scrim.animate().cancel()
        rail.animate().cancel()
        animateContentShrink(railHeightPx, 180)
        scrim.animate().alpha(1f).setDuration(180).start()
        rail.animate().translationY(0f).setDuration(180).start()
    }

    fun close(notifyBus: Boolean = true) {
        val scrim = scrimRef?.get() ?: return
        val rail = railRef?.get() ?: return
        val wasOpen = isOpen
        isOpen = false
        if (!wasOpen && rail.visibility != View.VISIBLE) return
        if (notifyBus && wasOpen && boundReg > 0) TitanBus.tx(boundReg, boundSlot, 0)
        scrim.animate().cancel()
        rail.animate().cancel()
        animateContentShrink(0, 160)
        scrim.animate().alpha(0f).setDuration(160).withEndAction {
            if (!isOpen) scrim.visibility = View.GONE
        }.start()
        rail.animate().translationY(-railHeightPx.toFloat()).setDuration(160).withEndAction {
            if (!isOpen) rail.visibility = View.GONE
        }.start()
    }

    private class TopDragHost(ctx: Context) : LinearLayout(ctx) {
        private val touchSlop = ViewConfiguration.get(ctx).scaledTouchSlop
        private var downY = 0f
        private var downX = 0f
        private var dragging = false

        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downY = ev.rawY; downX = ev.rawX; dragging = false }
                MotionEvent.ACTION_MOVE -> {
                    val dy = ev.rawY - downY
                    val dx = ev.rawX - downX
                    if (dy < -touchSlop && kotlin.math.abs(dy) > kotlin.math.abs(dx) * 1.25f) {
                        dragging = true
                        return true
                    }
                }
            }
            return super.onInterceptTouchEvent(ev)
        }

        override fun onTouchEvent(ev: MotionEvent): Boolean {
            if (!dragging) return super.onTouchEvent(ev)
            val dy = (ev.rawY - downY).coerceIn(-railHeightPx.toFloat(), 0f)
            when (ev.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    translationY = dy
                    applyContentShrink((railHeightPx.toFloat() + dy).toInt().coerceIn(0, railHeightPx))
                    scrimRef?.get()?.alpha = (1f + (dy / railHeightPx.toFloat())).coerceIn(0f, 1f)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    if (dy < -railHeightPx * 0.28f) close() else open()
                }
            }
            return true
        }
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()

    private class TopChipAdapter(
        private val ctx: Context,
        private val onClick: (String) -> Unit
    ) : RecyclerView.Adapter<TopChipAdapter.VH>() {

        private val items = listOf(
            "Paste .dolp" to "dolp:paste",
            "Pair QR" to "qr:pair",
            "Scan QR" to "qr:scan",
            "Find Peers" to "device:find",
            "Close" to "close"
        )

        class VH(val tv: TextView) : RecyclerView.ViewHolder(tv)

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
            val tv = TextView(ctx).apply {
                textSize = 11f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
                setPadding(dp(ctx, 14), dp(ctx, 8), dp(ctx, 14), dp(ctx, 8))
                background = GradientDrawable().apply {
                    setColor(0xFF1E293B.toInt())
                    cornerRadius = dp(ctx, 14).toFloat()
                    setStroke(dp(ctx, 1), 0xFF38BDF8.toInt())
                }
                layoutParams = RecyclerView.LayoutParams(
                    RecyclerView.LayoutParams.WRAP_CONTENT,
                    RecyclerView.LayoutParams.WRAP_CONTENT
                ).apply { rightMargin = dp(ctx, 8); gravity = Gravity.CENTER_VERTICAL }
            }
            return VH(tv)
        }

        override fun onBindViewHolder(holder: VH, position: Int) {
            val (label, act) = items[position]
            holder.tv.text = label
            holder.tv.setOnClickListener { onClick(act) }
        }

        override fun getItemCount(): Int = items.size
    }
}
