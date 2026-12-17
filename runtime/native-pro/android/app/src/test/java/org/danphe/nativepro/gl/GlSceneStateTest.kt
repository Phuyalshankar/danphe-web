package org.danphe.nativepro.gl

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * GlSceneStateTest.kt
 * Real JVM unit test for the SISO-driven OpenGL ES 3.0 GPU module:
 *  1. Binary float32[4] LiDAR/Radar point buffer ingestion via TitanBus.onReceiveBuffer.
 *  2. Camera mode/pitch/yaw/zoom clamping via REG_GL_CAMERA (0x0761).
 *  3. General-purpose game/shader uniforms via REG_GL_UNIFORM (0x0765:0..7).
 *  4. Control commands via REG_GL_CTRL (0x0764) & clean unbind().
 */
class GlSceneStateTest {

    @Test
    fun binaryPointCloudAndCameraUniformsWorkViaSiso() {
        val scene = GlSceneState()
        var reportedCount = -1
        val statSub = TitanBus.rx(RegSymbols.REG_GL_STATS, 0) { reportedCount = it }

        scene.bind(RegSymbols.REG_GL_POINTS, 0)
        try {
            // Send 3 packed LiDAR points: [x, y, z, intensity]
            val buf = ByteBuffer.allocate(3 * 16).order(ByteOrder.LITTLE_ENDIAN)
            buf.putFloat(1.5f).putFloat(0.2f).putFloat(3.0f).putFloat(0.9f)
            buf.putFloat(-2.0f).putFloat(0.1f).putFloat(5.5f).putFloat(0.5f)
            buf.putFloat(0.0f).putFloat(0.0f).putFloat(1.2f).putFloat(1.0f)
            buf.flip()

            TitanBus.onReceiveBuffer(RegSymbols.REG_GL_POINTS, 0, buf)
            assertEquals(3, scene.pointCount)
            assertEquals(3, reportedCount)

            val (pts, cnt) = scene.snapshotPoints()
            assertEquals(3, cnt)
            assertEquals(1.5f, pts[0], 0.001f)
            assertEquals(0.9f, pts[3], 0.001f)

            // Camera & mode control
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CAMERA, 0, GlSceneState.MODE_GAME_SCENE)
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CAMERA, 1, 120) // clamped to 89
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CAMERA, 2, -45) // wrapped to 315
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CAMERA, 3, 150) // zoom = 15.0

            assertEquals(GlSceneState.MODE_GAME_SCENE, scene.mode)
            assertEquals(89f, scene.pitchDeg, 0.01f)
            assertEquals(315f, scene.yawDeg, 0.01f)
            assertEquals(15f, scene.zoom, 0.01f)

            // Game / shader uniforms
            TitanBus.onReceiveInt(RegSymbols.REG_GL_UNIFORM, 0, 42)
            TitanBus.onReceiveInt(RegSymbols.REG_GL_UNIFORM, 7, 99)
            assertEquals(42, scene.uniforms[0])
            assertEquals(99, scene.uniforms[7])

            // Toggle orbit & clear scene
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CTRL, 0, GlSceneState.CMD_TOGGLE_ORBIT)
            assertTrue(scene.autoOrbit)
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CTRL, 0, GlSceneState.CMD_CLEAR_SCENE)
            assertEquals(0, scene.pointCount)
            TitanBus.onReceiveInt(RegSymbols.REG_GL_CTRL, 0, GlSceneState.CMD_RESET_CAMERA)
            assertFalse(scene.autoOrbit)
            assertEquals(32f, scene.pitchDeg, 0.01f)
        } finally {
            scene.unbind()
            TitanBus.unsubscribe(statSub)
        }
        assertEquals(0, TitanBus.listenerCount(RegSymbols.REG_GL_CAMERA, 0))
    }
}
