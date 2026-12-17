package org.danphe.nativepro.drivers

import android.content.Context
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.util.Log
import org.danphe.nativepro.bus.TitanBus
import java.io.File

/**
 * MediaFileDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Audio File Recorder (AAC .m4a) & Media Player (0x0747 - 0x0748).
 * - CMD 1: Start Recording to filesDir/recordings/rec_<ts>.m4a
 * - CMD 2: Stop Recording (publishes saved path on 0x0748:0)
 * - CMD 3: Play Audio from 0x0748:0 (local file or http/https URL)
 * - CMD 4: Pause Audio
 * - CMD 5: Stop Audio
 * Strictly <= 130 lines.
 */
class MediaFileDriver(private val context: Context) {

    private var recorder: MediaRecorder? = null
    private var player: MediaPlayer? = null
    private var currentPath: String = ""

    fun initialize() {
        val onUri: (String) -> Unit = { uri ->
            if (uri.isNotEmpty()) currentPath = uri
        }
        TitanBus.rxString(RegSymbols.AUDIO_FILE_URI, 0, onUri)
        TitanBus.rxString(RegSymbols.AUDIO_FILE_URI, 1, onUri)

        val onCtrl: (Int) -> Unit = { cmd ->
            when (cmd) {
                1 -> startRecording()
                2 -> stopRecording()
                3 -> playAudio(currentPath)
                4 -> pauseAudio()
                5 -> stopAudio()
            }
        }
        TitanBus.rx(RegSymbols.AUDIO_FILE_CTRL, 0, onCtrl)
        TitanBus.rx(RegSymbols.AUDIO_FILE_CTRL, 1, onCtrl)
        TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0) // Idle
    }

    private fun startRecording() {
        stopRecording()
        try {
            val dir = File(context.filesDir, "recordings").apply { if (!exists()) mkdirs() }
            val outFile = File(dir, "rec_${System.currentTimeMillis()}.m4a")
            currentPath = outFile.absolutePath

            val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            mr.setAudioSource(MediaRecorder.AudioSource.MIC)
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            mr.setAudioSamplingRate(44100)
            mr.setAudioEncodingBitRate(128000)
            mr.setOutputFile(currentPath)
            mr.prepare()
            mr.start()
            recorder = mr

            TitanBus.txString(RegSymbols.AUDIO_FILE_URI, 0, currentPath)
            TitanBus.txString(RegSymbols.AUDIO_FILE_URI, 1, currentPath)
            TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 1) // 1 = Recording
        } catch (t: Throwable) {
            Log.e("MediaFileDriver", "Record error: ${t.message}")
            TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0)
        }
    }

    private fun stopRecording() {
        try {
            recorder?.stop()
        } catch (_: Throwable) {}
        try {
            recorder?.release()
        } catch (_: Throwable) {}
        recorder = null
        TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0)
    }

    private fun playAudio(pathOrUrl: String) {
        if (pathOrUrl.isEmpty()) return
        stopAudio()
        try {
            val mp = MediaPlayer().apply {
                setDataSource(pathOrUrl)
                setOnPreparedListener {
                    start()
                    TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 2) // 2 = Playing
                }
                setOnCompletionListener {
                    TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0)
                }
                prepareAsync()
            }
            player = mp
        } catch (t: Throwable) {
            Log.e("MediaFileDriver", "Play error: ${t.message}")
            TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0)
        }
    }

    private fun pauseAudio() {
        try {
            if (player?.isPlaying == true) {
                player?.pause()
                TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 3) // 3 = Paused
            }
        } catch (_: Throwable) {}
    }

    private fun stopAudio() {
        try { player?.stop() } catch (_: Throwable) {}
        try { player?.release() } catch (_: Throwable) {}
        player = null
        TitanBus.tx(RegSymbols.AUDIO_FILE_CTRL, 2, 0)
    }

    fun release() {
        stopRecording()
        stopAudio()
    }
}
