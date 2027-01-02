package org.danphe.nativepro.bus

import java.nio.ByteBuffer

/**
 * TitanBus.kt
 * Danphe-Native Pro Kotlin Native Engine
 *
 * Master 16-bit Register Memory Highway.
 * 100% REGEX-FREE, 100% ZERO-JSON, 100% ZERO STRING ACTIONS.
 * Maps 65,536 registers x 256 slots directly into primitive memory tables.
 * Portable: zero Android framework dependence on core table lookup.
 * Kept strictly under 1000 lines (Rule 1).
 */
object TitanBus {
    fun interface Subscription {
        fun unsubscribe()
    }

    private data class IntListener(val bankName: String, val fn: (Int) -> Unit, val ownerKey: String? = null)
    private data class StringListener(val bankName: String, val fn: (String) -> Unit, val ownerKey: String? = null)
    private data class BufferListener(val bankName: String, val fn: (ByteBuffer) -> Unit)

    // Multi-subscriber lookup table for integer callbacks: key = (reg << 16) | slot
    private val rxIntTable = HashMap<Long, MutableList<IntListener>>()

    // Multi-subscriber lookup table for string callbacks
    private val rxStringTable = HashMap<Long, MutableList<StringListener>>()

    // Multi-subscriber lookup table for raw byte buffers (PCM, Video)
    private val rxBufferTable = HashMap<Long, MutableList<BufferListener>>()

    // Sticky last-value cache so late UI subscribers & hotpatch reloads get instant live state
    private val lastIntValues = HashMap<Long, Int>()
    private val lastStringValues = HashMap<Long, String>()
    private val rxArrayTable = HashMap<Long, MutableList<(IntArray) -> Unit>>()
    private val lastArrayValues = HashMap<Long, IntArray>()
    private val rxKeyTable = HashMap<String, MutableList<(String) -> Unit>>()
    private val lastKeyValues = HashMap<String, String>()
    private val intObservers = java.util.concurrent.CopyOnWriteArrayList<(Int, Int, Int) -> Unit>()
    private val stringObservers = java.util.concurrent.CopyOnWriteArrayList<(Int, Int, String) -> Unit>()

    fun addIntObserver(observer: (reg: Int, slot: Int, value: Int) -> Unit) {
        if (!intObservers.contains(observer)) intObservers.add(observer)
    }

    fun addStringObserver(observer: (reg: Int, slot: Int, value: String) -> Unit) {
        if (!stringObservers.contains(observer)) stringObservers.add(observer)
    }

    private fun key(reg: Int, slot: Int): Long =
        (reg.toLong() shl 16) or (slot.toLong() and 0xFFFFL)

    /**
     * Remove a previously registered subscription handle.
     */
    fun unsubscribe(subscription: Subscription) {
        subscription.unsubscribe()
    }

    /**
     * Listen for integer updates on register (reg, slot).
     */
    fun rx(reg: Int, slot: Int, callback: (Int) -> Unit): Subscription =
        rxTagged(reg, slot, "Bank", callback)

    /**
     * Listen with an explicit bank name so a throwing bank is named in the trace.
     */
    fun rxTagged(reg: Int, slot: Int, bankName: String, callback: (Int) -> Unit): Subscription {
        val k = key(reg, slot)
        val listener = IntListener(bankName, callback)
        synchronized(rxIntTable) {
            rxIntTable.getOrPut(k) { mutableListOf() }.add(listener)
        }
        return Subscription {
            synchronized(rxIntTable) {
                val list = rxIntTable[k] ?: return@synchronized
                list.remove(listener)
                if (list.isEmpty()) rxIntTable.remove(k)
            }
        }
    }

    /**
     * Idempotent listener registration keyed by ownerKey: replaces any previous
     * listener for the same (ownerKey, reg, slot) so Activity/View re-creation
     * never leaks or duplicates callbacks.
     */
    fun bindOnce(
        ownerKey: String,
        reg: Int,
        slot: Int,
        bankName: String = "Bank",
        callback: (Int) -> Unit
    ): Subscription {
        val k = key(reg, slot)
        val listener = IntListener(bankName, callback, ownerKey)
        synchronized(rxIntTable) {
            val list = rxIntTable.getOrPut(k) { mutableListOf() }
            list.removeAll { it.ownerKey == ownerKey }
            list.add(listener)
        }
        return Subscription {
            synchronized(rxIntTable) {
                val list = rxIntTable[k] ?: return@synchronized
                list.remove(listener)
                if (list.isEmpty()) rxIntTable.remove(k)
            }
        }
    }

