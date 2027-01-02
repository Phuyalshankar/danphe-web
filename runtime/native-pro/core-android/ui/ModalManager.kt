package org.danphe.nativepro.ui

import android.animation.ArgbEvaluator
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import java.util.ArrayDeque

/**
 * ModalManager.kt
 * Danphe-Native Pro
 *
 * Ready-made app message surface (register-plan/10 §2, REG_MODAL_CTRL 0x0520):
 * EVERY app message (error/success/network/custom...) slides DOWN from the
 * top drawer (NativeTopRail heads-up), shows briefly, then disappears:
 * auto-close timer, scrim tap, or swipe-up dismiss.
 *
 * Framework owns behaviour only: slide-in/out, timer, queue. Message content
 * is 100% dev-supplied via <modal> JSX children and REG_MODAL_TEXT (0x0521)
 * string registers — no message text is hard-coded here.
 * Strictly <= 1000 lines. Zero JSON, zero regex.
 */
object ModalManager {

    private data class Entry(
        val view: View,
        val ctrlReg: Int,
        val viewReg: Int,
        val originParent: ViewGroup?,
        val originIndex: Int,
        val originW: Int,
        val originH: Int
    )

    private val entries = mutableListOf<Entry>()
    private val pending = ArrayDeque<Entry>()
    private var current: Entry? = null
    private var pulseAnimator: ValueAnimator? = null
    private var closeRunnable: Runnable? = null
    private val handler = Handler(Looper.getMainLooper())

    var isOpen: Boolean = false
        private set

    private var activityRef: java.lang.ref.WeakReference<Activity>? = null

    fun attach(activity: Activity) {
        // Surface is NativeTopRail (attached by MainActivity); nothing to build here.
        // A recreated activity (relaunch after close) must not inherit stale
        // entries/current from the previous instance in the same process.
        activityRef = java.lang.ref.WeakReference(activity)
        reset()
    }

    private fun postLog(msg: String) {
        Thread {
            try {
                val ctx = activityRef?.get() ?: return@Thread
                val host = org.danphe.nativepro.bus.TitanNetworkUtils.getHostIps(ctx).firstOrNull() ?: ""
                val httpPort = org.danphe.nativepro.bus.TitanNetworkUtils.getHttpPort(ctx)
                if (host.isEmpty()) return@Thread
                val conn = java.net.URL("http://$host:$httpPort/log").openConnection() as java.net.HttpURLConnection
                conn.requestMethod = "POST"
                conn.connectTimeout = 1000
                conn.readTimeout = 1000
                conn.doOutput = true
                conn.outputStream.use { it.write(msg.toByteArray()) }
                conn.responseCode
                conn.disconnect()
            } catch (_: Throwable) {}
        }.start()
    }

    fun reset() {
        cancelTimer()
        stopKindPulse(reset = false)
        entries.clear()
        pending.clear()
        current = null
        isOpen = false
    }

    fun registerModalView(view: View, ctrlReg: Int, viewReg: Int) {
        val parent = view.parent as? ViewGroup
        val lp = view.layoutParams
        val entry = Entry(
            view = view,
            ctrlReg = ctrlReg,
            viewReg = viewReg,
            originParent = parent,
            originIndex = if (parent != null) parent.indexOfChild(view) else 0,
            originW = lp?.width ?: ViewGroup.LayoutParams.WRAP_CONTENT,
            originH = lp?.height ?: ViewGroup.LayoutParams.WRAP_CONTENT
        )
        entries.add(entry)
        TitanBus.rx(ctrlReg, RegSymbols.SLOT_MODAL_STATE) { state ->
            view.post {
                if (state == 1) requestShow(entry) else hideFromBus(entry)
            }
        }
        view.post {
            val initialState = TitanBus.getLastInt(ctrlReg, RegSymbols.SLOT_MODAL_STATE, 0)
            postLog("MODAL_REGISTER ctrl=$ctrlReg initialState=$initialState")
            if (initialState == 1) {
                requestShow(entry)
            } else {
                view.visibility = View.GONE
            }
        }
    }

    fun handleAction(action: String) {
        when (action) {
            "modal:open" -> {
                val e = current ?: entries.firstOrNull()
                if (e != null) {
                    TitanBus.tx(e.ctrlReg, RegSymbols.SLOT_MODAL_STATE, 1)
                    requestShow(e)
                }
            }
            "modal:close" -> closeCurrent()
            "modal:toggle" -> if (isOpen) closeCurrent() else handleAction("modal:open")
        }
    }

