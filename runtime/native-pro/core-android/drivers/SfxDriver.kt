package org.danphe.nativepro.drivers

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * SfxDriver.kt
 * Danphe-Native Pro — Low-Latency (<10ms) Multi-Channel Game SFX Driver (0x0109)
 *
 * Uses Android built-in SoundPool (8 simultaneous streams, 0 KB external deps):
 *  - 0x0109 Slot 0 (TX): Play soundId (1..32)
 *  - 0x0109 Slot 1 (TX): Master SFX volume (0..100%)
 *  - 0x0109 Slot 2 (TX): Mute (0=Unmuted, 1=Muted)
 *  - 0x0109 Slot 3 (TX string): Load WAV/OGG/MP3 into next or specified slot ("1:/path/jump.wav" or "jump.wav")
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
class SfxDriver(private val context: Context) {
    companion object {
        private const val BANK = "SfxDriver"
        const val SLOT_PLAY = 0
        const val SLOT_VOLUME = 1
        const val SLOT_MUTE = 2
        const val SLOT_LOAD = 3
        private const val MAX_STREAMS = 8
    }

    private var soundPool: SoundPool? = null
    private val slotToSoundId = ConcurrentHashMap<Int, Int>()
    private var nextAutoSlot = 1
    @Volatile private var volume = 1.0f
    @Volatile private var muted = false
    private val subscriptions = mutableListOf<TitanBus.Subscription>()

    fun initialize() {
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        soundPool = SoundPool.Builder()
            .setMaxStreams(MAX_STREAMS)
            .setAudioAttributes(attrs)
            .build()

        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_SFX, SLOT_PLAY, BANK) { id ->
            if (id > 0) play(id)
        })
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_SFX, SLOT_VOLUME, BANK) { pct ->
            volume = (pct.coerceIn(0, 100) / 100f)
        })
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_SFX, SLOT_MUTE, BANK) { m ->
            muted = (m == 1)
            if (muted) soundPool?.autoPause() else soundPool?.autoResume()
        })
        subscriptions.add(TitanBus.rxStringTagged(RegSymbols.REG_SFX, SLOT_LOAD, BANK) { spec ->
            loadFromSpec(spec)
        })
    }

    /**
     * Load a sound file from "slotId:path" or plain "path" (asset or local file).
     */
    fun loadFromSpec(spec: String): Int {
        val sp = soundPool ?: return 0
        val clean = spec.trim()
        if (clean.isEmpty()) return 0

        val colonIdx = clean.indexOf(':')
        var targetSlot = nextAutoSlot
        var pathStr = clean
        if (colonIdx > 0 && colonIdx <= 2) {
            val parsed = clean.substring(0, colonIdx).toIntOrNull()
            if (parsed != null && parsed in 1..32) {
                targetSlot = parsed
                pathStr = clean.substring(colonIdx + 1).trim()
            }
        } else {
            nextAutoSlot = if (nextAutoSlot >= 32) 1 else nextAutoSlot + 1
        }

        return try {
            val f = File(pathStr)
            val soundId = if (f.exists()) {
                sp.load(f.absolutePath, 1)
            } else {
                val afd = context.assets.openFd(pathStr)
                sp.load(afd, 1)
            }
            if (soundId > 0) {
                slotToSoundId[targetSlot] = soundId
                SisoRingTracer.record("SFX_LOAD", RegSymbols.REG_SFX, targetSlot, pathStr.take(24), BANK)
            }
            soundId
        } catch (t: Throwable) {
            SisoRingTracer.logBankError(BANK, RegSymbols.REG_SFX, targetSlot, t)
            0
        }
    }

    fun play(slotId: Int): Int {
        if (muted) return 0
        val sp = soundPool ?: return 0
        val soundId = slotToSoundId[slotId] ?: return 0
        return try {
            sp.play(soundId, volume, volume, 1, 0, 1.0f)
        } catch (_: Throwable) {
            0
        }
    }

    fun release() {
        for (sub in subscriptions) {
            TitanBus.unsubscribe(sub)
        }
        subscriptions.clear()
        slotToSoundId.clear()
        try { soundPool?.release() } catch (_: Throwable) {}
        soundPool = null
    }
}
