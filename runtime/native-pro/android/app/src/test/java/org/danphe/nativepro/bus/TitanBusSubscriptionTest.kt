package org.danphe.nativepro.bus

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * TitanBusSubscriptionTest.kt
 * Verifies real JVM lifecycle cleanup:
 *  1. rx() returns a Subscription handle that unsubscribe() removes cleanly.
 *  2. bindOnce() / bindStringOnce() replaces prior listeners for the same ownerKey.
 *  3. unbindOwner() removes all int & string listeners owned by that key.
 */
class TitanBusSubscriptionTest {

    @Test
    fun unsubscribeStopsIntDelivery() {
        val reg = 0x8310
        val slot = 1
        var hits = 0

        val sub = TitanBus.rx(reg, slot) { hits += it }
        assertEquals(1, TitanBus.listenerCount(reg, slot))

        TitanBus.onReceiveInt(reg, slot, 5)
        assertEquals(5, hits)

        TitanBus.unsubscribe(sub)
        assertEquals(0, TitanBus.listenerCount(reg, slot))

        TitanBus.onReceiveInt(reg, slot, 7)
        assertEquals(5, hits)
    }

    @Test
    fun bindOncePreventsDuplicateAccumulationOnRecreate() {
        val reg = 0x8311
        val slot = 2
        val owner = "TestActivity.recreate"
        var lastSeen = -1
        var callCount = 0

        TitanBus.bindOnce(owner, reg, slot, "TestBank") { callCount += 1; lastSeen = 1 }
        TitanBus.bindOnce(owner, reg, slot, "TestBank") { callCount += 1; lastSeen = 2 }
        TitanBus.bindOnce(owner, reg, slot, "TestBank") { callCount += 1; lastSeen = 3 }

        assertEquals(1, TitanBus.listenerCount(reg, slot))

        TitanBus.onReceiveInt(reg, slot, 99)
        assertEquals(1, callCount)
        assertEquals(3, lastSeen)

        TitanBus.unbindOwner(owner)
        assertEquals(0, TitanBus.listenerCount(reg, slot))
    }

    @Test
    fun bindStringOnceAndUnbindOwnerCleansUp() {
        val reg = 0x8312
        val slot = 4
        val owner = "TestActivity.media"
        var received = ""

        TitanBus.bindStringOnce(owner, reg, slot, "TestBank") { received = "v1:$it" }
        TitanBus.bindStringOnce(owner, reg, slot, "TestBank") { received = "v2:$it" }

        assertEquals(1, TitanBus.stringListenerCount(reg, slot))
        TitanBus.onReceiveString(reg, slot, "photo.jpg")
        assertEquals("v2:photo.jpg", received)

        TitanBus.unbindOwner(owner)
        assertEquals(0, TitanBus.stringListenerCount(reg, slot))
        TitanBus.onReceiveString(reg, slot, "ignored.jpg")
        assertEquals("v2:photo.jpg", received)
    }
}
