package org.danphe.nativepro.drivers

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import org.danphe.nativepro.bus.TitanBus

/**
 * LocationDriver.kt
 * Danphe-Native Pro
 *
 * 100% Real Register-Driven Hardware GNSS, Fused & Network Location Driver.
 * Aligned 1-to-1 with 0x0163 in register-plan/04_HARDWARE_DEV_REGISTERS.md.
 * - Zero fake coordinates: reads most recent last known fix across all providers,
 *   triggers active single-shot getCurrentLocation (API 30+), and streams updates
 *   from FUSED, GPS, and NETWORK providers simultaneously.
 * ZERO JSON, ZERO METHOD CHANNELS. STRICTLY <= 125 LINES.
 */
class LocationDriver(private val context: Context) : LocationListener {

    private val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    @Volatile private var isListening = false
    @Volatile private var starting = false
    @Volatile private var selfUpdating = false

    fun initialize() {
        LocationSurveyEngine.initialize()
        startListening()

        TitanBus.rx(RegSymbols.LOCATION, 0) { pwr ->
            if (selfUpdating) return@rx
            if (pwr == 1) startListening() else if (pwr == 0) stopListening()
        }
    }

    fun forceRestart() {
        isListening = false
        startListening()
    }

    private fun emitState(v: Int) {
        selfUpdating = true
        try { TitanBus.tx(RegSymbols.LOCATION, 0, v) } finally { selfUpdating = false }
    }

    @SuppressLint("MissingPermission")
    fun startListening() {
        val lm = locationManager ?: return
        if (isListening || starting) return
        starting = true

        try {
            val candidates = mutableListOf<Location>()
            val providers = try { lm.allProviders } catch (_: Throwable) {
                listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
            }
            for (p in providers) {
                try {
                    lm.getLastKnownLocation(p)?.let { candidates.add(it) }
                } catch (_: Throwable) {}
            }
            val latest = candidates.maxByOrNull { it.time }

            var anyStarted = false
            val targetProviders = mutableListOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                targetProviders.add(0, LocationManager.FUSED_PROVIDER)
            }

            for (p in targetProviders) {
                try {
                    if (lm.allProviders.contains(p) && lm.isProviderEnabled(p)) {
                        lm.requestLocationUpdates(p, 1000L, 1.0f, this, Looper.getMainLooper())
                        anyStarted = true
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            try {
                                lm.getCurrentLocation(p, null, context.mainExecutor) { loc ->
                                    if (loc != null) onLocationChanged(loc)
                                }
                            } catch (_: Throwable) {}
                        }
                    }
                } catch (_: Throwable) {}
            }

            isListening = anyStarted
            if (latest != null) {
                onLocationChanged(latest)
            } else if (anyStarted) {
                emitState(2) // 2 = Acquiring real fix
            } else {
                emitState(0)
            }
        } catch (_: Throwable) {
            emitState(0)
        } finally {
            starting = false
        }
    }

    fun stopListening() {
        if (!isListening) return
        try { locationManager?.removeUpdates(this) } catch (_: Throwable) {}
        isListening = false
        emitState(0)
    }

    override fun onLocationChanged(loc: Location) {
        emitState(1) // 1 = Active Real Fix (never re-enters own rx(LOCATION, 0))
        TitanBus.tx(RegSymbols.LOCATION, 1, (loc.latitude * 1_000_000).toInt())
        TitanBus.tx(RegSymbols.LOCATION, 2, (loc.longitude * 1_000_000).toInt())
        TitanBus.tx(RegSymbols.LOCATION, 3, loc.altitude.toInt())
        val speedCmSec = (loc.speed * 100).toInt()
        TitanBus.tx(RegSymbols.LOCATION, 4, speedCmSec)
        TitanBus.tx(RegSymbols.LOCATION, 5, loc.accuracy.toInt())

        val speedKmH = (loc.speed * 3.6f).toInt()
        TitanBus.tx(RegSymbols.VEHICLE, 1, speedKmH)
        LocationSurveyEngine.onLocation(loc)
    }

    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
}
