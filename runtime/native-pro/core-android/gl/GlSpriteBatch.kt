package org.danphe.nativepro.gl

import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.cos
import kotlin.math.sin

/**
 * GlSpriteBatch.kt
 * Danphe-Native Pro — Pure SISO 2D Sprite Batch & AABB Collision Engine (0x0766 - 0x0767)
 *
 * Portable: ZERO Android imports so sprite ingestion, quad vertex generation, and
 * AABB hitbox collision detection are 100% unit-testable on the JVM.
 *
 * Binary sprite format on REG_GL_SPRITES (0x0766, rxBuffer):
 *  - Packed little-endian float32[6] per sprite (24 bytes/sprite, up to 2,048 sprites):
 *    [x, y, w, h, rotDeg, colorId]
 *    Coordinates in normalized 2D game space (-1..1).
 *
 * Emits first detected AABB collision pair on REG_GL_COLLISION (0x0767):
 *  - Slot 0 = spriteA index, Slot 1 = spriteB index (-1 when no collision)
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
class GlSpriteBatch {
    companion object {
        private const val BANK = "GlSpriteBatch"
        const val MAX_SPRITES = 2048
        const val FLOATS_PER_SPRITE = 6 // [x, y, w, h, rotDeg, colorId]
        const val FLOATS_PER_VERTEX = 5 // [x, y, r, g, b]
        const val VERTS_PER_SPRITE = 6  // 2 triangles

        /**
         * Pure AABB overlap check in centered (x, y, w, h) coordinates.
         */
        fun checkOverlap(
            ax: Float, ay: Float, aw: Float, ah: Float,
            bx: Float, by: Float, bw: Float, bh: Float
        ): Boolean {
            val halfAw = aw * 0.5f
            val halfAh = ah * 0.5f
            val halfBw = bw * 0.5f
            val halfBh = bh * 0.5f
            return kotlin.math.abs(ax - bx) < (halfAw + halfBw) &&
                kotlin.math.abs(ay - by) < (halfAh + halfBh)
        }

        private fun colorForId(id: Int): Triple<Float, Float, Float> = when (id and 0x07) {
            1 -> Triple(0.95f, 0.28f, 0.32f) // Red
            2 -> Triple(0.18f, 0.88f, 0.52f) // Emerald
            3 -> Triple(0.24f, 0.62f, 0.98f) // Blue
            4 -> Triple(0.98f, 0.78f, 0.18f) // Amber/Gold
            5 -> Triple(0.74f, 0.42f, 0.98f) // Purple
            6 -> Triple(0.16f, 0.88f, 0.92f) // Cyan
            7 -> Triple(0.96f, 0.96f, 0.98f) // White
            else -> Triple(0.98f, 0.52f, 0.20f) // Orange
        }
    }

    @Volatile var spriteCount: Int = 0
    @Volatile var version: Int = 0
    private var spriteData = FloatArray(0)
    private val lock = Any()
    private var sub: TitanBus.Subscription? = null

    fun bind(reg: Int = RegSymbols.REG_GL_SPRITES, slot: Int = 0) {
        unbind()
        val target = if (reg > 0) reg else RegSymbols.REG_GL_SPRITES
        sub = TitanBus.rxBufferTagged(target, slot, BANK) { buf ->
            ingestSprites(buf)
        }
    }

    fun unbind() {
        sub?.let { TitanBus.unsubscribe(it) }
        sub = null
    }

    /**
     * Ingest packed float32[6] sprites, run fast AABB collision check (for <= 64 active actors),
     * and publish collision pair on REG_GL_COLLISION (0x0767:0..1).
     */
    fun ingestSprites(buffer: ByteBuffer) {
        val dup = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        val count = (dup.remaining() / (FLOATS_PER_SPRITE * 4)).coerceIn(0, MAX_SPRITES)
        val needed = count * FLOATS_PER_SPRITE
        var colA = -1
        var colB = -1

        synchronized(lock) {
            if (spriteData.size < needed) {
                spriteData = FloatArray(needed)
            }
            for (i in 0 until needed) {
                spriteData[i] = dup.float
            }
            spriteCount = count
            version++

            // O(N^2) AABB check capped at first 64 gameplay sprites for <0.1ms latency
            val checkLimit = count.coerceAtMost(64)
            outer@ for (i in 0 until checkLimit) {
                val bi = i * FLOATS_PER_SPRITE
                for (j in i + 1 until checkLimit) {
                    val bj = j * FLOATS_PER_SPRITE
                    if (checkOverlap(
                            spriteData[bi], spriteData[bi + 1], spriteData[bi + 2], spriteData[bi + 3],
                            spriteData[bj], spriteData[bj + 1], spriteData[bj + 2], spriteData[bj + 3]
                        )
                    ) {
                        colA = i
                        colB = j
                        break@outer
                    }
                }
            }
        }

        if (colA >= 0) {
            TitanBus.tx(RegSymbols.REG_GL_COLLISION, 0, colA, BANK)
            TitanBus.tx(RegSymbols.REG_GL_COLLISION, 1, colB, BANK)
        }
    }

    /**
     * Build interleaved 2D quad triangles [x, y, r, g, b] for GLES30.GL_TRIANGLES.
     */
    fun buildQuadVertices(): Pair<FloatArray, Int> = synchronized(lock) {
        val cnt = spriteCount
        if (cnt <= 0) return Pair(FloatArray(0), 0)
        val out = FloatArray(cnt * VERTS_PER_SPRITE * FLOATS_PER_VERTEX)
        var ptr = 0
        for (i in 0 until cnt) {
            val base = i * FLOATS_PER_SPRITE
            val cx = spriteData[base]
            val cy = spriteData[base + 1]
            val hw = spriteData[base + 2] * 0.5f
            val hh = spriteData[base + 3] * 0.5f
            val rad = Math.toRadians(spriteData[base + 4].toDouble())
            val c = cos(rad).toFloat()
            val s = sin(rad).toFloat()
            val (r, g, b) = colorForId(spriteData[base + 5].toInt())

            val x0 = cx + (-hw * c - -hh * s); val y0 = cy + (-hw * s + -hh * c)
            val x1 = cx + ( hw * c - -hh * s); val y1 = cy + ( hw * s + -hh * c)
            val x2 = cx + ( hw * c -  hh * s); val y2 = cy + ( hw * s +  hh * c)
            val x3 = cx + (-hw * c -  hh * s); val y3 = cy + (-hw * s +  hh * c)

            // Triangle 1: (0, 1, 2)
            out[ptr++] = x0; out[ptr++] = y0; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
            out[ptr++] = x1; out[ptr++] = y1; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
            out[ptr++] = x2; out[ptr++] = y2; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
            // Triangle 2: (0, 2, 3)
            out[ptr++] = x0; out[ptr++] = y0; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
            out[ptr++] = x2; out[ptr++] = y2; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
            out[ptr++] = x3; out[ptr++] = y3; out[ptr++] = r; out[ptr++] = g; out[ptr++] = b
        }
        Pair(out, cnt * VERTS_PER_SPRITE)
    }

    fun clear() = synchronized(lock) {
        spriteCount = 0
        version++
    }
}
