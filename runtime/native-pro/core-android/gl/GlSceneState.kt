package org.danphe.nativepro.gl

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * GlSceneState.kt
 * Danphe-Native Pro — Pure SISO-Driven OpenGL ES 3.0 Scene State (0x0760 - 0x0765)
 *
 * Portable: ZERO Android imports so all SISO buffer ingestion, camera clamping,
 * uniform routing, and lifecycle cleanup are directly unit-testable on the JVM.
 *
 * Universal GPU modes (0x0761 Slot 0):
 *  - 0: Radar Rings + 3D LiDAR Point Cloud
 *  - 1: 3D Wireframe Perspective Grid
 *  - 2: Animated GPU Particle Field (gaming / dash ambient)
 *  - 3: 2D/3D Sprite & Mesh Scene (uses uniforms u0..u7)
 *  - 4: High-Speed Waveform / ECG / Telemetry Scope
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
class GlSceneState {
    companion object {
        private const val BANK = "GlSceneState"

        const val MODE_LIDAR_RADAR = 0
        const val MODE_WIREFRAME_GRID = 1
        const val MODE_PARTICLE_FIELD = 2
        const val MODE_GAME_SCENE = 3
        const val MODE_WAVEFORM = 4
        const val MODE_2D_SPRITES = 5

        const val CMD_PAUSE = 1
        const val CMD_RESUME = 2
        const val CMD_RESET_CAMERA = 3
        const val CMD_CLEAR_SCENE = 4
        const val CMD_TOGGLE_ORBIT = 5

        const val MAX_POINTS = 100_000
        const val FLOATS_PER_POINT = 4 // [x, y, z, intensity]
    }

    @Volatile var mode: Int = MODE_LIDAR_RADAR
    @Volatile var pitchDeg: Float = 32f
    @Volatile var yawDeg: Float = 0f
    @Volatile var zoom: Float = 12f
    @Volatile var autoOrbit: Boolean = false
    @Volatile var paused: Boolean = false
    @Volatile var clearColorArgb: Int = 0xFF0A0F1A.toInt()
    @Volatile var pointCount: Int = 0
    @Volatile var pointsVersion: Int = 0

    val uniforms = IntArray(8)
    private var pointData = FloatArray(0)
    private val lock = Any()
    private val subscriptions = mutableListOf<TitanBus.Subscription>()

    var onPauseChanged: ((Boolean) -> Unit)? = null

    fun bind(pointsReg: Int = RegSymbols.REG_GL_POINTS, pointsSlot: Int = 0) {
        unbind()
        val targetPointsReg = if (pointsReg > 0) pointsReg else RegSymbols.REG_GL_POINTS

        subscriptions.add(TitanBus.rxBufferTagged(targetPointsReg, pointsSlot, BANK) { buf ->
            ingestPointBuffer(buf)
        })
        if (targetPointsReg != RegSymbols.REG_GL_POINTS) {
            subscriptions.add(TitanBus.rxBufferTagged(RegSymbols.REG_GL_POINTS, 0, BANK) { buf ->
                ingestPointBuffer(buf)
            })
        }

        // 0x0761: Camera & Mode
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CAMERA, 0, BANK) { m ->
            mode = m.coerceIn(MODE_LIDAR_RADAR, MODE_2D_SPRITES)
        })
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CAMERA, 1, BANK) { p ->
            pitchDeg = p.toFloat().coerceIn(-89f, 89f)
        })
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CAMERA, 2, BANK) { y ->
            yawDeg = ((y % 360) + 360) % 360f
        })
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CAMERA, 3, BANK) { z10 ->
            zoom = (z10.coerceIn(5, 200) / 10f)
        })

        // 0x0763: Clear Color (ARGB)
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CLEAR_COLOR, 0, BANK) { argb ->
            clearColorArgb = argb
        })

        // 0x0764: Control commands
        subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_CTRL, 0, BANK) { cmd ->
            when (cmd) {
                CMD_PAUSE -> { paused = true; onPauseChanged?.invoke(true) }
                CMD_RESUME -> { paused = false; onPauseChanged?.invoke(false) }
                CMD_RESET_CAMERA -> resetCamera()
                CMD_CLEAR_SCENE -> clearPoints()
                CMD_TOGGLE_ORBIT -> { autoOrbit = !autoOrbit }
            }
        })

        // 0x0765 Slots 0..7: 8 General-Purpose Game / Animation / Dash Uniforms
        for (slot in 0 until uniforms.size) {
            subscriptions.add(TitanBus.rxTagged(RegSymbols.REG_GL_UNIFORM, slot, BANK) { v ->
                uniforms[slot] = v
            })
        }
    }

    /**
     * Ingest packed little-endian float32[4] points: [x, y, z, intensity] (16 bytes/point).
     */
    fun ingestPointBuffer(buffer: ByteBuffer) {
        val dup = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        val totalFloats = dup.remaining() / 4
        val count = (totalFloats / FLOATS_PER_POINT).coerceIn(0, MAX_POINTS)
        val needed = count * FLOATS_PER_POINT
        synchronized(lock) {
            if (pointData.size < needed) {
                pointData = FloatArray(needed)
            }
            for (i in 0 until needed) {
                pointData[i] = dup.float
            }
            pointCount = count
            pointsVersion++
        }
        TitanBus.tx(RegSymbols.REG_GL_STATS, 0, count, BANK)
    }

    fun snapshotPoints(): Pair<FloatArray, Int> = synchronized(lock) {
        Pair(pointData.copyOf(pointCount * FLOATS_PER_POINT), pointCount)
    }

    fun applyTouchOrbit(dxPx: Float, dyPx: Float) {
        yawDeg = ((yawDeg + dxPx * 0.35f) % 360f + 360f) % 360f
        pitchDeg = (pitchDeg + dyPx * 0.25f).coerceIn(-85f, 85f)
    }

    fun resetCamera() {
        pitchDeg = 32f
        yawDeg = 0f
        zoom = 12f
        autoOrbit = false
    }

    fun clearPoints() {
        synchronized(lock) {
            pointCount = 0
            pointsVersion++
        }
        TitanBus.tx(RegSymbols.REG_GL_STATS, 0, 0, BANK)
    }

    fun unbind() {
        for (sub in subscriptions) {
            TitanBus.unsubscribe(sub)
        }
        subscriptions.clear()
    }
}
