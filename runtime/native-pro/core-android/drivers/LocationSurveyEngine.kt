package org.danphe.nativepro.drivers

import android.location.Location
import org.danphe.nativepro.bus.TitanBus
import kotlin.math.abs
import kotlin.math.cos

/**
 * LocationSurveyEngine.kt
 * Danphe-Native Pro
 *
 * Generic GPS Walk-Around & Corner Polygon Area/Perimeter Engine (0x0168).
 * Converts GNSS (lat, lng) into local meters, filters jitter (<3m),
 * computes Shoelace polygon area (m²) + perimeter (m), and streams a live <svg> map.
 */
object LocationSurveyEngine {
    private val points = mutableListOf<Pair<Double, Double>>() // (lat, lng)
    private var isWalking = false
    private var lastLoc: Location? = null
    private var initialized = false

    fun initialize() {
        if (initialized) return
        initialized = true
        val onCmd: (Int) -> Unit = { cmd ->
            when (cmd) {
                1 -> { // Start Walk Mode
                    isWalking = true
                    lastLoc?.let { addPointIfFar(it, minMeters = 0.0) }
                    publishAll(status = 1)
                }
                2 -> { // Add Corner Point manually
                    lastLoc?.let { addPointIfFar(it, minMeters = 0.0) }
                    publishAll(status = if (isWalking) 1 else 2)
                }
                3 -> { // Pause / Finish
                    isWalking = false
                    publishAll(status = 2)
                }
                4 -> { // Reset
                    isWalking = false
                    points.clear()
                    publishAll(status = 0)
                }
            }
        }
        TitanBus.rx(RegSymbols.LOCATION_SURVEY, 0, onCmd)
        TitanBus.rx(RegSymbols.LOCATION_SURVEY, 8, onCmd)
        publishAll(status = 0)
    }

    fun onLocation(loc: Location) {
        lastLoc = loc
        if (isWalking && (!loc.hasAccuracy() || loc.accuracy <= 15f)) {
            if (addPointIfFar(loc, minMeters = 3.0)) {
                publishAll(status = 1)
            }
        }
    }

    private fun addPointIfFar(loc: Location, minMeters: Double): Boolean {
        val last = points.lastOrNull()
        if (last != null && minMeters > 0.0) {
            val res = FloatArray(1)
            Location.distanceBetween(last.first, last.second, loc.latitude, loc.longitude, res)
            if (res[0] < minMeters) return false
        }
        points.add(loc.latitude to loc.longitude)
        return true
    }

    private fun publishAll(status: Int) {
        val n = points.size
        var areaSqM = 0.0
        var perimeterM = 0.0

        if (n >= 2) {
            val refLat = points[0].first
            val refLng = points[0].second
            val mPerDegLat = 111320.0
            val mPerDegLng = 111320.0 * cos(Math.toRadians(refLat))
            val xy = points.map { (lat, lng) ->
                (lng - refLng) * mPerDegLng to (lat - refLat) * mPerDegLat
            }
            for (i in 0 until n) {
                val (x1, y1) = xy[i]
                val (x2, y2) = xy[(i + 1) % n]
                if (i < n - 1 || n >= 3) {
                    val dx = x2 - x1
                    val dy = y2 - y1
                    perimeterM += kotlin.math.sqrt(dx * dx + dy * dy)
                }
                if (n >= 3) {
                    areaSqM += (x1 * y2 - x2 * y1)
                }
            }
            areaSqM = abs(areaSqM) * 0.5
        }

        val areaInt = areaSqM.toInt()
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 1, n)
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 2, areaInt)
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 3, perimeterM.toInt())
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 5, status)
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 6, ((areaSqM / 508.72) * 100.0).toInt())
        TitanBus.tx(RegSymbols.LOCATION_SURVEY, 7, ((areaSqM / 338.63) * 100.0).toInt())
        TitanBus.txString(RegSymbols.LOCATION_SURVEY, 4, buildSvg(points))
    }

    private fun buildSvg(pts: List<Pair<Double, Double>>): String {
        if (pts.isEmpty()) {
            return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 280 180\"><rect x=\"4\" y=\"4\" width=\"272\" height=\"172\" rx=\"16\" fill=\"#0F172A\" stroke=\"#1E293B\" stroke-width=\"2\"/><line x1=\"140\" y1=\"20\" x2=\"140\" y2=\"160\" stroke=\"#1E293B\" stroke-width=\"1\"/><line x1=\"20\" y1=\"90\" x2=\"260\" y2=\"90\" stroke=\"#1E293B\" stroke-width=\"1\"/><circle cx=\"140\" cy=\"90\" r=\"8\" fill=\"#10B981\"/></svg>"
        }
        val minLat = pts.minOf { it.first }
        val maxLat = pts.maxOf { it.first }
        val minLng = pts.minOf { it.second }
        val maxLng = pts.maxOf { it.second }
        val spanLng = (maxLng - minLng).coerceAtLeast(0.00005)
        val spanLat = (maxLat - minLat).coerceAtLeast(0.00005)
        val coords = pts.map { (lat, lng) ->
            val x = (24.0 + ((lng - minLng) / spanLng) * 232.0).toInt()
            val y = (156.0 - ((lat - minLat) / spanLat) * 132.0).toInt()
            x to y
        }
        val polyPts = coords.joinToString(" ") { "${it.first},${it.second}" }
        val last = coords.last()
        val shape = if (coords.size >= 3) {
            "<polygon points=\"$polyPts\" fill=\"#10B981\" fill-opacity=\"0.28\" stroke=\"#34D399\" stroke-width=\"3\" stroke-linejoin=\"round\"/>"
        } else {
            "<polyline points=\"$polyPts\" fill=\"none\" stroke=\"#34D399\" stroke-width=\"3\" stroke-linecap=\"round\"/>"
        }
        return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 280 180\"><rect x=\"4\" y=\"4\" width=\"272\" height=\"172\" rx=\"16\" fill=\"#0F172A\" stroke=\"#1E293B\" stroke-width=\"2\"/>$shape<circle cx=\"${last.first}\" cy=\"${last.second}\" r=\"6\" fill=\"#FBBF24\" stroke=\"#FFFFFF\" stroke-width=\"2\"/></svg>"
    }
}
