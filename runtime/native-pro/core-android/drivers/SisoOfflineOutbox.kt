package org.danphe.nativepro.drivers

import android.content.Context
import android.util.Log
import java.io.File

/**
 * SisoOfflineOutbox.kt
 * Zero-JSON, Zero-Regex Crash-Safe WAL Outbox for offline SISO mutations (BANK_DISK_BASE 0x0300).
 * Record format: O|<pathLen>|<bodyLen>\n<path><bodyBytes>\n
 */
object SisoOfflineOutbox {
    private const val TAG = "DanpheSisoOutbox"
    private const val WAL_FILE = "danphe_siso_outbox.wal"
    private const val MAX_ENTRIES = 50
    private val lock = Any()

    data class Entry(val path: String, val body: String)

    fun isMutationBody(sisoBody: String): Boolean {
        return sisoBody.contains("K|op|PUT") ||
            sisoBody.contains("K|op|PATCH") ||
            sisoBody.contains("K|op|DEL")
    }

    fun enqueue(context: Context, path: String, body: String): Int {
        synchronized(lock) {
            val entries = readAllLocked(context).toMutableList()
            while (entries.size >= MAX_ENTRIES) entries.removeAt(0)
            entries.add(Entry(path, body))
            writeAllLocked(context, entries)
            Log.i(TAG, "Queued offline SISO mutation (${entries.size} pending) -> $path")
            return entries.size
        }
    }

    fun count(context: Context): Int {
        synchronized(lock) {
            return readAllLocked(context).size
        }
    }

    fun drain(context: Context, sender: (Entry) -> Boolean): Int {
        var replayed = 0
        synchronized(lock) {
            val entries = readAllLocked(context).toMutableList()
            if (entries.isEmpty()) return 0
            while (entries.isNotEmpty()) {
                val head = entries[0]
                val ok = try { sender(head) } catch (_: Throwable) { false }
                if (!ok) break
                entries.removeAt(0)
                replayed++
            }
            writeAllLocked(context, entries)
            if (replayed > 0) Log.i(TAG, "Replayed $replayed offline WAL SISO ops (${entries.size} remaining)")
        }
        return replayed
    }

    private fun walFile(context: Context): File = File(context.filesDir, WAL_FILE)

    private fun readAllLocked(context: Context): List<Entry> {
        val f = walFile(context)
        if (!f.exists() || f.length() <= 0L) return emptyList()
        val raw = try { f.readBytes() } catch (_: Throwable) { return emptyList() }
        val out = ArrayList<Entry>()
        var pos = 0
        while (pos < raw.size) {
            var nl = pos
            while (nl < raw.size && raw[nl] != '\n'.code.toByte()) nl++
            if (nl <= pos) { pos = nl + 1; continue }
            val hdr = String(raw, pos, nl - pos, Charsets.UTF_8)
            pos = nl + 1
            if (!hdr.startsWith("O|")) break
            val parts = hdr.split('|')
            if (parts.size < 3) break
            val pLen = parts[1].toIntOrNull() ?: break
            val bLen = parts[2].toIntOrNull() ?: break
            if (pLen < 0 || bLen < 0 || pos + pLen + bLen > raw.size) break
            val path = String(raw, pos, pLen, Charsets.UTF_8)
            pos += pLen
            val body = String(raw, pos, bLen, Charsets.UTF_8)
            pos += bLen
            if (pos < raw.size && raw[pos] == '\n'.code.toByte()) pos++
            out.add(Entry(path, body))
        }
        return out
    }

    private fun writeAllLocked(context: Context, entries: List<Entry>) {
        val f = walFile(context)
        if (entries.isEmpty()) {
            if (f.exists()) f.delete()
            return
        }
        val sb = StringBuilder()
        for (e in entries) {
            val pb = e.path.toByteArray(Charsets.UTF_8)
            val bb = e.body.toByteArray(Charsets.UTF_8)
            sb.append("O|").append(pb.size).append('|').append(bb.size).append('\n')
            sb.append(e.path).append(e.body).append('\n')
        }
        f.writeBytes(sb.toString().toByteArray(Charsets.UTF_8))
    }
}
