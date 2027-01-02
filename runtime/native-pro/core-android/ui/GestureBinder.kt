package org.danphe.nativepro.ui

import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.ComponentMeta

/**
 * GestureBinder.kt
 * Danphe-Native Pro — Gesture & Event Directives (Phase B)
 *
 * Attaches platform gesture detection to a view whose meta.action is a
 * `gesture:<name>[,<name>…]` directive (register-plan/12 §5) and writes the
 * matching tx value into the target register via TitanBus. The value table
 * mirrors register-plan/01 `0x1002 REG_HTML_EVENTS`:
 *   swipe-left=7 swipe-right=8 swipe-up=9 swipe-down=10
 *   long-press=11 double-tap=12 drag=13 pull=14
 *
 * Kept separate from MainActivity so Rule-1 (<=1000 lines) is preserved.
 */
object GestureBinder {
    private const val SWIPE_MIN_PX = 120
    private const val EDGE_ZONE_PX = 50 // Screen edge detection zone
    private const val PREFIX = "gesture:"

    fun attach(view: View, meta: ComponentMeta, onActionExecute: (() -> Unit)? = null) {
        val names = parse(meta.action)
        if (names.isEmpty() || meta.targetReg <= 0) return

        var pulled = false
        val detector = GestureDetector(view.context, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean {
                pulled = false
                return true
            }

            override fun onFling(e1: MotionEvent?, e2: MotionEvent, vx: Float, vy: Float): Boolean {
                if (e1 == null) return false
                val dx = e2.x - e1.x
                val dy = e2.y - e1.y
                if (Math.abs(dx) < SWIPE_MIN_PX && Math.abs(dy) < SWIPE_MIN_PX) return false
                
                // Check for edge swipe (starts from screen edge)
                val isRightEdge = e1.x >= (view.width - EDGE_ZONE_PX)
                val isLeftEdge = e1.x <= EDGE_ZONE_PX
                
                val name = if (Math.abs(dx) > Math.abs(dy)) {
                    when {
                        dx < 0f && isRightEdge -> "edge-swipe-left" // Right edge → left swipe
                        dx < 0f -> "swipe-left"
                        dx > 0f && isLeftEdge -> "edge-swipe-right" // Left edge → right swipe
                        else -> "swipe-right"
                    }
                } else {
                    if (dy < 0f) "swipe-up" else "swipe-down"
                }
                return fire(view, names, name, meta, onActionExecute)
            }

            override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distX: Float, distY: Float): Boolean {
                if (names.contains("drag")) return fire(view, names, "drag", meta, onActionExecute)
                if (names.contains("pull") && !pulled && distY > SWIPE_MIN_PX) {
                    pulled = true
                    return fire(view, names, "pull", meta, onActionExecute)
                }
                return false
            }

            override fun onLongPress(e: MotionEvent) {
                fire(view, names, "long-press", meta, onActionExecute)
            }

            override fun onDoubleTap(e: MotionEvent): Boolean {
                return fire(view, names, "double-tap", meta, onActionExecute)
            }
        })

        // Deliver ACTION_MOVE/ACTION_UP on non-clickable gesture handles (e.g. swipe-down pill)
        // while never consuming events on clickable/scrollable views.
        view.setOnTouchListener { v, event ->
            val handled = detector.onTouchEvent(event)
            if (handled) true
            else !v.isClickable && event.actionMasked == MotionEvent.ACTION_DOWN
        }
    }

    private fun parse(action: String): List<String> {
        if (!action.startsWith(PREFIX)) return emptyList()
        val body = action.substring(PREFIX.length)
        if (body.isEmpty()) return emptyList()
        val out = ArrayList<String>()
        for (part in body.split(',')) {
            val name = part.trim()
            if (name.isNotEmpty()) out.add(name)
        }
        return out
    }

    private fun fire(view: View, names: List<String>, name: String, meta: ComponentMeta, onActionExecute: (() -> Unit)?): Boolean {
        if (!names.contains(name)) return false
        val value = valueOf(name)
        if (value == 0) return false
        // Fire gesture event value into register (for apps that want to detect gesture type)
        TitanBus.tx(meta.targetReg, meta.targetSlot, value)
        // Trigger the action callback so TOGGLE/FLIP/etc. can execute
        onActionExecute?.invoke()
        return true
    }

    private fun valueOf(name: String): Int = when (name) {
        "swipe-left" -> 7
        "swipe-right" -> 8
        "swipe-up" -> 9
        "swipe-down" -> 10
        "long-press" -> 11
        "double-tap" -> 12
        "drag" -> 13
        "pull" -> 14
        "scroll-end" -> 15
        "edge-swipe-left" -> 16
        "edge-swipe-right" -> 17
        else -> 0
    }
}
