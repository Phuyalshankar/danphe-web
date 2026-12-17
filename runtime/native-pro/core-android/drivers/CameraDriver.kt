package org.danphe.nativepro.drivers

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Bundle
import android.provider.MediaStore
import android.view.Surface
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean

/**
 * CameraDriver.kt
 * Danphe-Native Pro — Product-Neutral Hardware Camera & 60fps MediaCodec Video Driver
 *
 * Upgraded from danphe-telecom tuned pipeline (zero pack symbols):
 *  - Intent capture via RegSymbols.CAMERA (0x0101) Slot 0 (0=Stop, 1=Back, 2=Front)
 *  - Instant keyframe request via RegSymbols.CAMERA Slot 2 (1=Keyframe) or injected reg
 *  - Hardware H.265 (HEVC) encoder with automatic H.264 (AVC) fallback
 *  - Config (VPS/SPS/PPS) + PTS + Raw NAL streaming callbacks
 *  - Direct Hardware Surface Decoder for zero-copy 60fps remote playback
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class CameraDriver(
    private val context: Context,
    private val telemetryRegs: VideoTelemetryRegs = VideoTelemetryRegs()
) {
    data class VideoTelemetryRegs(
        val keyframeReqReg: Int = 0,
        val videoEnabledReg: Int = 0,
        val videoCodecReg: Int = 0,
        val videoWidthReg: Int = 0,
        val videoHeightReg: Int = 0,
        val videoFpsReg: Int = 0,
        val configReadyReg: Int = 0,
        val videoPtsMsReg: Int = 0,
        val remoteSurfaceReadyReg: Int = 0
    )

    companion object {
        private const val BANK = "CameraDriver"
        const val CODEC_AVC = 4
        const val CODEC_HEVC = 5
        const val SLOT_KEYFRAME_REQ = 2
    }

    private var isRunning = false
    private var currentFacing = CameraCharacteristics.LENS_FACING_BACK
    private var encoder: MediaCodec? = null
    private var decoder: MediaCodec? = null
    private val encoding = AtomicBoolean(false)

    var onEncodedConfig: ((codecId: Int, configBytes: ByteArray) -> Unit)? = null
    var onEncodedFrame: ((codecId: Int, nalBytes: ByteArray, ptsMs: Int, isKeyframe: Boolean) -> Unit)? = null

    fun initialize() {
        TitanBus.rxTagged(RegSymbols.CAMERA, RegSymbols.SLOT_STATE, BANK) { mode ->
            when (mode) {
                0 -> stopCamera()
                1 -> startCamera(CameraCharacteristics.LENS_FACING_BACK)
                2 -> startCamera(CameraCharacteristics.LENS_FACING_FRONT)
            }
        }
        TitanBus.rxTagged(RegSymbols.CAMERA, SLOT_KEYFRAME_REQ, BANK) { req ->
            if (req == 1) requestInstantKeyframe()
        }
        if (telemetryRegs.keyframeReqReg > 0) {
            TitanBus.rxTagged(telemetryRegs.keyframeReqReg, 0, BANK) { req ->
                if (req == 1) requestInstantKeyframe()
            }
        }
    }

    /**
     * Starts hardware H.265 (HEVC) encoder with automatic H.264 (AVC) fallback
     * and returns its input Surface for Camera2 / MediaProjection.
     */
    fun startVideoEncoder(
        width: Int = 1280,
        height: Int = 720,
        fps: Int = 60,
        bitrateBps: Int = 2_000_000,
        preferHevc: Boolean = true
    ): Surface? {
        stopVideoEncoder()
        val mime = if (preferHevc) MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
        val codecId = if (preferHevc) CODEC_HEVC else CODEC_AVC
        return try {
            val fmt = MediaFormat.createVideoFormat(mime, width, height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, fps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            val mc = MediaCodec.createEncoderByType(mime)
            mc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            val surface = mc.createInputSurface()
            mc.start()
            encoder = mc
            encoding.set(true)

            emitTelemetry(telemetryRegs.videoEnabledReg, 1)
            emitTelemetry(telemetryRegs.videoCodecReg, codecId)
            emitTelemetry(telemetryRegs.videoWidthReg, width)
            emitTelemetry(telemetryRegs.videoHeightReg, height)
            emitTelemetry(telemetryRegs.videoFpsReg, fps)
            SisoRingTracer.record("CAM_ENC", RegSymbols.CAMERA, codecId, "${width}x${height}@$fps", BANK)

            Thread({ drainEncoder(mc, codecId) }, "DanpheVideoEncoder").start()
            surface
        } catch (t: Throwable) {
            SisoRingTracer.logBankError(BANK, RegSymbols.CAMERA, codecId, t)
            if (preferHevc) startVideoEncoder(width, height, fps, bitrateBps, false) else null
        }
    }

    /** Pack-compatible alias. */
    fun startScrcpyEncoder(
        width: Int = 1280,
        height: Int = 720,
        fps: Int = 60,
        bitrateBps: Int = 2_000_000,
        preferHevc: Boolean = true
    ): Surface? = startVideoEncoder(width, height, fps, bitrateBps, preferHevc)

    private fun drainEncoder(mc: MediaCodec, codecId: Int) {
        val info = MediaCodec.BufferInfo()
        while (encoding.get()) {
            val idx = try { mc.dequeueOutputBuffer(info, 10_000) } catch (_: Throwable) { break }
            if (idx >= 0) {
                val outBuf: ByteBuffer? = mc.getOutputBuffer(idx)
                if (outBuf != null && info.size > 0) {
                    outBuf.position(info.offset)
                    outBuf.limit(info.offset + info.size)
                    val bytes = ByteArray(info.size)
                    outBuf.get(bytes)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                        emitTelemetry(telemetryRegs.configReadyReg, 1)
                        onEncodedConfig?.invoke(codecId, bytes)
                    } else {
                        val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                        val ptsMs = (info.presentationTimeUs / 1000L).toInt()
                        emitTelemetry(telemetryRegs.videoPtsMsReg, ptsMs)
                        onEncodedFrame?.invoke(codecId, bytes, ptsMs, isKey)
                    }
                }
                try { mc.releaseOutputBuffer(idx, false) } catch (_: Throwable) {}
            }
        }
    }

    fun requestInstantKeyframe() {
        val mc = encoder ?: return
        try {
            val b = Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }
            mc.setParameters(b)
        } catch (_: Throwable) {}
    }

    fun startRemoteDecoder(surface: Surface, width: Int = 1280, height: Int = 720, codecId: Int = CODEC_HEVC) {
        stopRemoteDecoder()
        val mime = if (codecId == CODEC_HEVC) MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
        try {
            val fmt = MediaFormat.createVideoFormat(mime, width, height)
            val mc = MediaCodec.createDecoderByType(mime)
            mc.configure(fmt, surface, null, 0)
            mc.start()
            decoder = mc
            emitTelemetry(telemetryRegs.remoteSurfaceReadyReg, 1)
        } catch (t: Throwable) {
            SisoRingTracer.logBankError(BANK, RegSymbols.CAMERA, codecId, t)
        }
    }

    fun feedRemoteNal(nalBytes: ByteArray, ptsUs: Long, isConfig: Boolean = false) {
        val mc = decoder ?: return
        try {
            val inIdx = mc.dequeueInputBuffer(5_000)
            if (inIdx >= 0) {
                val buf = mc.getInputBuffer(inIdx) ?: return
                buf.clear()
                buf.put(nalBytes)
                val flags = if (isConfig) MediaCodec.BUFFER_FLAG_CODEC_CONFIG else 0
                mc.queueInputBuffer(inIdx, 0, nalBytes.size, ptsUs, flags)
            }
            val info = MediaCodec.BufferInfo()
            var outIdx = mc.dequeueOutputBuffer(info, 0)
            while (outIdx >= 0) {
                mc.releaseOutputBuffer(outIdx, true)
                outIdx = mc.dequeueOutputBuffer(info, 0)
            }
        } catch (_: Throwable) {}
    }

    fun isEncoderRunning(): Boolean = encoding.get()

    private fun emitTelemetry(reg: Int, value: Int) {
        if (reg > 0) TitanBus.tx(reg, 0, value, BANK)
    }

    private fun startCamera(facing: Int) {
        currentFacing = facing
        isRunning = true
        val act = context as? Activity ?: return
        try {
            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            act.startActivityForResult(intent, IntentDriver.REQ_CAMERA_CAPTURE)
        } catch (_: Throwable) {}
    }

    private fun stopCamera() {
        isRunning = false
        stopVideoEncoder()
        stopRemoteDecoder()
    }

    fun stopVideoEncoder() {
        encoding.set(false)
        try { encoder?.stop() } catch (_: Throwable) {}
        try { encoder?.release() } catch (_: Throwable) {}
        encoder = null
    }

    /** Pack-compatible alias. */
    fun stopScrcpyEncoder() = stopVideoEncoder()

    fun stopRemoteDecoder() {
        try { decoder?.stop() } catch (_: Throwable) {}
        try { decoder?.release() } catch (_: Throwable) {}
        decoder = null
    }

    fun release() {
        stopCamera()
    }
}
