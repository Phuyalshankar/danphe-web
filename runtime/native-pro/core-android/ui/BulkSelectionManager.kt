package org.danphe.nativepro.ui

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.StorageDriver
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.layout.TitanListAdapter
import java.io.File

/**
 * SSOT for Global Long-Press Multi-Select Mode + AppBar (0x25) Flip (Slot 44 = 0x00E1)
 * + Global DB-Level Delete (Slot 44 = 0x00E3).
 *
 * Works globally across:
 *  - <list> (0x32) items via TitanListAdapter
 *  - ANY standalone <card> (0x36), <div> (0x10), or DB-bound container via onViewLongPressed()
 * Auto-provisions a Back bulk-action bar (Cancel | Count | Select All | Delete) on any <appbar>
 * that does not explicitly define a custom 2nd flip face.
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly <= 1000 lines.
 */
object BulkSelectionManager {

    private data class SelectedStandalone(
        val view: View,
        val regId: Int,
        val dbKey: String,
        val originalAlpha: Float
    )

    private var appBarReg: Int = 0
    private var appBarView: ViewGroup? = null
    private var tabBarReg: Int = 0
    private var tabBarView: ViewGroup? = null
    private var backCountLabel: TextView? = null
    private var activeAdapter: TitanListAdapter? = null
    private var activeListReg: Int = 0
    private val selectedPositions = HashSet<Int>()
    private val selectedViews = LinkedHashMap<View, SelectedStandalone>()
    private val registeredSelectableViews = LinkedHashMap<View, Pair<Int, String>>()

    var isSelectionMode: Boolean = false
        private set

    @Volatile
    private var crudRole: Int = RegSymbols.CRUD_ROLE_GUEST // Fail-closed: Guest/Read-Only until Owner(1) or Admin(2) is granted
    private var authBound: Boolean = false

    fun bindAuthRegister() {
        if (authBound) return
        authBound = true
        TitanBus.rxSticky(RegSymbols.REG_CRUD_AUTH, 0) { role ->
            crudRole = role
            if (!canFlipOrMutate() && isSelectionMode) {
                exitSelectionMode()
            }
        }
    }

    /**
     * Global 3-Tier RBAC Gate (REG_CRUD_AUTH = 0x00E0):
     *  - 0 (Guest / Kiosk): Read-only; explicit `card:flip` allowed unless `|auth=owner` / `|auth=admin`.
     *  - 1 (Self / Normal User): Full flip, inline edit, & delete on own/user items.
     *  - 2 (Admin): Full CRUD including `|auth=admin` protected items.
     */
    fun canFlipOrMutate(): Boolean = crudRole >= RegSymbols.CRUD_ROLE_OWNER

    fun isAdmin(): Boolean = crudRole >= RegSymbols.CRUD_ROLE_ADMIN

    fun isAuthorizedForAction(action: String): Boolean {
        val lower = action.lowercase()
        if (lower.contains("|auth=admin")) return isAdmin()
        if (lower.contains("|auth=owner") || lower.contains("|auth=self")) return canFlipOrMutate()
        if (lower.startsWith("card:flip:") || lower.startsWith("card:mirror:") || lower.startsWith("card:read:") || lower.startsWith("card:editable:")) {
            return true
        }
        return canFlipOrMutate()
    }

    fun registerAppBar(reg: Int, view: ViewGroup) {
        bindAuthRegister()
        appBarReg = reg
        appBarView = view
        ensureFlippableAppBar(view)
    }

    fun registerTabBar(reg: Int, view: ViewGroup) {
        bindAuthRegister()
        tabBarReg = reg
        tabBarView = view
        if (view.childCount >= 2 && view.tag != "flipped") {
            view.getChildAt(0).visibility = View.VISIBLE
            view.getChildAt(1).visibility = View.GONE
        }
    }

    fun registerSelectableView(view: View, regId: Int, dbKey: String = "") {
        registeredSelectableViews[view] = Pair(regId, dbKey)
    }

    fun clearRegistrations() {
        registeredSelectableViews.clear()
        selectedViews.clear()
        selectedPositions.clear()
        isSelectionMode = false
        appBarView = null
        tabBarView = null
        backCountLabel = null
    }

