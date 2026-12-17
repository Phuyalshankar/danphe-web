package org.danphe.nativepro.gl

import android.content.Context
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import android.view.MotionEvent
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.cos
import kotlin.math.sin

/**
 * TitanGlSurfaceView.kt
 * Danphe-Native Pro — Universal SISO-Driven OpenGL ES 3.0 View (Opcode 0x3B)
 *
 * Built-in Android GPU rendering (0 KB external deps, 60 FPS) for:
 *  - Mode 0: Automotive Radar Rings + Live 3D LiDAR Point Cloud (up to 100k pts)
 *  - Mode 1: 3D Perspective Wireframe Grid
 *  - Mode 2: Animated GPU Particle Field (ambient dash / effects)
 *  - Mode 3: 2D/3D Interactive Game / Object Scene driven by u0..u7 SISO uniforms
 *  - Mode 4: High-Speed GPU Waveform / ECG / Telemetry Scope
 *
 * Supports touch-drag 3D orbit + full SISO control (0x0760..0x0765).
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
class TitanGlSurfaceView(context: Context) : GLSurfaceView(context), GLSurfaceView.Renderer {
    companion object {
        private const val BANK = "TitanGlSurfaceView"
    }

    val scene = GlSceneState()
    val sprites = GlSpriteBatch()
    private var texSub: TitanBus.Subscription? = null

    private var pointProg = 0
    private var lineProg = 0
    private var spriteProg = 0
    private var texSpriteProg = 0
    private var atlasTexId = 0
    private var pointVbo = 0
    private var uploadedVersion = -1
    private var uploadedCount = 0

    private val projMatrix = FloatArray(16)
    private val viewMatrix = FloatArray(16)
    private val mvpMatrix = FloatArray(16)

    private var gridBuf: FloatBuffer? = null
    private var gridVertexCount = 0
    private var ringBuf: FloatBuffer? = null
    private var ringVertexCount = 0
    private var dynamicBuf: FloatBuffer? = null

    private var startMs = System.currentTimeMillis()
    private var fpsFrames = 0
    private var fpsLastMs = System.currentTimeMillis()
    private var lastTouchX = 0f
    private var lastTouchY = 0f

    init {
        setEGLContextClientVersion(3)
        setRenderer(this)
        renderMode = RENDERMODE_CONTINUOUSLY
    }

    fun configure(rxReg: Int, rxSlot: Int, initialTextureSrc: String = "") {
        scene.onPauseChanged = { p ->
            post { if (p) onPause() else onResume() }
        }
        scene.bind(rxReg, rxSlot)
        sprites.bind(RegSymbols.REG_GL_SPRITES, 0)
        if (initialTextureSrc.isNotEmpty()) {
            loadTextureSource(initialTextureSrc)
        }
        texSub?.let { TitanBus.unsubscribe(it) }
        texSub = TitanBus.rxStringSticky(RegSymbols.REG_GL_SPRITES, 1) { src ->
            if (src.isNotEmpty()) loadTextureSource(src)
        }
    }

    private fun loadTextureSource(src: String) {
        GlSpriteAtlas.loadSourceAsync(context, src) { bmp ->
            queueEvent {
                if (atlasTexId != 0) {
                    GLES30.glDeleteTextures(1, intArrayOf(atlasTexId), 0)
                }
                atlasTexId = GlSpriteAtlas.uploadBitmap(bmp)
                bmp.recycle()
            }
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                lastTouchX = event.x
                lastTouchY = event.y
                parent?.requestDisallowInterceptTouchEvent(true)
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = event.x - lastTouchX
                val dy = event.y - lastTouchY
                lastTouchX = event.x
                lastTouchY = event.y
                scene.applyTouchOrbit(dx, dy)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                parent?.requestDisallowInterceptTouchEvent(false)
            }
        }
        return true
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES30.glEnable(GLES30.GL_DEPTH_TEST)
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)

        pointProg = GlShaderLibrary.buildProgram(GlShaderLibrary.POINT_VERTEX_SHADER, GlShaderLibrary.POINT_FRAGMENT_SHADER)
        lineProg = GlShaderLibrary.buildProgram(GlShaderLibrary.LINE_VERTEX_SHADER, GlShaderLibrary.LINE_FRAGMENT_SHADER)
        spriteProg = GlShaderLibrary.buildProgram(GlShaderLibrary.SPRITE_VERTEX_SHADER, GlShaderLibrary.SPRITE_FRAGMENT_SHADER)
        texSpriteProg = GlShaderLibrary.buildProgram(GlShaderLibrary.TEX_SPRITE_VERTEX_SHADER, GlShaderLibrary.TEX_SPRITE_FRAGMENT_SHADER)

        val vbos = IntArray(1)
        GLES30.glGenBuffers(1, vbos, 0)
        pointVbo = vbos[0]

        buildStaticGeometry()
        TitanBus.tx(RegSymbols.REG_GL_STATS, 2, 1, BANK)
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        GLES30.glViewport(0, 0, width, height)
        val aspect = if (height > 0) width.toFloat() / height.toFloat() else 1f
        Matrix.perspectiveM(projMatrix, 0, 50f, aspect, 0.2f, 200f)
    }

    override fun onDrawFrame(gl: GL10?) {
        val bg = scene.clearColorArgb
        GLES30.glClearColor(
            ((bg shr 16) and 0xFF) / 255f,
            ((bg shr 8) and 0xFF) / 255f,
            (bg and 0xFF) / 255f,
            1.0f
        )
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)

        val tSec = (System.currentTimeMillis() - startMs) / 1000f
        if (scene.autoOrbit) {
            scene.yawDeg = (scene.yawDeg + 0.45f) % 360f
        }
        updateCameraMatrix()

        when (scene.mode) {
            GlSceneState.MODE_LIDAR_RADAR -> {
                drawLines(ringBuf, ringVertexCount, 0.14f, 0.65f, 0.92f, 0.38f)
                drawLines(gridBuf, gridVertexCount, 0.25f, 0.40f, 0.55f, 0.25f)
                drawPointCloud()
            }
            GlSceneState.MODE_WIREFRAME_GRID -> {
                drawLines(gridBuf, gridVertexCount, 0.16f, 0.85f, 0.65f, 0.65f)
                drawPointCloud()
            }
            GlSceneState.MODE_PARTICLE_FIELD -> {
                drawProceduralParticles(tSec)
            }
            GlSceneState.MODE_GAME_SCENE -> {
                drawLines(gridBuf, gridVertexCount, 0.20f, 0.45f, 0.70f, 0.35f)
                drawGameMarker(tSec)
                drawPointCloud()
                draw2dSprites()
            }
            GlSceneState.MODE_WAVEFORM -> {
                drawWaveform(tSec)
            }
            GlSceneState.MODE_2D_SPRITES -> {
                draw2dSprites()
            }
        }

        trackFps()
    }

    private fun updateCameraMatrix() {
        val pitchRad = Math.toRadians(scene.pitchDeg.toDouble())
        val yawRad = Math.toRadians(scene.yawDeg.toDouble())
        val dist = scene.zoom
        val eyeX = (dist * cos(pitchRad) * sin(yawRad)).toFloat()
        val eyeY = (dist * sin(pitchRad)).toFloat()
        val eyeZ = (dist * cos(pitchRad) * cos(yawRad)).toFloat()
        Matrix.setLookAtM(viewMatrix, 0, eyeX, eyeY, eyeZ, 0f, 0f, 0f, 0f, 1f, 0f)
        Matrix.multiplyMM(mvpMatrix, 0, projMatrix, 0, viewMatrix, 0)
    }

    private fun drawPointCloud() {
        if (pointProg == 0 || pointVbo == 0) return
        val ver = scene.pointsVersion
        if (ver != uploadedVersion) {
            val (arr, cnt) = scene.snapshotPoints()
            uploadedCount = cnt
            uploadedVersion = ver
            if (cnt > 0) {
                val fb = toFloatBuffer(arr)
                GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, pointVbo)
                GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, arr.size * 4, fb, GLES30.GL_DYNAMIC_DRAW)
                GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)
            }
        }
        if (uploadedCount <= 0) return

        GLES30.glUseProgram(pointProg)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(pointProg, "uMvp"), 1, false, mvpMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProg, "uPointSize"), 8.0f)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, pointVbo)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 4, GLES30.GL_FLOAT, false, 16, 0)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, uploadedCount)
        GLES30.glDisableVertexAttribArray(0)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)
    }

    private fun drawLines(buf: FloatBuffer?, count: Int, r: Float, g: Float, b: Float, a: Float) {
        if (lineProg == 0 || buf == null || count <= 0) return
        GLES30.glUseProgram(lineProg)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(lineProg, "uMvp"), 1, false, mvpMatrix, 0)
        GLES30.glUniform4f(GLES30.glGetUniformLocation(lineProg, "uColor"), r, g, b, a)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 3, GLES30.GL_FLOAT, false, 12, buf)
        GLES30.glDrawArrays(GLES30.GL_LINES, 0, count)
        GLES30.glDisableVertexAttribArray(0)
    }

    private fun drawProceduralParticles(tSec: Float) {
        if (pointProg == 0) return
        val n = 180
        val pts = FloatArray(n * 4)
        val speed = 1f + (scene.uniforms[0] * 0.05f)
        for (i in 0 until n) {
            val a = i * 0.35f + tSec * speed
            val radius = 1.5f + (i % 15) * 0.45f
            pts[i * 4] = cos(a) * radius
            pts[i * 4 + 1] = sin(tSec * 1.8f + i * 0.2f) * 1.4f
            pts[i * 4 + 2] = sin(a) * radius
            pts[i * 4 + 3] = (i % 10) / 10f
        }
        val fb = toFloatBuffer(pts)
        GLES30.glUseProgram(pointProg)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(pointProg, "uMvp"), 1, false, mvpMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProg, "uPointSize"), 10.0f)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 4, GLES30.GL_FLOAT, false, 16, fb)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, n)
        GLES30.glDisableVertexAttribArray(0)
    }

    private fun drawGameMarker(tSec: Float) {
        // Uniforms u0=playerX, u1=playerZ, u2=headingDeg -> interactive 3D player/car box
        val px = scene.uniforms[0] * 0.1f
        val pz = scene.uniforms[1] * 0.1f
        val h = 0.6f + sin(tSec * 3f) * 0.05f
        val verts = floatArrayOf(
            px - 0.6f, 0f, pz - 1f, px + 0.6f, 0f, pz - 1f,
            px + 0.6f, 0f, pz - 1f, px + 0.6f, 0f, pz + 1f,
            px + 0.6f, 0f, pz + 1f, px - 0.6f, 0f, pz + 1f,
            px - 0.6f, 0f, pz + 1f, px - 0.6f, 0f, pz - 1f,
            px, 0f, pz, px, h * 2f, pz
        )
        drawLines(toFloatBuffer(verts), verts.size / 3, 0.2f, 0.95f, 0.65f, 1.0f)
    }

    private fun drawWaveform(tSec: Float) {
        val segs = 96
        val verts = FloatArray(segs * 6)
        val amp = 1.5f + (scene.uniforms[0] * 0.05f)
        for (i in 0 until segs) {
            val x0 = -6f + (i.toFloat() / segs) * 12f
            val x1 = -6f + ((i + 1).toFloat() / segs) * 12f
            val y0 = sin(x0 * 1.8f + tSec * 4f) * amp
            val y1 = sin(x1 * 1.8f + tSec * 4f) * amp
            verts[i * 6] = x0; verts[i * 6 + 1] = y0; verts[i * 6 + 2] = 0f
            verts[i * 6 + 3] = x1; verts[i * 6 + 4] = y1; verts[i * 6 + 5] = 0f
        }
        drawLines(toFloatBuffer(verts), segs * 2, 0.15f, 0.95f, 0.55f, 1.0f)
    }

    private fun buildStaticGeometry() {
        val grid = ArrayList<Float>()
        for (i in -6..6) {
            val f = i.toFloat() * 1.5f
            grid.addAll(listOf(f, 0f, -9f, f, 0f, 9f))
            grid.addAll(listOf(-9f, 0f, f, 9f, 0f, f))
        }
        gridVertexCount = grid.size / 3
        gridBuf = toFloatBuffer(grid.toFloatArray())

        val rings = ArrayList<Float>()
        val segs = 48
        for (radius in listOf(2f, 4f, 6f, 8f)) {
            for (s in 0 until segs) {
                val a0 = (s.toDouble() / segs) * Math.PI * 2.0
                val a1 = ((s + 1).toDouble() / segs) * Math.PI * 2.0
                rings.addAll(listOf(
                    (cos(a0) * radius).toFloat(), 0.01f, (sin(a0) * radius).toFloat(),
                    (cos(a1) * radius).toFloat(), 0.01f, (sin(a1) * radius).toFloat()
                ))
            }
        }
        ringVertexCount = rings.size / 3
        ringBuf = toFloatBuffer(rings.toFloatArray())
    }

    private fun toFloatBuffer(arr: FloatArray): FloatBuffer {
        val bb = ByteBuffer.allocateDirect(arr.size * 4).order(ByteOrder.nativeOrder())
        val fb = bb.asFloatBuffer()
        fb.put(arr)
        fb.position(0)
        dynamicBuf = fb
        return fb
    }

    private fun trackFps() {
        fpsFrames++
        val now = System.currentTimeMillis()
        if (now - fpsLastMs >= 1000L) {
            TitanBus.tx(RegSymbols.REG_GL_STATS, 1, fpsFrames, BANK)
            fpsFrames = 0
            fpsLastMs = now
        }
    }

    private fun draw2dSprites() {
        if (spriteProg == 0 || sprites.spriteCount <= 0) return
        val (verts, vertCount) = sprites.buildQuadVertices()
        if (vertCount <= 0) return
        val fb = toFloatBuffer(verts)
        GLES30.glDisable(GLES30.GL_DEPTH_TEST)
        GLES30.glUseProgram(spriteProg)
        fb.position(0)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 2, GLES30.GL_FLOAT, false, 20, fb)
        fb.position(2)
        GLES30.glEnableVertexAttribArray(1)
        GLES30.glVertexAttribPointer(1, 3, GLES30.GL_FLOAT, false, 20, fb)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, vertCount)
        GLES30.glDisableVertexAttribArray(0)
        GLES30.glDisableVertexAttribArray(1)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST)
    }

    fun drawTexturedQuads(verts: FloatArray, vertCount: Int) {
        if (texSpriteProg == 0 || atlasTexId == 0 || vertCount <= 0) return
        val fb = toFloatBuffer(verts)
        GLES30.glDisable(GLES30.GL_DEPTH_TEST)
        GLES30.glUseProgram(texSpriteProg)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, atlasTexId)
        GLES30.glUniform1i(GLES30.glGetUniformLocation(texSpriteProg, "uTex"), 0)
        fb.position(0)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 2, GLES30.GL_FLOAT, false, 16, fb)
        fb.position(2)
        GLES30.glEnableVertexAttribArray(1)
        GLES30.glVertexAttribPointer(1, 2, GLES30.GL_FLOAT, false, 16, fb)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, vertCount)
        GLES30.glDisableVertexAttribArray(0)
        GLES30.glDisableVertexAttribArray(1)
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, 0)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        texSub?.let { TitanBus.unsubscribe(it) }
        texSub = null
        scene.unbind()
        sprites.unbind()
        TitanBus.tx(RegSymbols.REG_GL_STATS, 2, 0, BANK)
    }
}
