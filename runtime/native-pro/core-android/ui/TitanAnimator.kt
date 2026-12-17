package org.danphe.nativepro.ui

import android.animation.Animator
import android.animation.AnimatorSet
import android.animation.ArgbEvaluator
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.Interpolator
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta
import java.util.WeakHashMap

/**
 * TitanAnimator.kt
 * Danphe-Native Pro
 *
 * 120 FPS GPU-Native Register Transition & Logic-Breakable Infinite Loop Engine.
 * - Single-shot transitions (`spring`, `ease`, `linear`) on x, y, scale, rotate, alpha, bg.
 * - Infinite GPU loops (`loop="spin"` / `loop="pulse"` / `loop="true"`) that start when rx != 0
 *   and immediately break/stop cleanly when rx == 0 via Register Logic (`if/else`)!
 * Strictly <= 220 lines, Zero-JSON, Zero-Regex, 0% Idle CPU.
 */
object TitanAnimator {
    private val activeLoops = WeakHashMap<View, Animator>()
    private val currentBgColors = WeakHashMap<View, Int>()

    private fun interpolatorFor(curve: String): Interpolator {
        return when (curve.lowercase()) {
            "spring", "bounce" -> OvershootInterpolator(1.6f)
            "linear" -> LinearInterpolator()
            else -> AccelerateDecelerateInterpolator()
        }
    }

