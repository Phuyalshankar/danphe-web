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
 * GlSpriteBatchTest.kt
 * Real JVM unit test for the 2D Sprite Batch & AABB Collision Engine:
 *  1. Packed float32[6] sprite ingestion over TitanBus.onReceiveBuffer (0x0766).
 *  2. Automatic AABB hitbox overlap detection emitting REG_GL_COLLISION (0x0767:0..1).
 *  3. Rotated 2D quad triangle vertex generation (6 verts/sprite).
 */
class GlSpriteBatchTest {

    @Test
    fun spriteBatchIngestsQuadsAndDetectsAabbCollisionOverSiso() {
        val batch = GlSpriteBatch()
        var colA = -1
        var colB = -1
        val sA = TitanBus.rx(RegSymbols.REG_GL_COLLISION, 0) { colA = it }
        val sB = TitanBus.rx(RegSymbols.REG_GL_COLLISION, 1) { colB = it }

        batch.bind(RegSymbols.REG_GL_SPRITES, 0)
        try {
            // 3 sprites: sprite 0 & sprite 2 overlap; sprite 1 is far away
            val buf = ByteBuffer.allocate(3 * 24).order(ByteOrder.LITTLE_ENDIAN)
            buf.putFloat(0.0f).putFloat(0.0f).putFloat(0.2f).putFloat(0.2f).putFloat(0f).putFloat(1f)
            buf.putFloat(0.8f).putFloat(0.8f).putFloat(0.1f).putFloat(0.1f).putFloat(45f).putFloat(2f)
            buf.putFloat(0.05f).putFloat(0.05f).putFloat(0.2f).putFloat(0.2f).putFloat(90f).putFloat(3f)
            buf.flip()

            TitanBus.onReceiveBuffer(RegSymbols.REG_GL_SPRITES, 0, buf)

            assertEquals(3, batch.spriteCount)
            assertEquals(0, colA)
            assertEquals(2, colB)

            val (verts, vertCount) = batch.buildQuadVertices()
            assertEquals(3 * 6, vertCount)
            assertEquals(3 * 6 * 5, verts.size)

            assertTrue(GlSpriteBatch.checkOverlap(0f, 0f, 0.2f, 0.2f, 0.05f, 0.05f, 0.2f, 0.2f))
            assertFalse(GlSpriteBatch.checkOverlap(0f, 0f, 0.2f, 0.2f, 0.8f, 0.8f, 0.1f, 0.1f))
        } finally {
            batch.unbind()
            TitanBus.unsubscribe(sA)
            TitanBus.unsubscribe(sB)
        }
    }
}
