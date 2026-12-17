package org.danphe.nativepro.vector

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF

/**
 * AndroidSvgFallback.kt
 * Danphe-Native Pro — Pure Android Canvas SVG Renderer Fallback (Zero-JSON, Zero-Regex).
 * Used automatically by ThorVGCanvasView if C++ ThorVG returns a non-zero status code
 * or cannot load on a given ABI, guaranteeing gauges & vector maps NEVER render blank.
 * Strictly <= 1000 lines (Rule 1).
 */
object AndroidSvgFallback {
    private fun extractAttr(tag: String, name: String): String {
        val needle = "$name="
        var pos = 0
        while (true) {
            val idx = tag.indexOf(needle, pos)
            if (idx < 0) return ""
            if (idx > 0 && tag[idx - 1].isLetterOrDigit()) {
                pos = idx + needle.length
                continue
            }
            val qIdx = idx + needle.length
            if (qIdx >= tag.length) return ""
            val q = tag[qIdx]
            if (q != '"' && q != '\'') return ""
            val end = tag.indexOf(q, qIdx + 1)
            return if (end > qIdx) tag.substring(qIdx + 1, end) else ""
        }
    }

    private fun parseFloat(s: String, def: Float = 0f): Float =
        s.trim().toFloatOrNull() ?: def

    private fun parseColor(hex: String, opacityStr: String): Int {
        val clean = hex.trim()
        val base = try {
            if (clean.startsWith("#")) Color.parseColor(clean) else Color.WHITE
        } catch (_: Exception) {
            Color.WHITE
        }
        val op = opacityStr.trim().toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f
        val a = (op * 255f).toInt().coerceIn(0, 255)
        return Color.argb(a, Color.red(base), Color.green(base), Color.blue(base))
    }

    private fun parseFloats(str: String): FloatArray {
        val out = ArrayList<Float>()
        var i = 0
        val n = str.length
        while (i < n) {
            while (i < n && (str[i] == ' ' || str[i] == ',' || str[i] == '\t' || str[i] == '\n')) i++
            if (i >= n) break
            val start = i
            if (str[i] == '-' || str[i] == '+') i++
            while (i < n && (str[i].isDigit() || str[i] == '.')) i++
            if (i > start) {
                str.substring(start, i).toFloatOrNull()?.let { out.add(it) }
            } else {
                i++
            }
        }
        return out.toFloatArray()
    }

    private fun buildPath(d: String): Path {
        val path = Path()
        val n = d.length
        var i = 0
        var cmd = ' '
        fun nextNum(): Float? {
            while (i < n && (d[i] == ' ' || d[i] == ',' || d[i] == '\t' || d[i] == '\n')) i++
            if (i >= n) return null
            if (d[i].isLetter()) return null
            val start = i
            if (d[i] == '-' || d[i] == '+') i++
            while (i < n && (d[i].isDigit() || d[i] == '.')) i++
            return if (i > start) d.substring(start, i).toFloatOrNull() else null
        }
        while (i < n) {
            while (i < n && (d[i] == ' ' || d[i] == ',' || d[i] == '\t' || d[i] == '\n')) i++
            if (i >= n) break
            if (d[i].isLetter()) {
                cmd = d[i]
                i++
            }
            when (cmd) {
                'M', 'm' -> {
                    val x = nextNum() ?: break
                    val y = nextNum() ?: break
                    path.moveTo(x, y)
                    cmd = 'L'
                }
                'L', 'l' -> {
                    val x = nextNum() ?: break
                    val y = nextNum() ?: break
                    path.lineTo(x, y)
                }
                'Q', 'q' -> {
                    val x1 = nextNum() ?: break
                    val y1 = nextNum() ?: break
                    val x2 = nextNum() ?: break
                    val y2 = nextNum() ?: break
                    path.quadTo(x1, y1, x2, y2)
                }
                'Z', 'z' -> path.close()
                else -> i++
            }
        }
        return path
    }

