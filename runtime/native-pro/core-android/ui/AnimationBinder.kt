package org.danphe.nativepro.ui

import android.animation.Animator
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.TimeInterpolator
import android.animation.ValueAnimator
import android.view.View
import android.view.animation.LinearInterpolator
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference
import java.util.WeakHashMap
import kotlin.math.pow

/**
 * AnimationBinder.kt
 * Danphe-Native Pro
 *
 * Native 120 FPS Keyframe Animation & Easing Engine.
 * Implements Bank11_Effects animType (1..11), meta tail durationMs (byte 37),
 * and AnimationMath easing curves (0..5) aligned with register-plan/MASTER_REGISTER_TABLE.md.
 */
object AnimationBinder {

    private val activeAnimators = WeakHashMap<View, Animator>()
    private val targetViews = HashMap<Int, WeakReference<View>>()

    @Volatile private var busBound = false
    @Volatile private var pendingOpcode = 0
    @Volatile private var pendingDuration = 0
    @Volatile private var pendingEasing = -1
    @Volatile private var pendingTarget = 0

    /**
     * Register a view by its 16-bit register address so Studio.Anim.* (0x4700..0x4705)
     * can trigger, pause, stop, or reset animations at runtime over TitanBus.
     */
    fun registerTarget(regAddress: Int, view: View) {
        if (regAddress <= 0) return
        synchronized(targetViews) {
            targetViews[regAddress] = WeakReference(view)
        }
        ensureBusBound()
    }

    private fun ensureBusBound() {
        if (busBound) return
        synchronized(this) {
            if (busBound) return
            busBound = true
            TitanBus.rx(0x4701, 0) { v -> pendingOpcode = v }
            TitanBus.rx(0x4702, 0) { v -> pendingDuration = v }
            TitanBus.rx(0x4703, 0) { v -> pendingEasing = v }
            TitanBus.rx(0x4704, 0) { v -> pendingTarget = v }
            TitanBus.rx(0x4705, 0) { cmd ->
                val targetReg = pendingTarget
                val view = synchronized(targetViews) { targetViews[targetReg]?.get() } ?: return@rx
                view.post {
                    when (cmd) {
                        1 -> {
                            TitanBus.tx(0x4700, 0, 1) // stage = Playing
                            apply(view, pendingOpcode, pendingDuration, pendingEasing, view.resources.displayMetrics.density)
                        }
                        2 -> {
                            activeAnimators[view]?.pause()
                            TitanBus.tx(0x4700, 0, 2) // stage = Paused
                        }
                        3 -> {
                            activeAnimators.remove(view)?.cancel()
                            TitanBus.tx(0x4700, 0, 3) // stage = Stopped
                        }
                        4 -> {
                            activeAnimators.remove(view)?.cancel()
                            view.alpha = 1f
                            view.rotation = 0f
                            view.translationX = 0f
                            view.translationY = 0f
                            view.scaleX = 1f
                            view.scaleY = 1f
                            TitanBus.tx(0x4700, 0, 0) // stage = Idle
                        }
                    }
                }
            }
        }
    }

    /**
     * Easing interpolators matching Studio.Anim.easing (0x4703) and AnimationMath.js:
     * 0=linear, 1=easeOutCubic, 2=easeInCubic, 3=easeInOutCubic,
     * 4=elasticBounceOut, 5=backOvershootOut
     */
    fun interpolatorFor(easing: Int): TimeInterpolator = when (easing) {
        0 -> LinearInterpolator()
        1 -> TimeInterpolator { t -> 1f - (1f - t).pow(3) }
        2 -> TimeInterpolator { t -> t * t * t }
        3 -> TimeInterpolator { t ->
            if (t < 0.5f) 4f * t * t * t else 1f - (-2f * t + 2f).pow(3) / 2f
        }
        4 -> TimeInterpolator { t ->
            val n1 = 7.5625f
            val d1 = 2.75f
            when {
                t < 1f / d1 -> n1 * t * t
                t < 2f / d1 -> {
                    val x = t - 1.5f / d1
                    n1 * x * x + 0.75f
                }
                t < 2.5f / d1 -> {
                    val x = t - 2.25f / d1
                    n1 * x * x + 0.9375f
                }
                else -> {
                    val x = t - 2.625f / d1
                    n1 * x * x + 0.984375f
                }
            }
        }
        5 -> TimeInterpolator { t ->
            val c1 = 1.70158f
            val c3 = c1 + 1f
            val x = t - 1f
            1f + c3 * x * x * x + c1 * x * x
        }
        else -> TimeInterpolator { t -> 1f - (1f - t).pow(3) }
    }

