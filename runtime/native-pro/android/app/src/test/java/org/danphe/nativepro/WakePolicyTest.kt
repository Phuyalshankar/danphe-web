package org.danphe.nativepro

import org.danphe.nativepro.services.WakePolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WakePolicyTest.kt
 * Danphe-Native Pro
 *
 * JVM proof for the pure rules behind the wake agent (0x0641 / 0x0642).
 * No Android framework is touched here; this is the logic that decides whether
 * a register write may wake the screen and whether a keyguard dismiss is asked.
 */
class WakePolicyTest {

    @Test
    fun releaseDoesNotWake() {
        assertFalse(WakePolicy.isValidCommand(WakePolicy.ACTION_RELEASE))
        assertFalse(WakePolicy.isValidCommand(9))
    }

    @Test
    fun wakeCommandsAreAccepted() {
        assertTrue(WakePolicy.isValidCommand(WakePolicy.ACTION_WAKE))
        assertTrue(WakePolicy.isValidCommand(WakePolicy.ACTION_WAKE_UNLOCK))
    }

    @Test
    fun onlyUnlockCommandAsksKeyguardDismiss() {
        assertFalse(WakePolicy.wantsKeyguardDismiss(WakePolicy.ACTION_WAKE))
        assertTrue(WakePolicy.wantsKeyguardDismiss(WakePolicy.ACTION_WAKE_UNLOCK))
    }

    @Test
    fun sourcesHaveStableNamesAndTitles() {
        assertEquals("SISO", WakePolicy.sourceName(WakePolicy.SOURCE_SISO))
        assertEquals("SMS", WakePolicy.sourceName(WakePolicy.SOURCE_SMS))
        assertEquals("CALL", WakePolicy.sourceName(WakePolicy.SOURCE_CALL))
        assertEquals("NOTIF", WakePolicy.sourceName(WakePolicy.SOURCE_NOTIF))
        assertEquals("Wake signal", WakePolicy.defaultTitle(WakePolicy.SOURCE_SISO))
        assertEquals("Incoming call", WakePolicy.defaultTitle(WakePolicy.SOURCE_CALL))
    }
}