    fun draw(canvas: Canvas, xml: String, viewW: Int, viewH: Int) {
        if (viewW <= 0 || viewH <= 0 || xml.isEmpty()) return
        var vbW = 200f
        var vbH = 200f
        val svgStart = xml.indexOf("<svg")
        if (svgStart >= 0) {
            val svgEnd = xml.indexOf('>', svgStart)
            if (svgEnd > svgStart) {
                val vb = extractAttr(xml.substring(svgStart, svgEnd), "viewBox")
                val nums = parseFloats(vb)
                if (nums.size >= 4 && nums[2] > 0f && nums[3] > 0f) {
                    vbW = nums[2]
                    vbH = nums[3]
                }
            }
        }
        val scale = minOf(viewW / vbW, viewH / vbH)
        val ox = (viewW - vbW * scale) * 0.5f
        val oy = (viewH - vbH * scale) * 0.5f

        canvas.save()
        canvas.translate(ox, oy)
        canvas.scale(scale, scale)

        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }

        var groupDepth = 0
        var pos = 0
        while (true) {
            val lt = xml.indexOf('<', pos)
            if (lt < 0) break
            val gt = xml.indexOf('>', lt)
            if (gt < 0) break
            val tag = xml.substring(lt + 1, gt).trim()
            pos = gt + 1

            if (tag.startsWith("/g")) {
                if (groupDepth > 0) {
                    canvas.restore()
                    groupDepth--
                }
                continue
            }
            if (tag == "g" || tag.startsWith("g ")) {
                canvas.save()
                groupDepth++
                val tr = extractAttr(tag, "transform")
                val rIdx = tr.indexOf("rotate(")
                if (rIdx >= 0) {
                    val nums = parseFloats(tr.substring(rIdx + 7))
                    if (nums.size >= 3) {
                        canvas.rotate(nums[0], nums[1], nums[2])
                    } else if (nums.size == 1) {
                        canvas.rotate(nums[0], vbW * 0.5f, vbH * 0.5f)
                    }
                }
                continue
            }

            fun setupStroke(): Boolean {
                val stroke = extractAttr(tag, "stroke")
                if (stroke.isEmpty() || stroke == "none") return false
                strokePaint.color = parseColor(stroke, extractAttr(tag, "stroke-opacity"))
                strokePaint.strokeWidth = parseFloat(extractAttr(tag, "stroke-width"), 2f)
                strokePaint.strokeCap = if (extractAttr(tag, "stroke-linecap") == "round") Paint.Cap.ROUND else Paint.Cap.BUTT
                return true
            }

            fun setupFill(): Boolean {
                val fill = extractAttr(tag, "fill")
                if (fill.isEmpty() || fill == "none") return false
                fillPaint.color = parseColor(fill, extractAttr(tag, "fill-opacity"))
                return true
            }

            when {
                tag.startsWith("rect") -> {
                    val x = parseFloat(extractAttr(tag, "x"))
                    val y = parseFloat(extractAttr(tag, "y"))
                    val w = parseFloat(extractAttr(tag, "width"))
                    val h = parseFloat(extractAttr(tag, "height"))
                    val rx = parseFloat(extractAttr(tag, "rx"))
                    val rf = RectF(x, y, x + w, y + h)
                    if (setupFill()) canvas.drawRoundRect(rf, rx, rx, fillPaint)
                    if (setupStroke()) canvas.drawRoundRect(rf, rx, rx, strokePaint)
                }
                tag.startsWith("circle") -> {
                    val cx = parseFloat(extractAttr(tag, "cx"))
                    val cy = parseFloat(extractAttr(tag, "cy"))
                    val r = parseFloat(extractAttr(tag, "r"))
                    if (setupFill()) canvas.drawCircle(cx, cy, r, fillPaint)
                    if (setupStroke()) canvas.drawCircle(cx, cy, r, strokePaint)
                }
                tag.startsWith("line") -> {
                    val x1 = parseFloat(extractAttr(tag, "x1"))
                    val y1 = parseFloat(extractAttr(tag, "y1"))
                    val x2 = parseFloat(extractAttr(tag, "x2"))
                    val y2 = parseFloat(extractAttr(tag, "y2"))
                    if (setupStroke()) canvas.drawLine(x1, y1, x2, y2, strokePaint)
                }
                tag.startsWith("polygon") -> {
                    val pts = parseFloats(extractAttr(tag, "points"))
                    if (pts.size >= 6) {
                        val p = Path()
                        p.moveTo(pts[0], pts[1])
                        var k = 2
                        while (k + 1 < pts.size) {
                            p.lineTo(pts[k], pts[k + 1])
                            k += 2
                        }
                        p.close()
                        if (setupFill()) canvas.drawPath(p, fillPaint)
                        if (setupStroke()) canvas.drawPath(p, strokePaint)
                    }
                }
                tag.startsWith("path") -> {
                    val d = extractAttr(tag, "d")
                    if (d.isNotEmpty()) {
                        val p = buildPath(d)
                        if (setupFill()) canvas.drawPath(p, fillPaint)
                        if (setupStroke()) canvas.drawPath(p, strokePaint)
                    }
                }
                tag.startsWith("text") -> {
                    val closeIdx = xml.indexOf("</text>", pos)
                    if (closeIdx >= 0) {
                        val content = xml.substring(pos, closeIdx)
                        pos = closeIdx + 7
                        val tx = parseFloat(extractAttr(tag, "x"))
                        val ty = parseFloat(extractAttr(tag, "y"))
                        val fs = parseFloat(extractAttr(tag, "font-size"), 14f)
                        textPaint.textSize = fs
                        textPaint.color = parseColor(extractAttr(tag, "fill").ifEmpty { "#FFFFFF" }, "1")
                        textPaint.isFakeBoldText = extractAttr(tag, "font-weight").isNotEmpty()
                        textPaint.textAlign = when (extractAttr(tag, "text-anchor")) {
                            "middle" -> Paint.Align.CENTER
                            "end" -> Paint.Align.RIGHT
                            else -> Paint.Align.LEFT
                        }
                        canvas.drawText(content, tx, ty + fs * 0.32f, textPaint)
                    }
                }
            }
        }
        while (groupDepth > 0) {
            canvas.restore()
            groupDepth--
        }
        canvas.restore()
    }

    /**
     * Draws only <text> elements from an SVG onto a Canvas (used as an overlay after
     * C++ ThorVG renders all vector paths/circles/polygons, since ThorVG embedded builds
     * do not bundle system font files).
     */
    fun drawTextOnly(canvas: Canvas, xml: String, viewW: Int, viewH: Int) {
        if (viewW <= 0 || viewH <= 0 || xml.indexOf("<text") < 0) return
        var vbW = 200f
        var vbH = 200f
        val svgStart = xml.indexOf("<svg")
        if (svgStart >= 0) {
            val svgEnd = xml.indexOf('>', svgStart)
            if (svgEnd > svgStart) {
                val vb = extractAttr(xml.substring(svgStart, svgEnd), "viewBox")
                val nums = parseFloats(vb)
                if (nums.size >= 4 && nums[2] > 0f && nums[3] > 0f) {
                    vbW = nums[2]
                    vbH = nums[3]
                }
            }
        }
        val scale = minOf(viewW / vbW, viewH / vbH)
        val ox = (viewW - vbW * scale) * 0.5f
        val oy = (viewH - vbH * scale) * 0.5f

        canvas.save()
        canvas.translate(ox, oy)
        canvas.scale(scale, scale)

        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        var pos = 0
        while (true) {
            val lt = xml.indexOf("<text", pos)
            if (lt < 0) break
            val gt = xml.indexOf('>', lt)
            if (gt < 0) break
            val closeIdx = xml.indexOf("</text>", gt)
            if (closeIdx < 0) break
            val tag = xml.substring(lt + 1, gt)
            val content = xml.substring(gt + 1, closeIdx)
            pos = closeIdx + 7

            val tx = parseFloat(extractAttr(tag, "x"))
            val ty = parseFloat(extractAttr(tag, "y"))
            val fs = parseFloat(extractAttr(tag, "font-size"), 14f)
            textPaint.textSize = fs
            textPaint.color = parseColor(extractAttr(tag, "fill").ifEmpty { "#FFFFFF" }, "1")
            textPaint.isFakeBoldText = extractAttr(tag, "font-weight").isNotEmpty()
            textPaint.textAlign = when (extractAttr(tag, "text-anchor")) {
                "middle" -> Paint.Align.CENTER
                "end" -> Paint.Align.RIGHT
                else -> Paint.Align.LEFT
            }
            canvas.drawText(content, tx, ty + fs * 0.32f, textPaint)
        }
        canvas.restore()
    }
}
