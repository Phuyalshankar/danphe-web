package org.danphe.nativepro.services

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.ui.WakeScreenActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * WakeAgentInstrumentationTest.kt
 * Instrumentation smoke test verifying TitanWakeService, WakeScreenActivity,
 * WakePolicy, and TitanBus wake registers inside an Android runtime.
 */
@RunWith(AndroidJUnit4::class)
class WakeAgentInstrumentationTest {

    @Test
    fun manifestResolvesWakeServiceAndActivity() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val pm = ctx.packageManager

        val serviceIntent = Intent(ctx, TitanWakeService::class.java)
            .setAction(TitanWakeService.ACTION_START)
        assertNotNull("TitanWakeService must be declared in AndroidManifest", pm.resolveService(serviceIntent, 0))

        val activityIntent = Intent(ctx, WakeScreenActivity::class.java)
        assertNotNull("WakeScreenActivity must be declared in AndroidManifest", pm.resolveActivity(activityIntent, 0))
    }

    @Test
    fun wakePolicyAndBusRegistersWorkInAndroidRuntime() {
        assertTrue(WakePolicy.isValidCommand(WakePolicy.ACTION_WAKE))
        assertTrue(WakePolicy.isValidCommand(WakePolicy.ACTION_WAKE_UNLOCK))
        assertFalse(WakePolicy.wantsKeyguardDismiss(WakePolicy.ACTION_WAKE))
        assertTrue(WakePolicy.wantsKeyguardDismiss(WakePolicy.ACTION_WAKE_UNLOCK))

        var observedStatus = -1
        val sub = TitanBus.rx(RegSymbols.REG_WAKE_STATUS, 0) { observedStatus = it }
        try {
            TitanBus.onReceiveInt(RegSymbols.REG_WAKE_STATUS, 0, 1)
            assertEquals(1, observedStatus)
        } finally {
            TitanBus.unsubscribe(sub)
        }
    }
}
