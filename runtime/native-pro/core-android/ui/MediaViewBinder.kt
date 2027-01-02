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

        if (rxReg == org.danphe.nativepro.drivers.RegSymbols.VIDEO_OUT) {
            view.tag = "titan_live_surface"
            view.background = null
            view.requestLayout()
            org.danphe.nativepro.drivers.MediaRingDriver.bindRemoteVideoView(view)
            return
        }
        if (rxReg == org.danphe.nativepro.drivers.RegSymbols.VIDEO_IN) {
            view.tag = "titan_live_surface"
            view.background = null
            view.requestLayout()
            org.danphe.nativepro.drivers.MediaRingDriver.bindLocalPreviewView(view)
            return
        }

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
        val isRound = header.radius >= 100
        view.scaleType = if (isRound) ImageView.ScaleType.CENTER_CROP else ImageView.ScaleType.FIT_CENTER
        view.adjustViewBounds = !isRound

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
                val isProfileViewer = (rxReg == org.danphe.nativepro.drivers.RegSymbols.REG_PROFILE_VIEW_IMG)
                view.scaleType = ImageView.ScaleType.CENTER_CROP
                if (!isProfileViewer) {
                    // Pure Disk -> SISO (0x0310): hydrate own media.vdisk directly, zero HTTP/KV hacks
                    java.util.concurrent.Executors.newSingleThreadExecutor().execute {
                        val latestUri = org.danphe.nativepro.drivers.TitanVdiskManager.resolveLatestUri(context, tail)
                            ?: if (tail.equals("profile", true)) {
                                org.danphe.nativepro.drivers.TitanDeviceManager.savedAvatar.ifBlank {
                                    try { org.danphe.nativepro.drivers.TitanCppDiskBridge.nativeGetKV("sys:ownAvatar")?.trim().orEmpty() } catch (_: Exception) { "" }
                                }.ifEmpty { null }
                            } else null
                        val toLoad = latestUri ?: rawSrc
                        if (toLoad.isNotEmpty()) {
                            view.post { NativeImageLoader.load(view, toLoad, rawSrc.ifEmpty { null }) }
                        }
                    }
                    org.danphe.nativepro.drivers.TitanVdiskManager.onTailUpdated(tail) { _, diskUri ->
                        view.post { NativeImageLoader.load(view, diskUri, rawSrc.ifEmpty { null }) }
                    }
                } else if (rawSrc.isNotEmpty()) {
                    NativeImageLoader.load(view, rawSrc)
                }
                if (pickerEnabled) {
                    view.isClickable = true
                    view.setOnClickListener {
                        if (isProfileViewer && TitanBus.getLastInt(org.danphe.nativepro.drivers.RegSymbols.REG_ROLE_IS_SELF, 0, 1) == 0) {
                            android.widget.Toast.makeText(context, "Read-only peer profile", android.widget.Toast.LENGTH_SHORT).show()
                            return@setOnClickListener
                        }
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
            rawSrc.startsWith("/assets/", ignoreCase = true) ||
            rawSrc.startsWith("assets/", ignoreCase = true)
        ) {
            NativeImageLoader.load(view, rawSrc)
            if (!isRound) {
                view.isClickable = true
                view.setOnClickListener {
                    val actCtx = context as? android.app.Activity ?: return@setOnClickListener
                    GalleryFullscreenViewer.show(
                        activity = actCtx,
                        path = rawSrc,
                        caption = "",
                        loadImg = { target ->
                            val d = view.drawable
                            if (d != null) target.setImageDrawable(d)
                            else NativeImageLoader.load(target, rawSrc)
                        },
                        onDownload = {},
                        onDelete = {}
                    )
                }
            }
        }
        if (rxReg > 0) {
            TitanBus.rxStringSticky(rxReg, rxSlot) { url ->
                val toLoad = url.ifEmpty { rawSrc }
                if (toLoad.isNotEmpty()) {
                    NativeImageLoader.load(view, toLoad, rawSrc.ifEmpty { null })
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
