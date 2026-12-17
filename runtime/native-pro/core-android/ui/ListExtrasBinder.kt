package org.danphe.nativepro.ui

import android.view.MotionEvent
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.ComponentMeta

/**
 * ListExtrasBinder.kt
 * Danphe-Native Pro — Phase C List Extras (Pull-to-Refresh & Infinite Scroll)
 *
 * Attaches pull-to-refresh (gesture:pull -> value 14) and infinite-scroll
 * (gesture:scroll-end -> value 15) on RecyclerView (opcode 0x32).
 * Mirrors register-plan/12 §5.2 so Android & LVGL write identical tx values.
 */
object ListExtrasBinder {
    private const val PULL_THRESHOLD_PX = 120f
    private const val PREFIX = "gesture:"
    private const val VAL_PULL = 14
    private const val VAL_SCROLL_END = 15

    fun attach(rv: RecyclerView, meta: ComponentMeta?) {
        if (meta == null || meta.targetReg <= 0 || !meta.action.startsWith(PREFIX)) return
        val names = meta.action.substring(PREFIX.length).split(',').map { it.trim() }.filter { it.isNotEmpty() }
        if (names.isEmpty()) return

        if (names.contains("pull")) {
            var startY = 0f
            var firedPull = false
            rv.setOnTouchListener { _, ev ->
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> { startY = ev.y; firedPull = false }
                    MotionEvent.ACTION_MOVE -> {
                        if (!firedPull && !rv.canScrollVertically(-1) && (ev.y - startY) > PULL_THRESHOLD_PX) {
                            firedPull = true
                            TitanBus.tx(meta.targetReg, meta.targetSlot, VAL_PULL)
                        }
                    }
                }
                false
            }
        }

        if (names.contains("scroll-end")) {
            var lastFiredCount = -1
            rv.addOnScrollListener(object : RecyclerView.OnScrollListener() {
                override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                    if (dy <= 0) return
                    val total = recyclerView.adapter?.itemCount ?: 0
                    if (total <= 0) return
                    val lm = recyclerView.layoutManager as? LinearLayoutManager ?: return
                    val lastVisible = lm.findLastVisibleItemPosition()
                    if (lastVisible >= total - 2 && total != lastFiredCount) {
                        lastFiredCount = total
                        TitanBus.tx(meta.targetReg, meta.targetSlot, VAL_SCROLL_END)
                    }
                }
            })
        }
    }
}
