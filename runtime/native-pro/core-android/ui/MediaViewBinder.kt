package org.danphe.nativepro.ui

import android.content.Context
import android.net.Uri
import android.widget.ImageView
import android.widget.MediaController
import android.widget.VideoView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.NativeImageLoader
import org.danphe.nativepro.drivers.TitanAssetLoader
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta

/**
 * MediaViewBinder.kt
 * Danphe-Native Pro
 *
 * Binds VideoView and ImageView leaves to the register highway:
 *  - runtime source (int, slot 0) and sticky string source (int, target slot)
 *  - asset/URI resolution for local files (no JSON, no regex)
 * Extracted from MainActivity.kt so Rule 1 (<= 1000 lines) holds by design.
 *
 * 100% REGEX-FREE, 100% ZERO-JSON. STRICTLY <= 1000 LINES.
 */
class MediaViewBinder(private val context: Context) {

    fun bindVideo(view: VideoView, meta: ComponentMeta?, header: ComponentHeader24) {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0

        val controller = MediaController(context)
        controller.setAnchorView(view)
        view.setMediaController(controller)

        if (meta != null && meta.text.isNotEmpty()) {
            val src = meta.text.trim()
            if (src.startsWith("http", true) ||
                src.startsWith("content:", true) ||
                src.startsWith("file:", true)
            ) {
                view.setVideoURI(Uri.parse(src))
                view.start()
            } else {
                TitanAssetLoader.resolveFilePathAsync(context, src) { localPath ->
                    if (localPath != null) {
                        view.post {
                            view.setVideoPath(localPath)
                            view.start()
                        }
                    }
                }
            }
        }

        if (rxReg > 0) {
            TitanBus.rxStringSticky(rxReg, rxSlot) { uriStr ->
                if (uriStr.isNotEmpty()) {
                    view.post {
                        view.setVideoURI(Uri.parse(uriStr))
                        view.start()
                    }
                }
            }
            TitanBus.rx(rxReg, 0) { cmd ->
                view.post {
                    when (cmd) {
                        1 -> view.start()
                        2 -> if (view.canPause()) view.pause()
                        3 -> view.stopPlayback()
                    }
                }
            }
        }
    }

    fun bindImage(view: ImageView, meta: ComponentMeta?, header: ComponentHeader24) {
        view.scaleType = ImageView.ScaleType.FIT_CENTER
        view.adjustViewBounds = true

        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0

        val rawSrc = meta?.text?.trim() ?: ""
        val act = meta?.action?.trim() ?: ""
        if (act.startsWith("vdisk:tail:")) {
            val segs = act.substring("vdisk:tail:".length).split("|")
            val tail = segs.firstOrNull()?.trim().orEmpty()
            var scope = org.danphe.nativepro.drivers.TitanVdiskManager.VIS_PRIVATE
            var pickerEnabled = false
            for (i in 1 until segs.size) {
                val kv = segs[i]
                when {
                    kv.startsWith("scope=") -> scope = org.danphe.nativepro.drivers.TitanVdiskManager.parseScope(kv.substring(6))
                    kv == "picker=1" || kv == "picker=true" -> pickerEnabled = true
                }
            }
            if (tail.isNotEmpty()) {
                view.scaleType = ImageView.ScaleType.CENTER_CROP
                // Hydrate latest from media.vdisk, falling back to dummy src if none exists
                java.util.concurrent.Executors.newSingleThreadExecutor().execute {
                    val latestUri = org.danphe.nativepro.drivers.TitanVdiskManager.resolveLatestUri(context, tail)
                    val toLoad = latestUri ?: rawSrc
                    if (toLoad.isNotEmpty()) {
                        view.post { NativeImageLoader.load(view, toLoad) }
                    }
                }
                org.danphe.nativepro.drivers.TitanVdiskManager.onTailUpdated(tail) { _, diskUri ->
                    view.post { NativeImageLoader.load(view, diskUri) }
                }
                if (pickerEnabled) {
                    view.isClickable = true
                    view.setOnClickListener {
                        val actCtx = context as? android.app.Activity
                        if (actCtx != null) {
                            org.danphe.nativepro.drivers.TitanVdiskManager.openPicker(
                                actCtx, tail, scope, "image", rxReg, rxSlot
                            )
                        }
                    }
                }
            }
        } else if (rawSrc.startsWith("http", ignoreCase = true) ||
            rawSrc.startsWith("disk://", ignoreCase = true) ||
            rawSrc.startsWith("assets/", ignoreCase = true)
        ) {
            NativeImageLoader.load(view, rawSrc)
        }
        if (rxReg > 0) {
            TitanBus.rxStringSticky(rxReg, rxSlot) { url ->
                if (url.isNotEmpty()) {
                    NativeImageLoader.load(view, url)
                }
            }
            if (meta != null && meta.action.startsWith("key:")) {
                val keyName = meta.action.substring(4).trim()
                TitanBus.rxKeySticky(rxReg, keyName) { url ->
                    if (url.isNotEmpty()) {
                        NativeImageLoader.load(view, url)
                    }
                }
            }
        }
    }
}
