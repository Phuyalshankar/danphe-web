package org.danphe.nativepro.ui

import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import android.view.Gravity
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.MediaController
import android.widget.TextView
import android.widget.VideoView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.DanpheIconEngine

/**
 * GalleryFullscreenViewer.kt
 * Danphe-Native Pro
 *
 * True edge-to-edge fullscreen native Dialog viewer for gallery photos & videos
 * with pinch-to-zoom on images and native MediaController on videos.
 *
 * Product-neutral port of the telecom pack viewer:
 *  - no pack registers: the preview telemetry register is injected (previewReg),
 *  - no pack media bank: the caller supplies preload()/loadImg(),
 *  - the view tree is identical (FrameLayout + VideoView/ZoomImageView + top bar + caption).
 */
object GalleryFullscreenViewer {
    private var activeDialog: Dialog? = null

    fun show(
        activity: Activity,
        path: String,
        caption: String,
        loadImg: (ImageView) -> Unit,
        onDownload: () -> Unit,
        onDelete: () -> Unit,
        previewReg: Int = 0,
        previewBank: String = "Gallery",
        preload: ((String, Int) -> Bitmap?)? = null
    ) {
        if (path.isEmpty() || activity.isFinishing) return
        activeDialog?.dismiss()

        val dp = { v: Int -> (v * activity.resources.displayMetrics.density).toInt() }
        val lower = path.lowercase()
        val isVideo = lower.endsWith(".mp4") || lower.endsWith(".mkv") ||
            lower.endsWith(".webm") || lower.endsWith(".mov") || lower.contains("/public/video/")

        val root = FrameLayout(activity).apply {
            setBackgroundColor(Color.BLACK)
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }

        var videoView: VideoView? = null
        if (isVideo) {
            val vv = VideoView(activity).apply {
                layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER)
                val mc = MediaController(activity)
                mc.setAnchorView(this)
                setMediaController(mc)
                setOnPreparedListener { mp -> mp.isLooping = true; start() }
                setVideoURI(Uri.parse(path))
                start()
            }
            videoView = vv
            root.addView(vv)
        } else {
            val iv = ZoomImageView(activity).apply {
                layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            }
            val bmp = preload?.invoke(path, 1600)
            if (bmp != null) {
                iv.setImageBitmap(bmp)
            } else {
                loadImg(iv)
            }
            root.addView(iv)
        }