    /**
     * Apply Bank11_Effects animType (1..11) with optional durationMs override and easing.
     */
    fun apply(view: View, animType: Int, durationMs: Int = 0, easing: Int = -1, dpScale: Float = 1f) {
        activeAnimators.remove(view)?.cancel()
        if (animType <= 0) return

        val dur = { fallback: Long -> if (durationMs > 0) durationMs.toLong() else fallback }
        val slideOffset = 24f * dpScale
        val bounceOffset = 8f * dpScale

        val animator: Animator? = when (animType) {
            1 -> ObjectAnimator.ofFloat(view, View.ROTATION, 0f, 360f).apply {
                duration = dur(1000L)
                repeatCount = ValueAnimator.INFINITE
                interpolator = if (easing >= 0) interpolatorFor(easing) else LinearInterpolator()
            }
            2 -> ObjectAnimator.ofFloat(view, View.ALPHA, 1f, 0.35f).apply {
                duration = dur(1000L)
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
                if (easing >= 0) interpolator = interpolatorFor(easing)
            }
            3 -> ObjectAnimator.ofFloat(view, View.TRANSLATION_Y, 0f, -bounceOffset).apply {
                duration = dur(500L)
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
                if (easing >= 0) interpolator = interpolatorFor(easing)
            }
            4 -> AnimatorSet().apply {
                val sx = ObjectAnimator.ofFloat(view, View.SCALE_X, 1f, 1.35f).apply {
                    repeatCount = ValueAnimator.INFINITE
                }
                val sy = ObjectAnimator.ofFloat(view, View.SCALE_Y, 1f, 1.35f).apply {
                    repeatCount = ValueAnimator.INFINITE
                }
                val alpha = ObjectAnimator.ofFloat(view, View.ALPHA, 1f, 0.15f).apply {
                    repeatCount = ValueAnimator.INFINITE
                }
                playTogether(sx, sy, alpha)
                duration = dur(1000L)
                interpolator = interpolatorFor(if (easing >= 0) easing else 1)
            }
            5 -> ObjectAnimator.ofFloat(view, View.ROTATION, 0f, -15f, 15f, -10f, 10f, -5f, 5f, 0f).apply {
                duration = dur(800L)
                repeatCount = ValueAnimator.INFINITE
                if (easing >= 0) interpolator = interpolatorFor(easing)
            }
            6 -> AnimatorSet().apply {
                val sx = ObjectAnimator.ofFloat(view, View.SCALE_X, 1f, 1.15f, 1f, 1.12f, 1f).apply {
                    repeatCount = ValueAnimator.INFINITE
                }
                val sy = ObjectAnimator.ofFloat(view, View.SCALE_Y, 1f, 1.15f, 1f, 1.12f, 1f).apply {
                    repeatCount = ValueAnimator.INFINITE
                }
                playTogether(sx, sy)
                duration = dur(1200L)
                if (easing >= 0) interpolator = interpolatorFor(easing)
            }
            7 -> slideFade(view, View.TRANSLATION_X, -slideOffset, dur(300L), easing)
            8 -> slideFade(view, View.TRANSLATION_Y, slideOffset, dur(300L), easing)
            9 -> slideFade(view, View.TRANSLATION_Y, -slideOffset, dur(300L), easing)
            10 -> slideFade(view, View.TRANSLATION_X, slideOffset, dur(300L), easing)
            11 -> ObjectAnimator.ofFloat(view, View.ALPHA, 0f, 1f).apply {
                duration = dur(300L)
                interpolator = interpolatorFor(if (easing >= 0) easing else 1)
            }
            12 -> ObjectAnimator.ofFloat(
                view, View.TRANSLATION_X,
                0f, -10f * dpScale, 10f * dpScale, -8f * dpScale, 8f * dpScale, -4f * dpScale, 4f * dpScale, 0f
            ).apply {
                duration = dur(400L)
                interpolator = interpolatorFor(if (easing >= 0) easing else 0)
            }
            13 -> ObjectAnimator.ofFloat(view, View.ROTATION, 0f, -6f, 6f, -6f, 6f, 0f).apply {
                duration = dur(500L)
                repeatCount = ValueAnimator.INFINITE
                if (easing >= 0) interpolator = interpolatorFor(easing)
            }
            14 -> scaleFade(view, 0.85f, 1f, 0f, 1f, dur(250L), if (easing >= 0) easing else 5)
            15 -> scaleFade(view, 1f, 0.85f, 1f, 0f, dur(200L), if (easing >= 0) easing else 2)
            16 -> ObjectAnimator.ofFloat(view, View.ALPHA, 1f, 0f).apply {
                duration = dur(250L)
                interpolator = interpolatorFor(if (easing >= 0) easing else 1)
            }
            else -> null
        }

        if (animator != null) {
            activeAnimators[view] = animator
            animator.start()
        }
    }

    private fun scaleFade(
        view: View,
        s0: Float,
        s1: Float,
        a0: Float,
        a1: Float,
        durationMs: Long,
        easing: Int
    ): AnimatorSet = AnimatorSet().apply {
        val sx = ObjectAnimator.ofFloat(view, View.SCALE_X, s0, s1)
        val sy = ObjectAnimator.ofFloat(view, View.SCALE_Y, s0, s1)
        val alpha = ObjectAnimator.ofFloat(view, View.ALPHA, a0, a1)
        playTogether(sx, sy, alpha)
        duration = durationMs
        interpolator = interpolatorFor(easing)
    }

    private fun slideFade(
        view: View,
        prop: android.util.Property<View, Float>,
        startOffset: Float,
        durationMs: Long,
        easing: Int
    ): AnimatorSet = AnimatorSet().apply {
        val move = ObjectAnimator.ofFloat(view, prop, startOffset, 0f)
        val fade = ObjectAnimator.ofFloat(view, View.ALPHA, 0f, 1f)
        playTogether(move, fade)
        duration = durationMs
        interpolator = interpolatorFor(if (easing >= 0) easing else 1)
    }
}
