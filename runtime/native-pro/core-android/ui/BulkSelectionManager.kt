package org.danphe.nativepro.ui

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.util.WeakHashMap
import java.util.concurrent.Executors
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

    /**
     * Unified bulk-selection adapter contract shared by <list> (TitanListAdapter)
     * and <data-table> (NativeDataTableView) without duplicating selection logic.
     */
    interface BulkListTarget {
        fun bulkItemCount(): Int
        fun bulkNotifyAll()
        fun bulkNotifyItem(position: Int)
        fun bulkDeletePositions(sortedDesc: List<Int>, onDone: (deletedCount: Int) -> Unit)
        fun bulkExportSummary(positions: List<Int>): String
    }

    private data class SelectedStandalone(
        val view: View,
        val regId: Int,
        val dbKey: String,
        val originalAlpha: Float
    )

    private val bulkExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var appBarReg: Int = 0
    private var appBarView: ViewGroup? = null
    private var tabBarReg: Int = 0
    private var tabBarView: ViewGroup? = null
    private var backCountLabel: TextView? = null
    private var activeAdapter: TitanListAdapter? = null
    private var activeTarget: BulkListTarget? = null
    private var activeListReg: Int = 0
    private var selectAllMode: Boolean = false
    private val selectedPositions = HashSet<Int>()
    private val excludedPositions = HashSet<Int>()
    private val selectedViews = LinkedHashMap<View, SelectedStandalone>()
    private val registeredSelectableViews = LinkedHashMap<View, Pair<Int, String>>()
    private val selectionClickAttached = WeakHashMap<View, Boolean>()
    private val tickOverlays = WeakHashMap<View, Pair<SelectionTickDrawable, View.OnLayoutChangeListener>>()

    @Volatile
    var isBusy: Boolean = false
        private set

    /**
     * Draws a non-intrusive selection ring + top-right white-on-cyan checkmark badge
     * onto any View's ViewOverlay without altering childCount (safe for 2-face flip <card>s).
     */
    private class SelectionTickDrawable(private val density: Float) : Drawable() {
        private val rect = RectF()
        private val tintPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.argb(36, 56, 189, 248)
        }
        private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2.2f * density
            color = Color.parseColor("#38BDF8")
        }
        private val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#0EA5E9")
        }
        private val badgeBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1.8f * density
            color = Color.WHITE
        }
        private val checkPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2.2f * density
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            color = Color.WHITE
        }
        private val checkPath = Path()

        override fun draw(canvas: Canvas) {
            val b = bounds
            if (b.isEmpty) return
            val inset = strokePaint.strokeWidth / 2f
            val r = 12f * density
            rect.set(b.left + inset, b.top + inset, b.right - inset, b.bottom - inset)
            canvas.drawRoundRect(rect, r, r, tintPaint)
            canvas.drawRoundRect(rect, r, r, strokePaint)

            val radius = (11f * density).coerceAtMost(Math.min(b.width(), b.height()) * 0.25f)
            val margin = 8f * density
            val cx = (b.right - margin - radius).coerceAtLeast(b.left + radius)
            val cy = (b.bottom - margin - radius).coerceAtLeast(b.top + radius)
            canvas.drawCircle(cx, cy, radius, badgePaint)
            canvas.drawCircle(cx, cy, radius, badgeBorderPaint)

            checkPath.reset()
            checkPath.moveTo(cx - radius * 0.42f, cy + radius * 0.04f)
            checkPath.lineTo(cx - radius * 0.12f, cy + radius * 0.34f)
            checkPath.lineTo(cx + radius * 0.44f, cy - radius * 0.28f)
            canvas.drawPath(checkPath, checkPaint)
        }

        override fun setAlpha(alpha: Int) {
            tintPaint.alpha = (alpha * 36) / 255
            strokePaint.alpha = alpha
            badgePaint.alpha = alpha
            badgeBorderPaint.alpha = alpha
            checkPaint.alpha = alpha
        }

        override fun setColorFilter(colorFilter: ColorFilter?) {
            strokePaint.colorFilter = colorFilter
            badgePaint.colorFilter = colorFilter
            checkPaint.colorFilter = colorFilter
        }

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
    }

    fun applySelectionTick(view: View, selected: Boolean) {
        val existing = tickOverlays.remove(view)
        if (!selected) {
            if (existing != null) {
                view.removeOnLayoutChangeListener(existing.second)
                try { view.overlay.remove(existing.first) } catch (_: Throwable) {}
            }
            return
        }
        if (existing != null) {
            existing.first.setBounds(0, 0, view.width, view.height)
            tickOverlays[view] = existing
            view.invalidate()
            return
        }
        val density = view.resources.displayMetrics.density.coerceAtLeast(1f)
        val drawable = SelectionTickDrawable(density)
        drawable.setBounds(0, 0, view.width, view.height)
        val listener = View.OnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
            drawable.setBounds(0, 0, v.width, v.height)
            v.invalidate()
        }
        view.addOnLayoutChangeListener(listener)
        try { view.overlay.add(drawable) } catch (_: Throwable) {}
        tickOverlays[view] = drawable to listener
        if (view.width == 0 || view.height == 0) {
            view.post {
                drawable.setBounds(0, 0, view.width, view.height)
                view.invalidate()
            }
        }
    }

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

    private fun canMutateAdapter(adapter: TitanListAdapter?): Boolean =
        canFlipOrMutate() || adapter?.collectionName == "sys_history" || (adapter?.collectionName?.startsWith("p2p_") == true)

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
        // Do NOT attach OnClickListener outside selection mode: making a <card>
        // clickable causes child touch/a11y propagation that breaks long-press.
    }

    private fun setSelectionTapListeners(enabled: Boolean) {
        if (enabled) {
            for ((v, meta) in registeredSelectableViews) {
                if (!v.hasOnClickListeners()) {
                    v.setOnClickListener {
                        if (isSelectionMode) toggleViewSelection(v, meta.first, meta.second)
                    }
                    selectionClickAttached[v] = true
                }
            }
        } else {
            val attached = selectionClickAttached.keys.toList()
            for (v in attached) {
                v.setOnClickListener(null)
                v.isClickable = false
                v.isLongClickable = true
            }
            selectionClickAttached.clear()
        }
    }

    fun clearRegistrations() {
        for ((v, pair) in tickOverlays) {
            v.removeOnLayoutChangeListener(pair.second)
            try { v.overlay.remove(pair.first) } catch (_: Throwable) {}
        }
        tickOverlays.clear()
        setSelectionTapListeners(false)
        registeredSelectableViews.clear()
        selectedViews.clear()
        selectedPositions.clear()
        excludedPositions.clear()
        selectAllMode = false
        isSelectionMode = false
        isBusy = false
        appBarReg = 0
        appBarView = null
        tabBarReg = 0
        tabBarView = null
        backCountLabel = null
        activeAdapter = null
        activeTarget = null
        activeListReg = 0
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

    private fun selectedRowCount(): Int {
        val totalRows = activeTarget?.bulkItemCount() ?: activeAdapter?.itemCount ?: 0
        return (if (selectAllMode) (totalRows - excludedPositions.size) else selectedPositions.size).coerceAtLeast(0)
    }

    private fun resolveSelectedPositions(): List<Int> {
        val totalRows = activeTarget?.bulkItemCount() ?: activeAdapter?.itemCount ?: 0
        if (!selectAllMode) return selectedPositions.filter { it in 0 until totalRows }.sorted()
        val out = ArrayList<Int>((totalRows - excludedPositions.size).coerceAtLeast(0))
        for (i in 0 until totalRows) {
            if (!excludedPositions.contains(i)) out.add(i)
        }
        return out
    }

    private fun notifyActiveAll() {
        activeTarget?.bulkNotifyAll() ?: activeAdapter?.notifyDataSetChanged()
    }

    private fun notifyActiveItem(position: Int) {
        activeTarget?.bulkNotifyItem(position) ?: activeAdapter?.notifyItemChanged(position)
    }

    private fun updateSelectionCountLabel() {
        val total = selectedRowCount() + selectedViews.size
        backCountLabel?.post { backCountLabel?.text = "$total Selected" }
    }

    fun isSelected(position: Int): Boolean {
        if (!isSelectionMode || position < 0) return false
        return if (selectAllMode) !excludedPositions.contains(position) else selectedPositions.contains(position)
    }

    fun isViewSelected(view: View): Boolean = isSelectionMode && selectedViews.containsKey(view)

    fun onItemLongPressed(adapter: TitanListAdapter, listReg: Int, position: Int) {
        if (!canMutateAdapter(adapter) || position < 0 || isBusy) return
        if (activeTarget != null) {
            activeTarget?.bulkNotifyAll()
            activeTarget = null
        }
        activeAdapter = adapter
        activeListReg = listReg
        if (!isSelectionMode) {
            isSelectionMode = true
            selectAllMode = false
            excludedPositions.clear()
            selectedPositions.clear()
            selectedPositions.add(position)
            setSelectionTapListeners(true)
            setAppBarFlipped(true)
            updateSelectionCountLabel()
            adapter.notifyDataSetChanged()
        } else {
            toggleSelection(position)
        }
    }

    fun onTargetLongPressed(target: BulkListTarget, position: Int) {
        if (!canFlipOrMutate() || position < 0 || isBusy) return
        if (activeTarget !== target) {
            activeTarget?.bulkNotifyAll()
            selectedPositions.clear()
            excludedPositions.clear()
            selectAllMode = false
        }
        activeAdapter = null
        activeListReg = 0
        activeTarget = target
        if (!isSelectionMode) {
            isSelectionMode = true
            selectAllMode = false
            excludedPositions.clear()
            selectedPositions.clear()
            selectedPositions.add(position)
            setSelectionTapListeners(true)
            setAppBarFlipped(true)
            updateSelectionCountLabel()
            target.bulkNotifyAll()
        } else {
            toggleSelection(position)
        }
    }

    fun onViewLongPressed(view: View, regId: Int, dbKey: String = "") {
        if (isBusy) return
        if (!canFlipOrMutate()) {
            Toast.makeText(view.context, "Owner Mode ON गर्नुहोस् (long-press unlock)", Toast.LENGTH_SHORT).show()
            return
        }
        if (!isSelectionMode) {
            isSelectionMode = true
            setSelectionTapListeners(true)
            selectStandaloneView(view, regId, dbKey)
            setAppBarFlipped(true)
            updateSelectionCountLabel()
        } else {
            toggleViewSelection(view, regId, dbKey)
        }
    }

    fun toggleViewSelection(view: View, regId: Int, dbKey: String = "") {
        if (!isSelectionMode || isBusy) return
        val existing = selectedViews.remove(view)
        if (existing != null) {
            view.alpha = existing.originalAlpha
            applySelectionTick(view, false)
        } else {
            selectStandaloneView(view, regId, dbKey)
        }
        if (selectedRowCount() == 0 && selectedViews.isEmpty()) {
            exitSelectionMode()
        } else {
            updateSelectionCountLabel()
        }
    }

    private fun selectStandaloneView(view: View, regId: Int, dbKey: String) {
        if (selectedViews.containsKey(view)) return
        selectedViews[view] = SelectedStandalone(view, regId, dbKey, view.alpha)
        view.alpha = 0.88f
        applySelectionTick(view, true)
    }

    fun toggleSelection(position: Int) {
        if (!isSelectionMode || position < 0 || isBusy) return
        if (selectAllMode) {
            if (!excludedPositions.add(position)) excludedPositions.remove(position)
        } else {
            if (!selectedPositions.add(position)) selectedPositions.remove(position)
        }
        if (selectedRowCount() == 0 && selectedViews.isEmpty()) {
            exitSelectionMode()
        } else {
            updateSelectionCountLabel()
            notifyActiveItem(position)
        }
    }

    fun handleBulkAction(context: Context, action: String) {
        if (isBusy && action != "bulk:cancel") return
        when (action) {
            "bulk:cancel" -> exitSelectionMode()
            "bulk:selectall" -> selectAll(context)
            "bulk:delete" -> executeBulkDelete(context)
            "bulk:download" -> executeBulkDownload(context)
            "bulk:share" -> executeBulkShare(context)
        }
    }

    private fun selectAll(context: Context) {
        val rowCount = activeTarget?.bulkItemCount() ?: activeAdapter?.itemCount ?: 0
        if (rowCount > 0) {
            // O(1) Select All: no N-element allocation even for 100,000 rows
            selectAllMode = true
            selectedPositions.clear()
            excludedPositions.clear()
            notifyActiveAll()
        }
        for ((v, meta) in registeredSelectableViews) {
            if (v.visibility == View.VISIBLE) {
                selectStandaloneView(v, meta.first, meta.second)
            }
        }
        val total = selectedRowCount() + selectedViews.size
        updateSelectionCountLabel()
        if (total > 0) {
            Toast.makeText(context, "Selected $total items", Toast.LENGTH_SHORT).show()
        }
    }

    private fun executeBulkDelete(context: Context) {
        if (!canMutateAdapter(activeAdapter)) {
            Toast.makeText(context, "Owner Mode ON गर्नुहोस् (Delete unlock)", Toast.LENGTH_SHORT).show()
            exitSelectionMode()
            return
        }
        val total = selectedRowCount() + selectedViews.size
        if (total <= 0) {
            exitSelectionMode()
            return
        }
        if (context is Activity && !context.isFinishing && !context.isDestroyed) {
            AlertDialog.Builder(context)
                .setTitle("Confirm Delete")
                .setMessage("Delete $total selected item(s)?")
                .setPositiveButton("Delete") { _, _ -> performBulkDelete(context) }
                .setNegativeButton("Cancel", null)
                .show()
            return
        }
        performBulkDelete(context)
    }

    private fun performBulkDelete(context: Context) {
        if (isBusy) return
        val appCtx = context.applicationContext
        val rowsDesc = resolveSelectedPositions().sortedDescending()
        val targetRef = activeTarget
        val adapterRef = activeAdapter
        val listRegRef = activeListReg
        val viewsCopy = selectedViews.values.toList()
        isBusy = true
        backCountLabel?.post { backCountLabel?.text = "Deleting…" }

        val finalizeStandaloneAndExit: (Int) -> Unit = { listDeleted ->
            bulkExecutor.execute {
                var standDeleted = 0
                for (item in viewsCopy) {
                    var dbDeleted = false
                    if (TitanCppDiskBridge.isAvailable()) {
                        var kvKey = item.dbKey
                        if (kvKey.isEmpty() && item.regId == StorageDriver.REG_STORAGE_VAL) {
                            kvKey = TitanBus.getLastString(StorageDriver.REG_STORAGE_KEY, 2) ?: ""
                        }
                        if (kvKey.isNotEmpty() && TitanCppDiskBridge.nativeDeleteKV(kvKey)) dbDeleted = true
                        if (item.regId > 0) {
                            if (TitanCppDiskBridge.nativeGetRowCount(item.regId) > 0) {
                                TitanCppDiskBridge.nativeClearRows(item.regId)
                                dbDeleted = true
                            }
                            if (TitanCppDiskBridge.nativeDeleteKV("reg_${item.regId}")) dbDeleted = true
                        }
                    }
                    if (dbDeleted) standDeleted++
                }
                val totalDeleted = listDeleted + standDeleted
                mainHandler.post {
                    for (item in viewsCopy) {
                        if (item.regId > 0) TitanBus.tx(item.regId, 44, RegSymbols.TARGET_DELETE)
                        TitanListAdapter.resetToFront(item.view as? ViewGroup)
                        applySelectionTick(item.view, false)
                        item.view.alpha = item.originalAlpha
                        item.view.visibility = View.GONE
                    }
                    selectedViews.clear()
                    adapterRef?.refreshFromDisk()
                    isBusy = false
                    exitSelectionMode()
                    Toast.makeText(appCtx, "Deleted $totalDeleted item(s)", Toast.LENGTH_SHORT).show()
                }
            }
        }

        if (targetRef != null && rowsDesc.isNotEmpty()) {
            targetRef.bulkDeletePositions(rowsDesc) { listDeleted ->
                finalizeStandaloneAndExit(listDeleted)
            }
            return
        }

        if (rowsDesc.isNotEmpty() && listRegRef > 0) {
            bulkExecutor.execute {
                var deleted = 0
                val idsToSync = ArrayList<String>()
                for (pos in rowsDesc) {
                    val itemId = extractField(listRegRef, pos, "id")
                    if (TitanCppDiskBridge.isAvailable() && TitanCppDiskBridge.nativeDeleteRow(listRegRef, pos)) {
                        deleted++
                        if (itemId.isNotEmpty()) idsToSync.add(itemId)
                    }
                }
                for (itemId in idsToSync) {
                    HttpDriver.syncDelete(listRegRef, itemId)
                }
                mainHandler.post { finalizeStandaloneAndExit(deleted) }
            }
            return
        }

        finalizeStandaloneAndExit(0)
    }

    private fun executeBulkDownload(context: Context) {
        val appCtx = context.applicationContext
        val positions = resolveSelectedPositions()
        val count = positions.size + selectedViews.size
        val targetRef = activeTarget
        val listRegRef = activeListReg
        if (positions.isEmpty()) {
            exitSelectionMode()
            return
        }
        isBusy = true
        backCountLabel?.post { backCountLabel?.text = "Exporting…" }
        bulkExecutor.execute {
            val text = targetRef?.bulkExportSummary(positions) ?: buildSelectedSummary(listRegRef, positions)
            var fileName = ""
            if (text.isNotEmpty()) {
                val dir = appCtx.getExternalFilesDir(null) ?: appCtx.filesDir
                val outFile = File(dir, "danphe_export_${System.currentTimeMillis()}.txt")
                outFile.writeText(text)
                fileName = outFile.name
            }
            mainHandler.post {
                isBusy = false
                exitSelectionMode()
                if (fileName.isNotEmpty()) {
                    Toast.makeText(appCtx, "Saved $count items to $fileName", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun executeBulkShare(context: Context) {
        val positions = resolveSelectedPositions()
        val targetRef = activeTarget
        val listRegRef = activeListReg
        if (positions.isEmpty()) {
            exitSelectionMode()
            return
        }
        isBusy = true
        bulkExecutor.execute {
            val text = targetRef?.bulkExportSummary(positions) ?: buildSelectedSummary(listRegRef, positions)
            mainHandler.post {
                isBusy = false
                if (text.isNotEmpty()) {
                    TitanBus.txString(RegSymbols.INTENT_USER_ACTIONS, 2, text)
                }
                exitSelectionMode()
            }
        }
    }

    private fun buildSelectedSummary(listReg: Int, positions: List<Int>): String {
        if (positions.isEmpty() || listReg <= 0 || !TitanCppDiskBridge.isAvailable()) return ""
        val sb = StringBuilder()
        for (pos in positions) {
            val raw = TitanCppDiskBridge.nativeGetRowFields(listReg, pos)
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

    private fun isChromeFlipped(view: ViewGroup): Boolean =
        (view.tag == "flipped") || (view.childCount >= 2 && view.getChildAt(1).visibility == View.VISIBLE)

    private fun setAppBarFlipped(showBack: Boolean) {
        val view = appBarView
        if (view != null && isChromeFlipped(view) != showBack) {
            if (appBarReg > 0) {
                TitanBus.tx(appBarReg, 44, RegSymbols.TARGET_FLIP)
            } else {
                TitanListAdapter.setFlipped(view, showBack, autoEditableBack = false)
            }
        }
        val tb = tabBarView
        if (tb != null && tb.childCount >= 2 && isChromeFlipped(tb) != showBack) {
            if (tabBarReg > 0) {
                TitanBus.tx(tabBarReg, 44, RegSymbols.TARGET_FLIP)
            } else {
                TitanListAdapter.setFlipped(tb, showBack, autoEditableBack = false)
            }
        }
    }

    private fun exitSelectionMode() {
        isSelectionMode = false
        selectAllMode = false
        setSelectionTapListeners(false)
        selectedPositions.clear()
        excludedPositions.clear()
        for (item in selectedViews.values) {
            applySelectionTick(item.view, false)
            item.view.alpha = item.originalAlpha
            TitanListAdapter.showFront(item.view as? ViewGroup)
        }
        selectedViews.clear()
        backCountLabel?.post { backCountLabel?.text = "0 Selected" }
        setAppBarFlipped(false)
        notifyActiveAll()
        activeTarget = null
    }
}
