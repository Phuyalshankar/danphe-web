package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import android.view.Surface
import android.view.SurfaceView

/**
 * MediaRingDriver.kt (Core Thin Loader — 48 lines)
 *
 * Delegates Audio & Zero-WebRTC Video Calling to optional `packs/titan-rtc` via reflection.
 * - Included by default (or -Prtc=true): full Audio + 30fps Video Call over UDP 9093 ('TU').
 * - Excluded with `-Prtc=false`: 0 bytes of RTC code in APK, safe no-op for ERP/shop apps.
 */
class MediaRingDriver(private val context: Context) {

    companion object {
        private const val BOOT_CLASS = "org.danphe.rtc.TitanRtcBootstrap"
        @Volatile private var bootCls: Class<*>? = null
        @Volatile private var resolved = false

        private fun resolve(): Class<*>? {
            if (resolved) return bootCls
            resolved = true
            bootCls = try { Class.forName(BOOT_CLASS) } catch (_: ClassNotFoundException) { null }
            return bootCls
        }

        fun bindRemoteVideoView(view: SurfaceView) {
            try { resolve()?.getMethod("bindRemoteVideoView", SurfaceView::class.java)?.invoke(null, view) } catch (_: Throwable) {}
        }

        fun bindLocalPreviewView(view: SurfaceView) {
            try { resolve()?.getMethod("bindLocalPreviewView", SurfaceView::class.java)?.invoke(null, view) } catch (_: Throwable) {}
        }
    }

    fun initialize() {
        try {
            val cls = resolve() ?: return
            cls.getMethod("initialize", Context::class.java).invoke(null, context)
            Log.i("MediaRingDriver", "packs/titan-rtc module activated cleanly")
        } catch (t: Throwable) {
            Log.w("MediaRingDriver", "titan-rtc init notice: ${t.message}")
        }
    }

    fun attachDisplaySurface(surface: Surface) {
        try { resolve()?.getMethod("attachDisplaySurface", Surface::class.java)?.invoke(null, surface) } catch (_: Throwable) {}
    }

    fun stopPipeline() {
        try { resolve()?.getMethod("stop")?.invoke(null) } catch (_: Throwable) {}
    }
}