        val topBar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(16), dp(12), dp(12))
            setBackgroundColor(0x88000000.toInt())
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP)
        }

        val iconSize = dp(20)
        val mkBtn = { name: String, pathData: String, bg: Int, onClick: () -> Unit ->
            ImageView(activity).apply {
                val d = DanpheIconEngine.getIconDrawable(activity, name, Color.WHITE, iconSize)
                    ?: DanpheIconEngine.createDrawableFromPath(pathData, Color.WHITE, iconSize)
                setImageDrawable(d)
                scaleType = ImageView.ScaleType.CENTER
                setPadding(dp(10), dp(10), dp(10), dp(10))
                setBackgroundColor(bg)
                layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)).apply { marginEnd = dp(8) }
                setOnClickListener { onClick() }
            }
        }

        val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        topBar.addView(mkBtn("back_arrow", "M19 12H5 M12 19l-7-7 7-7", 0x661E293B) { dialog.dismiss() })
        topBar.addView(View(activity).apply { layoutParams = LinearLayout.LayoutParams(0, 1, 1f) })
        topBar.addView(mkBtn("download", "M12 3v12 M7 10l5 5 5-5 M5 19h14", 0xCC059669.toInt()) { onDownload() })
        topBar.addView(mkBtn("trash", "M3 6h18 M8 6V4h8v2 M6 6l1 14h10l1-14", 0xCCE11D48.toInt()) { onDelete(); dialog.dismiss() })
        root.addView(topBar)

        if (caption.isNotEmpty()) {
            val capTv = TextView(activity).apply {
                text = caption
                setTextColor(Color.WHITE)
                textSize = 13f
                setPadding(dp(16), dp(12), dp(16), dp(20))
                setBackgroundColor(0x88000000.toInt())
                layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM)
            }
            root.addView(capTv)
        }

        dialog.setContentView(root)
        dialog.setOnDismissListener {
            runCatching { videoView?.stopPlayback() }
            if (activeDialog === dialog) activeDialog = null
            if (previewReg != 0) TitanBus.tx(previewReg, 0, 0, previewBank)
        }
        activeDialog = dialog
        dialog.show()
    }

    fun dismiss() {
        activeDialog?.dismiss()
        activeDialog = null
    }

    private class ZoomImageView(ctx: android.content.Context) : ImageView(ctx) {
        private var fitScale = 1f
        private var curScale = 1f
        private val maxScale = 5f
        private val matrixZoom = Matrix()
        private val savedMatrix = Matrix()
        private var lastX = 0f
        private var lastY = 0f
        private var dragging = false
        private var fitted = false

        private val detector = ScaleGestureDetector(ctx, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(d: ScaleGestureDetector): Boolean {
                if (!fitted) resetToFit()
                var factor = d.scaleFactor
                val target = curScale * factor
                val minS = fitScale
                val maxS = fitScale * maxScale
                if (target > maxS) factor = maxS / curScale
                else if (target < minS) factor = minS / curScale
                curScale *= factor
                matrixZoom.postScale(factor, factor, d.focusX, d.focusY)
                clampTranslation()
                imageMatrix = matrixZoom
                return true
            }
        })

        private val tapDetector = android.view.GestureDetector(ctx, object : android.view.GestureDetector.SimpleOnGestureListener() {
            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (!fitted) resetToFit()
                if (curScale > fitScale * 1.25f) {
                    resetToFit()
                } else {
                    val target = fitScale * 2.5f
                    val factor = target / curScale
                    curScale = target
                    matrixZoom.postScale(factor, factor, e.x, e.y)
                    clampTranslation()
                    imageMatrix = matrixZoom
                }
                return true
            }
        })

        init { scaleType = ScaleType.MATRIX }

        private fun resetToFit() {
            val d = drawable ?: return
            val vw = width.toFloat()
            val vh = height.toFloat()
            val dw = d.intrinsicWidth.toFloat()
            val dh = d.intrinsicHeight.toFloat()
            if (vw <= 0f || vh <= 0f || dw <= 0f || dh <= 0f) return
            fitScale = minOf(vw / dw, vh / dh)
            curScale = fitScale
            matrixZoom.reset()
            matrixZoom.postScale(fitScale, fitScale)
            matrixZoom.postTranslate((vw - dw * fitScale) / 2f, (vh - dh * fitScale) / 2f)
            imageMatrix = matrixZoom
            fitted = true
        }

        private fun clampTranslation() {
            val d = drawable ?: return
            val vw = width.toFloat()
            val vh = height.toFloat()
            val vals = FloatArray(9)
            matrixZoom.getValues(vals)
            val cw = d.intrinsicWidth * vals[Matrix.MSCALE_X]
            val ch = d.intrinsicHeight * vals[Matrix.MSCALE_Y]
            var dx = 0f
            var dy = 0f
            if (cw <= vw) dx = (vw - cw) / 2f - vals[Matrix.MTRANS_X]
            else if (vals[Matrix.MTRANS_X] > 0f) dx = -vals[Matrix.MTRANS_X]
            else if (vals[Matrix.MTRANS_X] + cw < vw) dx = vw - (vals[Matrix.MTRANS_X] + cw)
            if (ch <= vh) dy = (vh - ch) / 2f - vals[Matrix.MTRANS_Y]
            else if (vals[Matrix.MTRANS_Y] > 0f) dy = -vals[Matrix.MTRANS_Y]
            else if (vals[Matrix.MTRANS_Y] + ch < vh) dy = vh - (vals[Matrix.MTRANS_Y] + ch)
            if (dx != 0f || dy != 0f) matrixZoom.postTranslate(dx, dy)
        }

        override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
            super.onLayout(changed, left, top, right, bottom)
            if (changed || !fitted) resetToFit()
        }

        override fun setImageDrawable(drawable: android.graphics.drawable.Drawable?) {
            super.setImageDrawable(drawable)
            fitted = false
            post { resetToFit() }
        }

        override fun onTouchEvent(event: MotionEvent): Boolean {
            detector.onTouchEvent(event)
            tapDetector.onTouchEvent(event)
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    savedMatrix.set(matrixZoom)
                    lastX = event.x
                    lastY = event.y
                    dragging = true
                }
                MotionEvent.ACTION_POINTER_DOWN -> dragging = false
                MotionEvent.ACTION_MOVE -> {
                    if (dragging && !detector.isInProgress && curScale > fitScale * 1.01f) {
                        matrixZoom.set(savedMatrix)
                        matrixZoom.postTranslate(event.x - lastX, event.y - lastY)
                        clampTranslation()
                        imageMatrix = matrixZoom
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> dragging = false
            }
            return true
        }
    }
}