    private fun requestShow(entry: Entry) {
        postLog("MODAL_REQUEST_SHOW viewReg=${entry.viewReg} current=${current?.viewReg}")
        if (!entries.contains(entry)) return
        if (current == entry) return
        val componentReg = TitanBus.getLastInt(entry.ctrlReg, RegSymbols.SLOT_MODAL_COMPONENT, 0)
        if (componentReg != 0 && componentReg != entry.viewReg) return
        if (current != null) {
            if (!pending.contains(entry)) pending.addLast(entry)
            return
        }
        show(entry)
    }

    private fun show(entry: Entry) {
        current = entry
        isOpen = true

        // Kind accent: frame stroke on the bound view (preset only,
        // dev content/type stay free-form).
        val kind = TitanBus.getLastInt(entry.ctrlReg, RegSymbols.SLOT_MODAL_KIND, RegSymbols.MODAL_KIND_CUSTOM)

        // Slide down from the top drawer; close/dismiss tx back to STATE slot 0.
        NativeTopRail.showBoundView(entry.view, entry.ctrlReg, RegSymbols.SLOT_MODAL_STATE)
        startKindPulse(entry, kind)

        cancelTimer()
        val autoMs = TitanBus.getLastInt(entry.ctrlReg, RegSymbols.SLOT_MODAL_AUTOCLOSE, 0)
        if (autoMs > 0) {
            val runnable = Runnable { closeCurrent() }
            closeRunnable = runnable
            handler.postDelayed(runnable, autoMs.toLong())
        }
    }

    // Auto color-change animation (TitanAnimator Argb ping-pong pattern):
    // title TEXT pulses kind accent -> white -> accent while visible.
    // No frame/card outline at all: message sits directly on the drawer bg.
    private var pulseTarget: TextView? = null
    private var pulseOriginalColor: Int = Color.WHITE

    private fun findFirstTextView(v: View): TextView? {
        if (v is TextView) return v
        if (v is ViewGroup) {
            for (i in 0 until v.childCount) {
                val found = findFirstTextView(v.getChildAt(i))
                if (found != null) return found
            }
        }
        return null
    }

    private fun startKindPulse(entry: Entry, kind: Int) {
        stopKindPulse(reset = false)
        val tv = findFirstTextView(entry.view) ?: return
        pulseTarget = tv
        pulseOriginalColor = tv.currentTextColor
        val accent = kindColor(kind)
        pulseAnimator = ValueAnimator.ofObject(ArgbEvaluator(), accent, Color.WHITE).apply {
            duration = 900L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            addUpdateListener { a -> tv.setTextColor(a.animatedValue as Int) }
            start()
        }
    }

    private fun stopKindPulse(reset: Boolean) {
        pulseAnimator?.cancel()
        pulseAnimator = null
        if (reset) {
            pulseTarget?.setTextColor(pulseOriginalColor)
        }
        pulseTarget = null
    }

    private fun kindColor(kind: Int): Int = when (kind) {
        RegSymbols.MODAL_KIND_SUCCESS -> Color.parseColor("#10B981")
        RegSymbols.MODAL_KIND_ERROR -> Color.parseColor("#F43F5E")
        RegSymbols.MODAL_KIND_WARNING -> Color.parseColor("#F59E0B")
        RegSymbols.MODAL_KIND_INFO -> Color.parseColor("#38BDF8")
        RegSymbols.MODAL_KIND_NETWORK -> Color.parseColor("#A78BFA")
        RegSymbols.MODAL_KIND_USER_CREATED -> Color.parseColor("#2DD4BF")
        else -> Color.parseColor("#64748B")
    }

    private fun cancelTimer() {
        closeRunnable?.let { handler.removeCallbacks(it) }
        closeRunnable = null
    }

    private fun hideFromBus(entry: Entry) {
        if (current != entry) return
        pending.clear()
        hideInternal(entry)
    }

    fun closeCurrent() {
        val entry = current ?: return
        cancelTimer()
        val next = pending.poll()
        if (next != null) {
            hideInternal(entry)
            show(next)
        } else {
            TitanBus.tx(entry.ctrlReg, RegSymbols.SLOT_MODAL_STATE, 0)
            hideInternal(entry)
        }
    }

    private fun hideInternal(entry: Entry) {
        cancelTimer()
        stopKindPulse(reset = true)
        if (NativeTopRail.isOpen) {
            NativeTopRail.close(notifyBus = false)
        }
        val parent = entry.view.parent as? ViewGroup
        parent?.removeView(entry.view)
        val origin = entry.originParent
        if (origin != null && entry.view.parent == null) {
            val idx = entry.originIndex.coerceIn(0, origin.childCount)
            origin.addView(
                entry.view, idx,
                FrameLayoutParams(entry.originW, entry.originH)
            )
        }
        entry.view.visibility = View.GONE
        if (current == entry) {
            current = null
            isOpen = false
        }
    }

    private fun FrameLayoutParams(w: Int, h: Int) =
        android.widget.FrameLayout.LayoutParams(w, h)
}