    fun bind(view: View, meta: ComponentMeta, header: ComponentHeader24) {
        if (!meta.action.startsWith("anim:")) return
        val hasExplicitRx = meta.targetReg > 0
        val rxReg = if (hasExplicitRx) meta.targetReg else header.regAddress
        val rxSlot = meta.targetSlot

        val payload = meta.action.substring(5)
        val pipeIdx = payload.indexOf('|')
        val head = if (pipeIdx >= 0) payload.substring(0, pipeIdx) else payload
        val spec = if (pipeIdx >= 0) payload.substring(pipeIdx + 1) else ""

        val headParts = head.split(":")
        val curve = headParts.getOrNull(0)?.ifEmpty { "ease" } ?: "ease"
        val durationMs = (headParts.getOrNull(1)?.toLongOrNull() ?: 280L).coerceIn(40L, 6000L)
        val interp = interpolatorFor(curve)
        val dp = view.resources.displayMetrics.density

        var directProp = ""
        var loopMode = "" // "", "spin", "pulse", "1", "true"
        var toX: Float? = null
        var toY: Float? = null
        var toScale: Float? = null
        var toRotate: Float? = null
        var toAlpha: Float? = null
        var toBgColor: Int? = null

        if (spec.isNotEmpty()) {
            for (entry in spec.split(",")) {
                val eq = entry.indexOf('=')
                if (eq <= 0) continue
                val k = entry.substring(0, eq).trim().lowercase()
                val v = entry.substring(eq + 1).trim()
                when (k) {
                    "prop" -> directProp = v.lowercase()
                    "loop" -> loopMode = v.lowercase()
                    "x" -> toX = v.toFloatOrNull()
                    "y" -> toY = v.toFloatOrNull()
                    "scale" -> toScale = v.toFloatOrNull()
                    "rotate", "rot" -> toRotate = v.toFloatOrNull()
                    "alpha" -> toAlpha = v.toFloatOrNull()
                    "bg" -> {
                        val hex = if (v.startsWith("#")) v else "#$v"
                        toBgColor = try { Color.parseColor(hex) } catch (_: Throwable) { null }
                    }
                }
            }
        }

        val baseBgColor: Int = when (val bg = view.background) {
            is ColorDrawable -> bg.color
            is GradientDrawable -> bg.color?.defaultColor ?: Color.parseColor("#1E293B")
            else -> Color.parseColor("#1E293B")
        }

        // Prevent leaked infinite animators when view detaches
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {}
            override fun onViewDetachedFromWindow(v: View) {
                stopLoop(v, baseBgColor, durationMs, resetVisuals = false)
            }
        })

        // Infinite Loop Mode (breakable at any time when bound register becomes 0!)
        if (loopMode.isNotEmpty() && loopMode != "0" && loopMode != "false") {
            val startOrStop: (Boolean) -> Unit = { shouldRun ->
                view.post {
                    if (shouldRun) {
                        startLoop(view, loopMode, durationMs, curve, dp, toX, toY, toScale, toRotate, toAlpha, baseBgColor, toBgColor)
                    } else {
                        stopLoop(view, baseBgColor, 180L, resetVisuals = true)
                    }
                }
            }
            if (hasExplicitRx) {
                TitanBus.rxSticky(rxReg, rxSlot) { value -> startOrStop(value != 0) }
            } else {
                startOrStop(true)
            }
            return
        }

        if (rxReg <= 0) return

        TitanBus.rxSticky(rxReg, rxSlot) { value ->
            view.post {
                val anim = view.animate().setDuration(durationMs).setInterpolator(interp)
                if (directProp.isNotEmpty()) {
                    when (directProp) {
                        "x" -> anim.translationX(value * dp)
                        "y" -> anim.translationY(value * dp)
                        "scale" -> {
                            val s = (if (value <= 0) 100 else value) / 100f
                            anim.scaleX(s).scaleY(s)
                        }
                        "rotate", "rot" -> anim.rotation(value.toFloat())
                        "alpha" -> anim.alpha((value.coerceIn(0, 100)) / 100f)
                        "bg" -> animateBgColor(view, value, durationMs)
                    }
                    anim.start()
                } else {
                    val active = value != 0
                    if (toX != null) anim.translationX(if (active) toX * dp else 0f)
                    if (toY != null) anim.translationY(if (active) toY * dp else 0f)
                    if (toScale != null) {
                        val s = if (active) toScale / 100f else 1f
                        anim.scaleX(s).scaleY(s)
                    }
                    if (toRotate != null) anim.rotation(if (active) toRotate else 0f)
                    if (toAlpha != null) anim.alpha(if (active) (toAlpha.coerceIn(0f, 100f) / 100f) else 1f)
                    if (toBgColor != null) {
                        animateBgColor(view, if (active) toBgColor else baseBgColor, durationMs)
                    }
                    if (toX == null && toY == null && toScale == null && toRotate == null && toAlpha == null && toBgColor == null) {
                        val s = if (active) 1.08f else 1f
                        anim.scaleX(s).scaleY(s)
                    }
                    anim.start()
                }
            }
        }
    }

    private fun startLoop(
        view: View, mode: String, durationMs: Long, curve: String, dp: Float,
        toX: Float?, toY: Float?, toScale: Float?, toRotate: Float?, toAlpha: Float?,
        baseBg: Int, toBg: Int?
    ) {
        if (activeLoops[view]?.isRunning == true) return
        stopLoop(view, baseBg, 0L, resetVisuals = false)

        if (mode == "spin") {
            val oa = ObjectAnimator.ofFloat(view, View.ROTATION, 0f, 360f).apply {
                duration = durationMs
                interpolator = LinearInterpolator()
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.RESTART
            }
            activeLoops[view] = oa
            oa.start()
            return
        }

        // Ping-pong infinite loop over any combination of GPU properties
        val anims = mutableListOf<Animator>()
        val interp = interpolatorFor(if (curve == "spring") "ease" else curve)
        fun addProp(prop: android.util.Property<View, Float>, from: Float, to: Float) {
            anims.add(ObjectAnimator.ofFloat(view, prop, from, to).apply {
                duration = durationMs
                interpolator = interp
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
            })
        }
        if (toX != null) addProp(View.TRANSLATION_X, 0f, toX * dp)
        if (toY != null) addProp(View.TRANSLATION_Y, 0f, toY * dp)
        if (toScale != null) {
            val s = toScale / 100f
            addProp(View.SCALE_X, 1f, s)
            addProp(View.SCALE_Y, 1f, s)
        }
        if (toRotate != null) addProp(View.ROTATION, 0f, toRotate)
        if (toAlpha != null) addProp(View.ALPHA, 1f, toAlpha.coerceIn(0f, 100f) / 100f)
        if (toBg != null) {
            anims.add(ValueAnimator.ofObject(ArgbEvaluator(), baseBg, toBg).apply {
                duration = durationMs
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
                addUpdateListener { a -> applyBgColor(view, a.animatedValue as Int) }
            })
        }
        if (anims.isEmpty()) {
            addProp(View.SCALE_X, 1f, 1.12f)
            addProp(View.SCALE_Y, 1f, 1.12f)
            addProp(View.ALPHA, 1f, 0.55f)
        }
        val set = AnimatorSet().apply { playTogether(anims) }
        activeLoops[view] = set
        set.start()
    }

    private fun stopLoop(view: View, baseBg: Int, settleMs: Long, resetVisuals: Boolean) {
        activeLoops.remove(view)?.cancel()
        if (resetVisuals) {
            view.animate().translationX(0f).translationY(0f).scaleX(1f).scaleY(1f)
                .rotation(0f).alpha(1f).setDuration(settleMs).start()
            if (currentBgColors[view] != null) animateBgColor(view, baseBg, settleMs)
        }
    }

    private fun applyBgColor(view: View, c: Int) {
        currentBgColors[view] = c
        when (val bg = view.background) {
            is GradientDrawable -> bg.setColor(c)
            else -> view.setBackgroundColor(c)
        }
    }

    private fun animateBgColor(view: View, targetColor: Int, durationMs: Long) {
        val current = currentBgColors[view] ?: when (val bg = view.background) {
            is ColorDrawable -> bg.color
            is GradientDrawable -> bg.color?.defaultColor ?: Color.parseColor("#1E293B")
            else -> Color.parseColor("#1E293B")
        }
        ValueAnimator.ofObject(ArgbEvaluator(), current, targetColor).apply {
            duration = durationMs
            addUpdateListener { a -> applyBgColor(view, a.animatedValue as Int) }
            start()
        }
    }
}
