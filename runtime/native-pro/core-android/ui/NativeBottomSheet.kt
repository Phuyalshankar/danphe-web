package org.danphe.nativepro.ui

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

/**
 * NativeBottomSheet.kt
 * 100% Native Slide-Up Bottom Sheet Overlay with:
 * - Dim scrim (tap outside to dismiss)
 * - Interactive swipe-down drag to dismiss
 * - Automatic reparenting for JSX drawer.bottom (page=1) views
 */
object NativeBottomSheet {

    private var scrimRef: WeakReference<View>? = null
    private var sheetRef: WeakReference<SheetDragHost>? = null
    private var slotContainerRef: WeakReference<FrameLayout>? = null
    private var boundReg: Int = 0
    private var boundSlot: Int = 0
    var isOpen: Boolean = false
        private set

    fun attach(activity: Activity) {
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return

        val scrim = View(activity).apply {
            setBackgroundColor(0x77000000)
            visibility = View.GONE
            alpha = 0f
            setOnClickListener { close() }
        }
        contentRoot.addView(scrim, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))

        val sheet = SheetDragHost(activity).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            elevation = dp(activity, 18).toFloat()
            setPadding(dp(activity, 8), dp(activity, 8), dp(activity, 8), dp(activity, 12))
            background = GradientDrawable().apply {
                setColor(0xFF0F172A.toInt())
                val r = dp(activity, 20).toFloat()
                cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
                setStroke(dp(activity, 1), 0xFF334155.toInt())
            }
        }

        // Top drag handle pill
        val handle = View(activity).apply {
            background = GradientDrawable().apply {
                setColor(0xFF64748B.toInt())
                cornerRadius = dp(activity, 4).toFloat()
            }
        }
        sheet.addView(handle, LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 4)).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = dp(activity, 4)
            bottomMargin = dp(activity, 8)
        })

        val slotContainer = FrameLayout(activity)
        sheet.addView(slotContainer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        contentRoot.addView(sheet, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        ))

        scrimRef = WeakReference(scrim)
        sheetRef = WeakReference(sheet)
        slotContainerRef = WeakReference(slotContainer)
    }

    fun showBoundView(view: View, reg: Int = 0, slot: Int = 0) {
        val container = slotContainerRef?.get() ?: return
        boundReg = reg
        boundSlot = slot
        val currentParent = view.parent as? ViewGroup
        if (currentParent != container) {
            currentParent?.removeView(view)
            container.removeAllViews()
            container.addView(view, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            ))
        }
        view.visibility = View.VISIBLE
        open()
    }

    fun handleAction(action: String) {
        when (action) {
            "sheet:open" -> open()
            "sheet:close" -> close()
            "sheet:toggle" -> if (isOpen) close() else open()
        }
    }

    fun open() {
        val scrim = scrimRef?.get() ?: return
        val sheet = sheetRef?.get() ?: return
        if (isOpen) return
        isOpen = true
        scrim.visibility = View.VISIBLE
        sheet.visibility = View.VISIBLE
        scrim.animate().cancel()
        sheet.animate().cancel()
        scrim.animate().alpha(1f).setDuration(180).start()
        sheet.post {
            val h = sheet.height.takeIf { it > 0 }?.toFloat() ?: 600f
            sheet.translationY = h
            sheet.animate().translationY(0f).setDuration(200).start()
        }
    }

    fun close(notifyBus: Boolean = true) {
        val scrim = scrimRef?.get() ?: return
        val sheet = sheetRef?.get() ?: return
        val wasOpen = isOpen
        isOpen = false
        if (!wasOpen && sheet.visibility != View.VISIBLE) return
        if (notifyBus && wasOpen && boundReg > 0) {
            TitanBus.tx(boundReg, boundSlot, 0)
        }
        val h = sheet.height.takeIf { it > 0 }?.toFloat() ?: 600f
        scrim.animate().cancel()
        sheet.animate().cancel()
        scrim.animate().alpha(0f).setDuration(160).withEndAction {
            if (!isOpen) scrim.visibility = View.GONE
        }.start()
        sheet.animate().translationY(h).setDuration(180).withEndAction {
            if (!isOpen) {
                sheet.visibility = View.GONE
                sheet.translationY = 0f
            }
        }.start()
    }

    private class SheetDragHost(ctx: Context) : LinearLayout(ctx) {
        private val touchSlop = ViewConfiguration.get(ctx).scaledTouchSlop
        private var downY = 0f
        private var downX = 0f
        private var dragging = false

        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downY = ev.rawY
                    downX = ev.rawX
                    dragging = false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dy = ev.rawY - downY
                    val dx = ev.rawX - downX
                    if (dy > touchSlop && dy > kotlin.math.abs(dx) * 1.25f) {
                        dragging = true
                        return true
                    }
                }
            }
            return super.onInterceptTouchEvent(ev)
        }

        override fun onTouchEvent(ev: MotionEvent): Boolean {
            if (!dragging) return super.onTouchEvent(ev)
            val dy = (ev.rawY - downY).coerceAtLeast(0f)
            when (ev.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    translationY = dy
                    val h = height.takeIf { it > 0 }?.toFloat() ?: 600f
                    scrimRef?.get()?.alpha = (1f - (dy / h)).coerceIn(0f, 1f)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    val h = height.takeIf { it > 0 }?.toFloat() ?: 600f
                    if (dy > h * 0.28f) close() else open()
                }
            }
            return true
        }
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()
}