    fun getLastInt(reg: Int, slot: Int, defaultVal: Int = 0): Int {
        return synchronized(rxIntTable) { lastIntValues[key(reg, slot)] ?: defaultVal }
    }

    /**
     * Listen for integer updates and immediately replay the latest cached value if present.
     */
    fun rxSticky(reg: Int, slot: Int, callback: (Int) -> Unit): Subscription {
        val sub = rx(reg, slot, callback)
        val cached = synchronized(rxIntTable) { lastIntValues[key(reg, slot)] }
        if (cached != null) {
            try { callback.invoke(cached) } catch (_: Throwable) {}
        }
        return sub
    }

    /**
     * Listen for UTF-8 string updates on register (reg, slot).
     */
    fun rxString(reg: Int, slot: Int, callback: (String) -> Unit): Subscription =
        rxStringTagged(reg, slot, "Bank", callback)

    /**
     * Listen for strings with an explicit bank name for fault attribution.
     */
    fun rxStringTagged(reg: Int, slot: Int, bankName: String, callback: (String) -> Unit): Subscription {
        val k = key(reg, slot)
        val listener = StringListener(bankName, callback)
        synchronized(rxStringTable) {
            rxStringTable.getOrPut(k) { mutableListOf() }.add(listener)
        }
        return Subscription {
            synchronized(rxStringTable) {
                val list = rxStringTable[k] ?: return@synchronized
                list.remove(listener)
                if (list.isEmpty()) rxStringTable.remove(k)
            }
        }
    }

    /**
     * Idempotent string listener registration keyed by ownerKey.
     */
    fun bindStringOnce(
        ownerKey: String,
        reg: Int,
        slot: Int,
        bankName: String = "Bank",
        callback: (String) -> Unit
    ): Subscription {
        val k = key(reg, slot)
        val listener = StringListener(bankName, callback, ownerKey)
        synchronized(rxStringTable) {
            val list = rxStringTable.getOrPut(k) { mutableListOf() }
            list.removeAll { it.ownerKey == ownerKey }
            list.add(listener)
        }
        return Subscription {
            synchronized(rxStringTable) {
                val list = rxStringTable[k] ?: return@synchronized
                list.remove(listener)
                if (list.isEmpty()) rxStringTable.remove(k)
            }
        }
    }

    /**
     * Remove all int and string listeners registered under ownerKey (e.g. onDestroy).
     */
    fun unbindOwner(ownerKey: String) {
        synchronized(rxIntTable) {
            val it = rxIntTable.entries.iterator()
            while (it.hasNext()) {
                val entry = it.next()
                entry.value.removeAll { l -> l.ownerKey == ownerKey }
                if (entry.value.isEmpty()) it.remove()
            }
        }
        synchronized(rxStringTable) {
            val it = rxStringTable.entries.iterator()
            while (it.hasNext()) {
                val entry = it.next()
                entry.value.removeAll { l -> l.ownerKey == ownerKey }
                if (entry.value.isEmpty()) it.remove()
            }
        }
    }

    fun listenerCount(reg: Int, slot: Int): Int =
        synchronized(rxIntTable) { rxIntTable[key(reg, slot)]?.size ?: 0 }

    fun stringListenerCount(reg: Int, slot: Int): Int =
        synchronized(rxStringTable) { rxStringTable[key(reg, slot)]?.size ?: 0 }

    /**
     * Listen for UTF-8 string updates and immediately replay the latest cached value if present.
     */
    fun rxStringSticky(reg: Int, slot: Int, callback: (String) -> Unit): Subscription {
        val sub = rxString(reg, slot, callback)
        val cached = synchronized(rxStringTable) { lastStringValues[key(reg, slot)] }
        if (cached != null) {
            try { callback.invoke(cached) } catch (_: Throwable) {}
        }
        return sub
    }

    fun getLastString(reg: Int, slot: Int): String? {
        return synchronized(rxStringTable) { lastStringValues[key(reg, slot)] }
    }