    /**
     * Guarantees every <appbar> (0x25) has exactly 2 flip faces:
     *  - Child 0: Front bar (developer's original AppBar content)
     *  - Child 1: Back bar (either developer's custom 2nd face, or auto-injected Global Bulk Action Bar)
     */
    private fun ensureFlippableAppBar(appBar: ViewGroup) {
        val hasExplicitFlipFaces = appBar.childCount == 2 &&
            appBar.getChildAt(0) is ViewGroup &&
            appBar.getChildAt(1) is ViewGroup &&
            appBar.getChildAt(1).tag == "appbar_back"

        if (!hasExplicitFlipFaces && appBar.getTag(0x7F000044) != "auto_wrapped") {
            val ctx = appBar.context
            val frontWrap = LinearLayout(ctx).apply {
                orientation = if (appBar is LinearLayout) appBar.orientation else LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            }
            val existing = ArrayList<View>(appBar.childCount)
            for (i in 0 until appBar.childCount) existing.add(appBar.getChildAt(i))
            appBar.removeAllViews()
            for (c in existing) frontWrap.addView(c)

            val backBar = buildDefaultBulkBackBar(ctx)
            if (appBar is LinearLayout) {
                appBar.orientation = LinearLayout.VERTICAL
            }
            appBar.addView(frontWrap)
            appBar.addView(backBar)
            appBar.setTag(0x7F000044, "auto_wrapped")
        }

        if (appBar.childCount >= 2 && appBar.tag != "flipped") {
            appBar.getChildAt(0).visibility = View.VISIBLE
            appBar.getChildAt(1).visibility = View.GONE
        }
    }

    private fun buildDefaultBulkBackBar(ctx: Context): LinearLayout {
        val dp = ctx.resources.displayMetrics.density
        fun dpPx(v: Int) = (v * dp).toInt()
        fun pillBg(fillHex: String, strokeHex: String) = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dpPx(10).toFloat()
            setColor(Color.parseColor(fillHex))
            setStroke(dpPx(1), Color.parseColor(strokeHex))
        }

