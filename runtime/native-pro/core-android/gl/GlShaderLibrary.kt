package org.danphe.nativepro.gl

import android.opengl.GLES30
import android.util.Log

/**
 * GlShaderLibrary.kt
 * Danphe-Native Pro — Pure GLSL ES 3.0 Shaders for Universal GPU Canvas
 *
 * Includes:
 *  1. PointCloud / Particle Shader: distance/intensity-colored glowing circular discs
 *     for LiDAR, Radar, and GPU particle systems.
 *  2. Line / Grid / Waveform / Mesh Shader: perspective-projected neon lines for
 *     automotive radar rings, ADAS lanes, ECG waveforms, and 2D/3D game wireframes.
 *
 * ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
object GlShaderLibrary {
    private const val TAG = "TitanGL"

    const val POINT_VERTEX_SHADER = """#version 300 es
layout(location = 0) in vec4 aPoint;
uniform mat4 uMvp;
uniform float uPointSize;
out float vIntensity;
out float vDist;
void main() {
    vec4 pos = vec4(aPoint.xyz, 1.0);
    gl_Position = uMvp * pos;
    gl_PointSize = clamp(uPointSize / max(gl_Position.w * 0.12, 0.5), 2.5, 14.0);
    vIntensity = clamp(aPoint.w, 0.0, 1.0);
    vDist = length(aPoint.xz);
}
"""

    const val POINT_FRAGMENT_SHADER = """#version 300 es
precision mediump float;
in float vIntensity;
in float vDist;
out vec4 fragColor;
void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float r = dot(c, c);
    if (r > 0.25) discard;
    float alpha = smoothstep(0.25, 0.05, r);
    // Automotive danger-to-safe palette: close=red/amber, mid=emerald, far=cyan
    vec3 nearCol = vec3(1.0, 0.22, 0.28);
    vec3 midCol  = vec3(0.16, 0.92, 0.58);
    vec3 farCol  = vec3(0.18, 0.72, 1.0);
    float t1 = clamp(vDist / 4.0, 0.0, 1.0);
    float t2 = clamp((vDist - 4.0) / 8.0, 0.0, 1.0);
    vec3 col = mix(mix(nearCol, midCol, t1), farCol, t2);
    col = mix(col, vec3(1.0, 1.0, 1.0), vIntensity * 0.35);
    fragColor = vec4(col, alpha);
}
"""

    const val LINE_VERTEX_SHADER = """#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uMvp;
void main() {
    gl_Position = uMvp * vec4(aPos, 1.0);
}
"""

    const val LINE_FRAGMENT_SHADER = """#version 300 es
precision mediump float;
uniform vec4 uColor;
out vec4 fragColor;
void main() {
    fragColor = uColor;
}
"""

    const val SPRITE_VERTEX_SHADER = """#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aColor;
out vec3 vColor;
void main() {
    gl_Position = vec4(aPos, 0.0, 1.0);
    vColor = aColor;
}
"""

    const val SPRITE_FRAGMENT_SHADER = """#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 fragColor;
void main() {
    fragColor = vec4(vColor, 1.0);
}
"""

    const val TEX_SPRITE_VERTEX_SHADER = """#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
out vec2 vUv;
void main() {
    gl_Position = vec4(aPos, 0.0, 1.0);
    vUv = aUv;
}
"""

    const val TEX_SPRITE_FRAGMENT_SHADER = """#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec2 vUv;
out vec4 fragColor;
void main() {
    vec4 col = texture(uTex, vUv);
    if (col.a < 0.04) discard;
    fragColor = col;
}
"""

    fun buildProgram(vertSrc: String, fragSrc: String): Int {
        val vs = compileShader(GLES30.GL_VERTEX_SHADER, vertSrc)
        val fs = compileShader(GLES30.GL_FRAGMENT_SHADER, fragSrc)
        if (vs == 0 || fs == 0) return 0
        val prog = GLES30.glCreateProgram()
        GLES30.glAttachShader(prog, vs)
        GLES30.glAttachShader(prog, fs)
        GLES30.glLinkProgram(prog)
        val status = IntArray(1)
        GLES30.glGetProgramiv(prog, GLES30.GL_LINK_STATUS, status, 0)
        GLES30.glDeleteShader(vs)
        GLES30.glDeleteShader(fs)
        if (status[0] == 0) {
            Log.e(TAG, "GL program link failed: ${GLES30.glGetProgramInfoLog(prog)}")
            GLES30.glDeleteProgram(prog)
            return 0
        }
        return prog
    }

    private fun compileShader(type: Int, src: String): Int {
        val id = GLES30.glCreateShader(type)
        GLES30.glShaderSource(id, src)
        GLES30.glCompileShader(id)
        val status = IntArray(1)
        GLES30.glGetShaderiv(id, GLES30.GL_COMPILE_STATUS, status, 0)
        if (status[0] == 0) {
            Log.e(TAG, "GL shader compile failed: ${GLES30.glGetShaderInfoLog(id)}")
            GLES30.glDeleteShader(id)
            return 0
        }
        return id
    }
}