    fun rxArraySticky(reg: Int, slot: Int, callback: (IntArray) -> Unit): Subscription {
        val k = key(reg, slot)
        val cached = synchronized(rxArrayTable) {
            rxArrayTable.getOrPut(k) { mutableListOf() }.add(callback)
            lastArrayValues[k]
        }
        if (cached != null) {
            try { callback.invoke(cached) } catch (_: Throwable) {}
        }
        return Subscription {
            synchronized(rxArrayTable) {
                val list = rxArrayTable[k] ?: return@synchronized
                list.remove(callback)
                if (list.isEmpty()) rxArrayTable.remove(k)
            }
        }
    }

    fun txArray(reg: Int, slot: Int, values: IntArray, bankName: String = "App") {
        SisoRingTracer.record("TX_ARR", reg, slot, "len=${values.size}", bankName)
        deliverArray(reg, slot, values)
    }

    fun getArrayLen(reg: Int, slot: Int): Int {
        return synchronized(rxArrayTable) { lastArrayValues[key(reg, slot)]?.size ?: 0 }
    }

    fun getArrayItem(reg: Int, slot: Int, index: Int): Int {
        val arr = synchronized(rxArrayTable) { lastArrayValues[key(reg, slot)] } ?: return 0
        return if (index in arr.indices) arr[index] else 0
    }

    fun newArray(reg: Int, slot: Int, bankName: String = "LogicVM") {
        SisoRingTracer.record("ARR_NEW", reg, slot, "len=0", bankName)
        deliverArray(reg, slot, IntArray(0))
    }

    fun pushArrayItem(reg: Int, slot: Int, value: Int, bankName: String = "LogicVM") {
        val next = synchronized(rxArrayTable) {
            val cur = lastArrayValues[key(reg, slot)] ?: IntArray(0)
            val out = IntArray(cur.size + 1)
            System.arraycopy(cur, 0, out, 0, cur.size)
            out[cur.size] = value
            out
        }
        SisoRingTracer.record("ARR_PUSH", reg, slot, "len=${next.size}", bankName)
        deliverArray(reg, slot, next)
    }

    fun setArrayItem(reg: Int, slot: Int, index: Int, value: Int, bankName: String = "LogicVM") {
        val next = synchronized(rxArrayTable) {
            val cur = lastArrayValues[key(reg, slot)] ?: return@synchronized null
            if (index !in cur.indices) return@synchronized null
            val out = cur.copyOf()
            out[index] = value
            out
        } ?: return
        SisoRingTracer.record("ARR_SET", reg, slot, "[$index]=$value", bankName)
        deliverArray(reg, slot, next)
    }

    fun deleteArrayItem(reg: Int, slot: Int, index: Int, bankName: String = "LogicVM") {
        val next = synchronized(rxArrayTable) {
            val cur = lastArrayValues[key(reg, slot)] ?: return@synchronized null
            if (index !in cur.indices) return@synchronized null
            val out = IntArray(cur.size - 1)
            var dst = 0
            for (i in cur.indices) {
                if (i != index) out[dst++] = cur[i]
            }
            out
        } ?: return
        SisoRingTracer.record("ARR_DEL", reg, slot, "idx=$index,len=${next.size}", bankName)
        deliverArray(reg, slot, next)
    }

    fun clearArray(reg: Int, slot: Int, bankName: String = "LogicVM") {
        SisoRingTracer.record("ARR_CLEAR", reg, slot, "len=0", bankName)
        deliverArray(reg, slot, IntArray(0))
    }

    fun rxKeySticky(reg: Int, keyName: String, callback: (String) -> Unit): Subscription {
        val k = "$reg:${keyName.lowercase()}"
        val cached = synchronized(rxKeyTable) {
            rxKeyTable.getOrPut(k) { mutableListOf() }.add(callback)
            lastKeyValues[k]
        }
        if (cached != null) {
            try { callback.invoke(cached) } catch (_: Throwable) {}
        }
        return Subscription {
            synchronized(rxKeyTable) {
                val list = rxKeyTable[k] ?: return@synchronized
                list.remove(callback)
                if (list.isEmpty()) rxKeyTable.remove(k)
            }
        }
    }

    fun txKey(reg: Int, keyName: String, value: String) {
        val lower = keyName.lowercase()
        val keys = if (reg != 0) listOf("$reg:$lower", "0:$lower") else listOf("0:$lower")
        for (k in keys) {
            val callbacks = synchronized(rxKeyTable) {
                lastKeyValues[k] = value
                rxKeyTable[k]?.toList()
            } ?: continue
            for (cb in callbacks) {
                try { cb.invoke(value) } catch (_: Throwable) {}
            }
        }
    }