        val bar = LinearLayout(ctx).apply {
            tag = "appbar_back"
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dpPx(6), dpPx(4), dpPx(6), dpPx(4))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            visibility = View.GONE
        }

        val cancelBtn = TextView(ctx).apply {
            text = "✕ Cancel"
            textSize = 12f
            setTextColor(Color.WHITE)
            setPadding(dpPx(10), dpPx(6), dpPx(10), dpPx(6))
            background = pillBg("#334155", "#64748B")
            setOnClickListener { handleBulkAction(ctx, "bulk:cancel") }
        }

        val countTv = TextView(ctx).apply {
            text = "1 Selected"
            textSize = 13f
            setTextColor(Color.parseColor("#38BDF8"))
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        backCountLabel = countTv

        val allBtn = TextView(ctx).apply {
            text = "All"
            textSize = 12f
            setTextColor(Color.WHITE)
            setPadding(dpPx(10), dpPx(6), dpPx(10), dpPx(6))
            background = pillBg("#1E3A8A", "#3B82F6")
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { marginEnd = dpPx(6) }
            setOnClickListener { handleBulkAction(ctx, "bulk:selectall") }
        }

        val delBtn = TextView(ctx).apply {
            text = "Delete"
            textSize = 12f
            setTextColor(Color.WHITE)
            setPadding(dpPx(12), dpPx(6), dpPx(12), dpPx(6))
            background = pillBg("#BE123C", "#F43F5E")
            setOnClickListener { handleBulkAction(ctx, "bulk:delete") }
        }

        bar.addView(cancelBtn)
        bar.addView(countTv)
        bar.addView(allBtn)
        bar.addView(delBtn)
        return bar
    }

    private fun updateSelectionCountLabel() {
        val total = selectedPositions.size + selectedViews.size
        backCountLabel?.post { backCountLabel?.text = "$total Selected" }
    }

    fun isSelected(position: Int): Boolean = isSelectionMode && selectedPositions.contains(position)

    fun isViewSelected(view: View): Boolean = isSelectionMode && selectedViews.containsKey(view)

    fun onItemLongPressed(adapter: TitanListAdapter, listReg: Int, position: Int) {
        if (!canFlipOrMutate() || position < 0) return
        activeAdapter = adapter
        activeListReg = listReg
        if (!isSelectionMode) {
            isSelectionMode = true
            selectedPositions.clear()
            selectedPositions.add(position)
            setAppBarFlipped(true)
            updateSelectionCountLabel()
            adapter.notifyDataSetChanged()
        } else {
            toggleSelection(position)
        }
    }

    fun onViewLongPressed(view: View, regId: Int, dbKey: String = "") {
        if (!canFlipOrMutate()) {
            Toast.makeText(view.context, "Owner Mode ON गर्नुहोस् (long-press unlock)", Toast.LENGTH_SHORT).show()
            return
        }
        if (!isSelectionMode) {
            isSelectionMode = true
            selectStandaloneView(view, regId, dbKey)
            setAppBarFlipped(true)
            updateSelectionCountLabel()
        } else {
            toggleViewSelection(view, regId, dbKey)
        }
    }

    fun toggleViewSelection(view: View, regId: Int, dbKey: String = "") {
        if (!isSelectionMode) return
        val existing = selectedViews.remove(view)
        if (existing != null) {
            view.alpha = existing.originalAlpha
        } else {
            selectStandaloneView(view, regId, dbKey)
        }
        if (selectedPositions.isEmpty() && selectedViews.isEmpty()) {
            exitSelectionMode()
        } else {
            updateSelectionCountLabel()
        }
    }

    private fun selectStandaloneView(view: View, regId: Int, dbKey: String) {
        if (selectedViews.containsKey(view)) return
        selectedViews[view] = SelectedStandalone(view, regId, dbKey, view.alpha)
        view.alpha = 0.55f
    }

    fun toggleSelection(position: Int) {
        if (!isSelectionMode || position < 0) return
        if (!selectedPositions.add(position)) {
            selectedPositions.remove(position)
        }
        if (selectedPositions.isEmpty() && selectedViews.isEmpty()) {
            exitSelectionMode()
        } else {
            updateSelectionCountLabel()
            activeAdapter?.notifyItemChanged(position)
        }
    }

    fun handleBulkAction(context: Context, action: String) {
        when (action) {
            "bulk:cancel" -> exitSelectionMode()
            "bulk:selectall" -> selectAll(context)
            "bulk:delete" -> executeBulkDelete(context)
            "bulk:download" -> executeBulkDownload(context)
            "bulk:share" -> executeBulkShare(context)
        }
    }

    private fun selectAll(context: Context) {
        var total = 0
        val adapter = activeAdapter
        if (adapter != null && adapter.itemCount > 0) {
            selectedPositions.clear()
            for (i in 0 until adapter.itemCount) selectedPositions.add(i)
            adapter.notifyDataSetChanged()
            total += adapter.itemCount
        }
        for ((v, meta) in registeredSelectableViews) {
            if (v.visibility == View.VISIBLE) {
                selectStandaloneView(v, meta.first, meta.second)
            }
        }
        total += selectedViews.size
        updateSelectionCountLabel()
        if (total > 0) {
            Toast.makeText(context, "Selected $total items", Toast.LENGTH_SHORT).show()
        }
    }

    private fun executeBulkDelete(context: Context) {
        if (!canFlipOrMutate()) {
            Toast.makeText(context, "Owner Mode ON गर्नुहोस् (Delete unlock)", Toast.LENGTH_SHORT).show()
            exitSelectionMode()
            return
        }
        if (selectedPositions.isEmpty() && selectedViews.isEmpty()) {
            exitSelectionMode()
            return
        }
        var deleted = 0

        // 1. Delete selected <list> rows from C++ Disk DB + REST sync
        if (selectedPositions.isNotEmpty() && activeListReg > 0) {
            val sortedDesc = selectedPositions.sortedDescending()
            for (pos in sortedDesc) {
                val itemId = extractField(activeListReg, pos, "id")
                if (TitanCppDiskBridge.isAvailable() && TitanCppDiskBridge.nativeDeleteRow(activeListReg, pos)) {
                    deleted++
                    if (itemId.isNotEmpty()) HttpDriver.syncDelete(activeListReg, itemId)
                }
            }
            activeAdapter?.refreshFromDisk()
        }

        // 2. Delete selected standalone <card> / <div> items at C++ Disk DB level + hide view
        if (selectedViews.isNotEmpty()) {
            val copy = selectedViews.values.toList()
            for (item in copy) {
                var dbDeleted = false
                if (TitanCppDiskBridge.isAvailable()) {
                    // KV-bound standalone (rx=Storage.KV_Val.dataPtr): delete the pair addressed
                    // by the current KV key register (0x0301:2) — a real KV delete.
                    var kvKey = item.dbKey
                    if (kvKey.isEmpty() && item.regId == StorageDriver.REG_STORAGE_VAL) {
                        kvKey = TitanBus.getLastString(StorageDriver.REG_STORAGE_KEY, 2) ?: ""
                    }
                    if (kvKey.isNotEmpty() && TitanCppDiskBridge.nativeDeleteKV(kvKey)) {
                        dbDeleted = true
                    }
                    if (item.regId > 0) {
                        if (TitanCppDiskBridge.nativeGetRowCount(item.regId) > 0) {
                            TitanCppDiskBridge.nativeClearRows(item.regId)
                            dbDeleted = true
                        }
                        if (TitanCppDiskBridge.nativeDeleteKV("reg_${item.regId}")) {
                            dbDeleted = true
                        }
                    }
                }
                if (item.regId > 0) {
                    TitanBus.tx(item.regId, 44, RegSymbols.TARGET_DELETE)
                }
                item.view.alpha = item.originalAlpha
                item.view.visibility = View.GONE
                if (dbDeleted) deleted++
            }
            selectedViews.clear()
        }

        exitSelectionMode()
        Toast.makeText(context, "Deleted $deleted item(s) from DB", Toast.LENGTH_SHORT).show()
    }

    private fun executeBulkDownload(context: Context) {
        val text = buildSelectedSummary()
        if (text.isEmpty()) {
            exitSelectionMode()
            return
        }
        val dir = context.getExternalFilesDir(null) ?: context.filesDir
        val outFile = File(dir, "danphe_export_${System.currentTimeMillis()}.txt")
        outFile.writeText(text)
        val count = selectedPositions.size + selectedViews.size
        exitSelectionMode()
        Toast.makeText(context, "Saved $count items to ${outFile.name}", Toast.LENGTH_SHORT).show()
    }

    private fun executeBulkShare(context: Context) {
        val text = buildSelectedSummary()
        if (text.isEmpty()) {
            exitSelectionMode()
            return
        }
        TitanBus.txString(RegSymbols.INTENT_USER_ACTIONS, 2, text)
        exitSelectionMode()
    }

    private fun buildSelectedSummary(): String {
        if (selectedPositions.isEmpty() || activeListReg <= 0 || !TitanCppDiskBridge.isAvailable()) return ""
        val sb = StringBuilder()
        for (pos in selectedPositions.sorted()) {
            val raw = TitanCppDiskBridge.nativeGetRowFields(activeListReg, pos)
            if (raw.isEmpty()) continue
            if (sb.isNotEmpty()) sb.append('\n')
            var first = true
            for (entry in raw) {
                val idx = entry.indexOf('\u001F')
                if (idx > 0) {
                    if (!first) sb.append(" | ")
                    sb.append(entry.substring(0, idx)).append(": ").append(entry.substring(idx + 1))
                    first = false
                }
            }
        }
        return sb.toString()
    }

    private fun extractField(regId: Int, position: Int, targetKey: String): String {
        if (!TitanCppDiskBridge.isAvailable()) return ""
        val raw = TitanCppDiskBridge.nativeGetRowFields(regId, position)
        for (entry in raw) {
            val idx = entry.indexOf('\u001F')
            if (idx > 0 && entry.substring(0, idx).equals(targetKey, ignoreCase = true)) {
                return entry.substring(idx + 1)
            }
        }
        return ""
    }

    private fun setAppBarFlipped(showBack: Boolean) {
        val view = appBarView
        if (view != null) {
            val currentlyFlipped = (view.tag == "flipped")
            if (appBarReg > 0 && currentlyFlipped != showBack) {
                TitanBus.tx(appBarReg, 44, RegSymbols.TARGET_FLIP)
            }
        }
        val tb = tabBarView
        if (tb != null && tb.childCount >= 2) {
            val tbFlipped = (tb.tag == "flipped")
            if (tabBarReg > 0 && tbFlipped != showBack) {
                TitanBus.tx(tabBarReg, 44, RegSymbols.TARGET_FLIP)
            }
        }
    }

    private fun exitSelectionMode() {
        isSelectionMode = false
        selectedPositions.clear()
        for (item in selectedViews.values) {
            item.view.alpha = item.originalAlpha
        }
        selectedViews.clear()
        setAppBarFlipped(false)
        activeAdapter?.notifyDataSetChanged()
    }
}
