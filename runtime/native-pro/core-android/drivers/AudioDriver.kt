package org.danphe.nativepro.drivers

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.speech.tts.TextToSpeech
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import java.util.Locale
import kotlin.math.sqrt

/**
 * AudioDriver.kt
 * Danphe-Native Pro — Product-Neutral Audio, Volume & Voice Capture Driver
 *
 * Upgraded from danphe-telecom tuned pipeline (zero pack symbols):
 *  - System Volume & Mute Control (RegSymbols.AUDIO_MIC 0x0102 Slots 0..1, 0x4000, 0x4403)
 *  - Speakerphone routing (0x0102 Slot 2) & Voice Capture toggle (0x0102 Slot 3)
 *  - VOICE_COMMUNICATION AudioRecord with Hardware AcousticEchoCanceler + NoiseSuppressor
 *  - Real-time 20ms PCM16 mono RMS + VAD (rms >= 450) emitted on 0x0102 Slots 4..5
 *    plus optional pack-injected AudioTelemetryRegs
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
class AudioDriver(
    private val context: Context,
    private val telemetryRegs: AudioTelemetryRegs = AudioTelemetryRegs()
) {
    data class AudioTelemetryRegs(
        val micMuteReg: Int = 0,
        val speakerphoneReg: Int = 0,
        val hwAecEnabledReg: Int = 0,
        val hwNsEnabledReg: Int = 0,
        val micRmsReg: Int = 0,
        val vadSpeechReg: Int = 0
    )

    companion object {
        private const val BANK = "AudioDriver"
        const val SLOT_SPEAKERPHONE = 2
        const val SLOT_VOICE_CAPTURE = 3
        const val SLOT_MIC_RMS = 4
        const val SLOT_VAD_SPEECH = 5
        const val VAD_RMS_THRESHOLD = 450
    }

    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private var audioRecord: AudioRecord? = null
    private var aec: AcousticEchoCanceler? = null
    private var ns: NoiseSuppressor? = null
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    @Volatile private var capturing = false

    var onPcmFrame: ((pcm: ByteArray, vadSpeech: Boolean, rms: Int) -> Unit)? = null

    fun getCaptureSessionId(): Int = audioRecord?.audioSessionId ?: 0
    fun isCapturing(): Boolean = capturing

    fun initialize() {
        val am = audioManager ?: return

        val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val curVol = am.getStreamVolume(AudioManager.STREAM_MUSIC)
        val initPct = ((curVol.toFloat() / maxVol) * 100f).toInt().coerceIn(0, 100)
        TitanBus.tx(RegSymbols.AUDIO_MIC, RegSymbols.SLOT_PRIMARY, initPct, BANK)
        TitanBus.tx(RegSymbols.REG_GAUGE_VOLUME_LEVEL, 0, initPct, BANK)

        TitanBus.rxTagged(RegSymbols.AUDIO_MIC, RegSymbols.SLOT_STATE, BANK) { muteState ->
            try { am.isMicrophoneMute = (muteState == 1) } catch (_: Throwable) {}
        }
        TitanBus.rxTagged(RegSymbols.AUDIO_MIC, SLOT_SPEAKERPHONE, BANK) { spk ->
            try { am.isSpeakerphoneOn = (spk == 1) } catch (_: Throwable) {}
        }
        TitanBus.rxTagged(RegSymbols.AUDIO_MIC, SLOT_VOICE_CAPTURE, BANK) { cmd ->
            if (cmd == 1) startVoiceCapture() else stopVoiceCapture()
        }

        if (telemetryRegs.micMuteReg > 0) {
            TitanBus.rxTagged(telemetryRegs.micMuteReg, 0, BANK) { muteState ->
                try { am.isMicrophoneMute = (muteState == 1) } catch (_: Throwable) {}
            }
        }
        if (telemetryRegs.speakerphoneReg > 0) {
            TitanBus.rxTagged(telemetryRegs.speakerphoneReg, 0, BANK) { spk ->
                try { am.isSpeakerphoneOn = (spk == 1) } catch (_: Throwable) {}
            }
        }

        val applyVolume = { volPercent: Int ->
            try {
                val pct = volPercent.coerceIn(0, 100)
                val target = ((pct / 100f) * maxVol).toInt().coerceIn(0, maxVol)
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI)
                TitanBus.tx(RegSymbols.REG_GAUGE_VOLUME_LEVEL, 0, pct, BANK)
            } catch (_: Throwable) {}
        }

        TitanBus.rxTagged(RegSymbols.AUDIO_MIC, RegSymbols.SLOT_PRIMARY, BANK, applyVolume)
        TitanBus.rxTagged(RegSymbols.REG_AUDIO_MASTER_VOL, 0, BANK, applyVolume)
        initSpeechAlerts()
    }

    private fun initSpeechAlerts() {
        try {
            tts = TextToSpeech(context.applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    tts?.language = Locale.US
                    ttsReady = true
                }
            }
        } catch (_: Throwable) {}
        TitanBus.rxString(RegSymbols.AUDIO_FILE_URI, 1) { msg ->
            if (msg.isNotBlank()) speakAlert(msg)
        }
    }

    fun speakAlert(message: String) {
        val clean = if (message.startsWith("say:")) message.substring(4).trim() else message.trim()
        if (clean.isEmpty()) return
        if (ttsReady) {
            try {
                tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "danphe_alert")
                return
            } catch (_: Throwable) {}
        }
        try {
            ToneGenerator(AudioManager.STREAM_ALARM, 85).startTone(ToneGenerator.TONE_PROP_BEEP2, 250)
        } catch (_: Throwable) {}
    }

    @SuppressLint("MissingPermission")
    fun startVoiceCapture(sampleRate: Int = 16000) {
        if (capturing) return
        val am = audioManager
        try { am?.mode = AudioManager.MODE_IN_COMMUNICATION } catch (_: Throwable) {}

        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(1280)

        val rec = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf * 2
            )
        } catch (t: Throwable) {
            SisoRingTracer.logBankError(BANK, RegSymbols.AUDIO_MIC, SLOT_VOICE_CAPTURE, t)
            return
        }

        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            rec.release()
            return
        }

        audioRecord = rec
        val sid = rec.audioSessionId
        if (AcousticEchoCanceler.isAvailable()) {
            aec = AcousticEchoCanceler.create(sid)?.apply { enabled = true }
            emitTelemetry(telemetryRegs.hwAecEnabledReg, if (aec?.enabled == true) 1 else 0)
        }
        if (NoiseSuppressor.isAvailable()) {
            ns = NoiseSuppressor.create(sid)?.apply { enabled = true }
            emitTelemetry(telemetryRegs.hwNsEnabledReg, if (ns?.enabled == true) 1 else 0)
        }

        capturing = true
        rec.startRecording()
        Thread({
            val frameSize = (sampleRate / 50) * 2 // 20ms PCM16 mono
            val buf = ByteArray(frameSize)
            while (capturing) {
                val read = rec.read(buf, 0, frameSize)
                if (read > 0) {
                    var sumSq = 0.0
                    val samples = read / 2
                    for (i in 0 until samples) {
                        val lo = buf[i * 2].toInt() and 0xFF
                        val hi = buf[i * 2 + 1].toInt()
                        val s = (hi shl 8) or lo
                        sumSq += s.toDouble() * s.toDouble()
                    }
                    val rms = if (samples > 0) sqrt(sumSq / samples).toInt() else 0
                    val vad = rms >= VAD_RMS_THRESHOLD
                    TitanBus.tx(RegSymbols.AUDIO_MIC, SLOT_MIC_RMS, rms, BANK)
                    TitanBus.tx(RegSymbols.AUDIO_MIC, SLOT_VAD_SPEECH, if (vad) 1 else 0, BANK)
                    emitTelemetry(telemetryRegs.micRmsReg, rms)
                    emitTelemetry(telemetryRegs.vadSpeechReg, if (vad) 1 else 0)
                    onPcmFrame?.invoke(buf.copyOf(read), vad, rms)
                }
            }
        }, "DanpheVoiceCapture").start()
    }

    fun stopVoiceCapture() {
        capturing = false
        try { audioRecord?.stop() } catch (_: Throwable) {}
        try { audioRecord?.release() } catch (_: Throwable) {}
        try { aec?.release() } catch (_: Throwable) {}
        try { ns?.release() } catch (_: Throwable) {}
        try { tts?.shutdown() } catch (_: Throwable) {}
        audioRecord = null
        aec = null
        ns = null
        tts = null
        ttsReady = false
        try { audioManager?.mode = AudioManager.MODE_NORMAL } catch (_: Throwable) {}
    }

    private fun emitTelemetry(reg: Int, value: Int) {
        if (reg > 0) TitanBus.tx(reg, 0, value, BANK)
    }
}