    /**
     * Listen for raw byte buffer updates on register (reg, slot).
     */
    fun rxBuffer(reg: Int, slot: Int, callback: (ByteBuffer) -> Unit): Subscription =
        rxBufferTagged(reg, slot, "Bank", callback)

    fun rxBufferTagged(reg: Int, slot: Int, bankName: String, callback: (ByteBuffer) -> Unit): Subscription {
        val k = key(reg, slot)
        val listener = BufferListener(bankName, callback)
        synchronized(rxBufferTable) {
            rxBufferTable.getOrPut(k) { mutableListOf() }.add(listener)
        }
        return Subscription {
            synchronized(rxBufferTable) {
                val list = rxBufferTable[k] ?: return@synchronized
                list.remove(listener)
                if (list.isEmpty()) rxBufferTable.remove(k)
            }
        }
    }

    /**
     * Transmit integer update from Android to the SISO Highway and local subscribers.
     */
    fun tx(reg: Int, slot: Int, value: Int, bankName: String = "App") {
        SisoRingTracer.record("TX", reg, slot, value.toString(), bankName)
        deliverInt(reg, slot, value)
        NativeSisoEngine.dispatchInt(DualBusType.DATA, reg, slot, value)
    }

    /**
     * Transmit string update from Android to the SISO Highway and local subscribers.
     */
    fun txString(reg: Int, slot: Int, value: String, bankName: String = "App") {
        SisoRingTracer.record("TX_STR", reg, slot, value.take(32), bankName)
        deliverString(reg, slot, value)
        NativeSisoEngine.dispatchString(DualBusType.DATA, reg, slot, value)
    }

    /**
     * Internal incoming dispatch from SISO Engine into Kotlin listeners with fault-isolation.
     */
    fun onReceiveInt(reg: Int, slot: Int, value: Int) {
        SisoRingTracer.record("RX_NET", reg, slot, value.toString(), "Remote")
        deliverInt(reg, slot, value)
    }

    fun onReceiveString(reg: Int, slot: Int, value: String) {
        SisoRingTracer.record("RX_STR", reg, slot, value.take(32), "Remote")
        deliverString(reg, slot, value)
    }

    fun onReceiveBuffer(reg: Int, slot: Int, buffer: ByteBuffer) {
        SisoRingTracer.record("RX_BUF", reg, slot, "len=${buffer.remaining()}", "Remote")
        val listeners = synchronized(rxBufferTable) { rxBufferTable[key(reg, slot)]?.toList() } ?: return
        for (listener in listeners) {
            try {
                listener.fn.invoke(buffer)
            } catch (e: Throwable) {
                SisoRingTracer.logBankError(listener.bankName, reg, slot, e)
            }
        }
    }

    private fun deliverInt(reg: Int, slot: Int, value: Int) {
        val k = key(reg, slot)
        val listeners = synchronized(rxIntTable) {
            lastIntValues[k] = value
            rxIntTable[k]?.toList()
        }
        for (obs in intObservers) {
            try { obs.invoke(reg, slot, value) } catch (_: Throwable) {}
        }
        if (listeners == null) return
        for (listener in listeners) {
            try {
                listener.fn.invoke(value)
            } catch (e: Throwable) {
                SisoRingTracer.logBankError(listener.bankName, reg, slot, e)
            }
        }
    }

    private fun deliverString(reg: Int, slot: Int, value: String) {
        val k = key(reg, slot)
        val listeners = synchronized(rxStringTable) {
            lastStringValues[k] = value
            rxStringTable[k]?.toList()
        }
        for (obs in stringObservers) {
            try { obs.invoke(reg, slot, value) } catch (_: Throwable) {}
        }
        if (listeners == null) return
        for (listener in listeners) {
            try {
                listener.fn.invoke(value)
            } catch (e: Throwable) {
                SisoRingTracer.logBankError(listener.bankName, reg, slot, e)
            }
        }
    }

    private fun deliverArray(reg: Int, slot: Int, values: IntArray) {
        val k = key(reg, slot)
        val listeners = synchronized(rxArrayTable) {
            lastArrayValues[k] = values
            rxArrayTable[k]?.toList()
        } ?: return
        for (listener in listeners) {
            try {
                listener.invoke(values)
            } catch (e: Throwable) {
                SisoRingTracer.logBankError("ArrayBank", reg, slot, e)
            }
        }
    }
}
