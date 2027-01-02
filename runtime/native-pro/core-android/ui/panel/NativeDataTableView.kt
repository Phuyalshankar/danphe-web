package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoWire
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.ui.BulkSelectionManager
import java.util.concurrent.atomic.AtomicInteger

/**
 * NativeDataTableView.kt (Opcode 0x5A <data-table>)
 * Pure Android EditText Search + Filter Chips + Sortable Column Headers + RecyclerView.
 * Zero WebView, zero JSON, >= 44dp touch targets.
 */
class NativeDataTableView(context: Context) : LinearLayout(context), BulkSelectionManager.BulkListTarget {

    data class ColDef(val key: String, val label: String, val align: String, val pill: Boolean)
    data class RowEntry(val cells: List<String>, val raw: Map<String, String>)

    private var cols = emptyList<ColDef>()
    private var allRows = ArrayList<RowEntry>()
    private var visibleRows = ArrayList<RowEntry>()
    private var entityName = ""
    private var crudEnabled = false
    private var httpDriverRef: HttpDriver? = null
    private var sortColIndex = -1
    private var sortAsc = true
    private var searchQuery = ""
    private var activeFilter = ""
    private var lastRawFilter = ""
    private var isCardsMode = false
    private val subBag = PanelSpecParser.SubBag()

    private val searchInput: EditText
    private val filterRow: LinearLayout
    private val headerRow: LinearLayout
    private val recyclerView: RecyclerView
    private val adapter: TableAdapter

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    init {
        orientation = VERTICAL
        val pad = dp(8)
        setPadding(pad, pad, pad, pad)

        searchInput = EditText(context).apply {
            hint = "Search rows..."
            setHintTextColor(Color.rgb(148, 163, 184))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            isSingleLine = true
            minHeight = dp(44)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            background = GradientDrawable().apply {
                setColor(Color.rgb(30, 41, 59))
                cornerRadius = dp(8).toFloat()
            }
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    searchQuery = s?.toString()?.trim()?.lowercase() ?: ""
                    rebuildVisibleRows()
                }
            })
        }
        addView(searchInput, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

        val filterScroll = HorizontalScrollView(context).apply {
            isHorizontalScrollBarEnabled = false
        }
        filterRow = LinearLayout(context).apply { orientation = HORIZONTAL }
        filterScroll.addView(filterRow)
        addView(filterScroll, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(6)
        })

        headerRow = LinearLayout(context).apply {
            orientation = HORIZONTAL
            setBackgroundColor(Color.rgb(15, 23, 42))
        }
        addView(headerRow, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(6)
        })

        adapter = TableAdapter()
        recyclerView = RecyclerView(context).apply {
            layoutManager = LinearLayoutManager(context)
            adapter = this@NativeDataTableView.adapter
            isNestedScrollingEnabled = true
        }
        addView(recyclerView, LayoutParams(LayoutParams.MATCH_PARENT, dp(240)))

        org.danphe.nativepro.layout.DolphinThemeEngine.registerThemeListener(this) {
            applyTheme()
        }
    }

    private fun applyTheme() {
        searchInput.setTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor())
        searchInput.setHintTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor())
        (searchInput.background as? GradientDrawable)?.apply {
            setColor(org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor())
            setStroke(dp(1), org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor())
        }
        headerRow.setBackgroundColor(org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor())
        for (i in 0 until headerRow.childCount) {
            (headerRow.getChildAt(i) as? TextView)?.setTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor())
        }
        if (lastRawFilter.isNotEmpty()) buildFilterChips(lastRawFilter)
        adapter.notifyDataSetChanged()
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int, driver: HttpDriver? = null) {
        subBag.clear()
        // Data tables are inherently full-width (web parity): a WRAP_CONTENT
        // root shrinks search/header/rows to intrinsic widths inside the card.
        (layoutParams as? LinearLayout.LayoutParams)?.let {
            it.width = LayoutParams.MATCH_PARENT
            layoutParams = it
        }
        val kv = PanelSpecParser.parseKv(spec)
        searchInput.visibility = if (kv["srch"] == "0") View.GONE else View.VISIBLE
        sortAsc = (kv["dir"] ?: "asc").lowercase() != "desc"

        val parsedCols = ArrayList<ColDef>()
        val rawCols = kv["cols"] ?: ""
        for (raw in rawCols.split(',')) {
            if (raw.isBlank()) continue
            val p = raw.split(':')
            parsedCols.add(ColDef(
                key = p.getOrNull(0)?.trim() ?: "",
                label = p.getOrNull(1)?.trim().orEmpty().ifEmpty { p.getOrNull(0)?.trim() ?: "" },
                align = p.getOrNull(2)?.trim()?.lowercase() ?: "left",
                pill = p.getOrNull(3)?.trim() == "1" || p.getOrNull(3)?.trim() == "true"
            ))
        }
        cols = parsedCols
        isCardsMode = kv["var"]?.trim()?.lowercase() == "cards"
        val defSort = kv["sort"] ?: ""
        sortColIndex = cols.indexOfFirst { it.key == defSort }

        buildFilterChips(kv["flt"] ?: "")
        headerRow.visibility = if (isCardsMode) View.GONE else View.VISIBLE
        if (!isCardsMode) buildHeaderRow()
        setRowsEncoded(kv["rows"] ?: "")

        if (rxReg > 0) {
            subBag.track(TitanBus.rxStringSticky(rxReg, rxSlot) { payload ->
                post { setRowsEncoded(payload) }
            })
        }
        val url = kv["url"]?.trim() ?: ""
        entityName = kv["ent"]?.trim().orEmpty()
        crudEnabled = kv["crud"]?.trim() == "1"
        httpDriverRef = driver
        if ((url.isNotEmpty() || entityName.isNotEmpty()) && driver != null) {
            var lastFetchMs = 0L
            var lastToken = "__unset__"
            var wasShown = false
            val refreshIfVisible = { force: Boolean ->
                if (isShown) {
                    val now = android.os.SystemClock.uptimeMillis()
                    val tok = HttpDriver.getAuthToken().orEmpty()
                    if ((force || tok != lastToken || allRows.isEmpty()) && (now - lastFetchMs > 300L)) {
                        lastFetchMs = now
                        lastToken = tok
                        if (url.isNotEmpty()) {
                            driver.executeAction("fetch:$url") { code, body ->
                                if (code in 200..299) loadFromWire(body)
                            }
                        } else if (entityName.isNotEmpty()) {
                            val reqCols = (listOf("id") + cols.map { it.key }).filter { it.isNotBlank() }.distinct().joinToString(",")
                            val sisoQuery = TitanSisoWire.encodeSisoEntityRequest("FIND", entityName, cols = reqCols)
                            driver.executeSiso(sisoQuery, isListMode = true) { code, body ->
                                if (code in 200..299) loadFromWire(body)
                            }
                        }
                    }
                }
            }
            subBag.track(TitanBus.rx(10, 0) { post { refreshIfVisible(true) } })
            subBag.track(TitanBus.rxKeySticky(0, "token") { tok ->
                if (tok.isNotBlank()) post { refreshIfVisible(true) }
            })
            subBag.track(TitanBus.rxKeySticky(0, "data_refresh") { v ->
                if (v.isNotEmpty()) post { refreshIfVisible(true) }
            })
            if (entityName.isNotEmpty()) {
                subBag.track(TitanBus.rxKeySticky(0, "siso_mutated:$entityName") { v ->
                    if (v.isNotEmpty()) post { refreshIfVisible(true) }
                })
            }
            val gll = android.view.ViewTreeObserver.OnGlobalLayoutListener {
                val nowShown = isShown
                if (nowShown && !wasShown) {
                    wasShown = true
                    refreshIfVisible(false)
                } else if (!nowShown) {
                    wasShown = false
                }
            }
            viewTreeObserver.addOnGlobalLayoutListener(gll)
            subBag.track(TitanBus.Subscription {
                if (viewTreeObserver.isAlive) viewTreeObserver.removeOnGlobalLayoutListener(gll)
            })
        }
    }

    private fun loadFromWire(body: String) {
        val trimmed = body.trim()
        if (TitanSisoWire.isSisoWire(trimmed)) {
            val resp = TitanSisoWire.decodeResponse(trimmed)
            val rowsList = resp.sections["rows"] ?: resp.sections.values.firstOrNull().orEmpty()
            val nextRows = ArrayList<RowEntry>(rowsList.size)
            for (rowMap in rowsList) {
                val lowerMap = LinkedHashMap<String, String>(rowMap.size)
                for ((k, v) in rowMap) lowerMap[k.lowercase()] = v
                nextRows.add(RowEntry(cols.map { col -> lowerMap[col.key.lowercase()] ?: "" }, lowerMap))
            }
            post {
                allRows.clear()
                allRows.addAll(nextRows)
                rebuildVisibleRows()
            }
            return
        }
        // Fallback: External REST JSON translated at C++ Edge (0x0407)
        if ((!trimmed.startsWith("{") && !trimmed.startsWith("[")) || !TitanCppDiskBridge.isAvailable()) return
        val fields = TitanCppDiskBridge.nativeConvertJsonToSiso(trimmed, 0x0410)
        val grouped = LinkedHashMap<String, MutableMap<String, String>>()
        for (entry in fields) {
            val parts = entry.split('|', limit = 4)
            if (parts.size != 4) continue
            val map = grouped.getOrPut(parts[0]) { LinkedHashMap() }
            map[parts[2].lowercase()] = parts[3]
        }
        val colKeys = cols.map { it.key.lowercase() }
        val nextRows = ArrayList<RowEntry>()
        for ((_, rowMap) in grouped) {
            if (colKeys.none { rowMap.containsKey(it) }) continue
            nextRows.add(RowEntry(cols.map { col -> rowMap[col.key.lowercase()] ?: "" }, rowMap))
        }
        post {
            allRows.clear()
            allRows.addAll(nextRows)
            rebuildVisibleRows()
        }
    }

    private fun buildFilterChips(rawFlt: String) {
        filterRow.removeAllViews()
        if (rawFlt.isBlank()) {
            filterRow.visibility = View.GONE
            return
        }
        filterRow.visibility = View.VISIBLE
        lastRawFilter = rawFlt
        val entries = mutableListOf("" to "All")
        for (item in rawFlt.split(',')) {
            if (item.isBlank()) continue
            val p = item.split(':')
            val k = p.getOrNull(0)?.trim() ?: ""
            val l = p.getOrNull(1)?.trim().orEmpty().ifEmpty { k }
            if (k.isNotEmpty()) entries.add(k to l)
        }
        for ((k, lbl) in entries) {
            val chip = TextView(context).apply {
                text = lbl
                val isSelected = (activeFilter == k)
                setTextColor(if (isSelected) Color.WHITE else org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor())
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                gravity = Gravity.CENTER
                minHeight = dp(44)
                setPadding(dp(12), dp(6), dp(12), dp(6))
                background = GradientDrawable().apply {
                    setColor(if (isSelected) Color.rgb(16, 185, 129) else org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor())
                    setStroke(dp(1), org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor())
                    cornerRadius = dp(16).toFloat()
                }
                setOnClickListener {
                    activeFilter = k
                    buildFilterChips(rawFlt)
                    rebuildVisibleRows()
                }
            }
            filterRow.addView(chip, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6)
            })
        }
    }

    private fun buildHeaderRow() {
        headerRow.removeAllViews()
        cols.forEachIndexed { idx, col ->
            val arrow = if (sortColIndex == idx) (if (sortAsc) " ▲" else " ▼") else ""
            val tv = TextView(context).apply {
                text = col.label + arrow
                setTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.textMutedColor())
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTypeface(null, android.graphics.Typeface.BOLD)
                minHeight = dp(44)
                gravity = (if (col.align == "right") Gravity.END else Gravity.START) or Gravity.CENTER_VERTICAL
                setPadding(dp(8), dp(6), dp(8), dp(6))
                setOnClickListener {
                    if (sortColIndex == idx) sortAsc = !sortAsc else { sortColIndex = idx; sortAsc = true }
                    buildHeaderRow()
                    rebuildVisibleRows()
                }
            }
            headerRow.addView(tv, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        }
    }

    private fun setRowsEncoded(raw: String) {
        allRows.clear()
        if (raw.isNotBlank()) {
            val sep = if (raw.contains('\n')) '\n' else ','
            for (line in raw.split(sep)) {
                if (line.isBlank()) continue
                val cellSep = if (line.contains('|')) '|' else ':'
                val vals = line.split(cellSep).map { it.trim() }
                val rawMap = LinkedHashMap<String, String>()
                cols.forEachIndexed { idx, col -> rawMap[col.key.lowercase()] = vals.getOrNull(idx) ?: "" }
                allRows.add(RowEntry(vals, rawMap))
            }
        }
        rebuildVisibleRows()
    }

    private fun rebuildVisibleRows() {
        visibleRows.clear()
        for (row in allRows) {
            val rowJoin = row.cells.joinToString(" ").lowercase()
            if (activeFilter.isNotEmpty() && !rowJoin.contains(activeFilter.lowercase())) continue
            if (searchQuery.isNotEmpty() && !rowJoin.contains(searchQuery)) continue
            visibleRows.add(row)
        }
        if (sortColIndex >= 0) {
            visibleRows.sortWith { a, b ->
                val sa = a.cells.getOrNull(sortColIndex) ?: ""
                val sb = b.cells.getOrNull(sortColIndex) ?: ""
                val na = sa.toFloatOrNull()
                val nb = sb.toFloatOrNull()
                val cmp = if (na != null && nb != null) na.compareTo(nb) else sa.compareTo(sb, ignoreCase = true)
                if (sortAsc) cmp else -cmp
            }
        }
        adapter.notifyDataSetChanged()
    }

    inner class TableAdapter : RecyclerView.Adapter<TableAdapter.VH>() {
        inner class VH(val rowLayout: LinearLayout, val cells: List<TextView>) : RecyclerView.ViewHolder(rowLayout)

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
            val row = LinearLayout(parent.context).apply {
                orientation = if (isCardsMode) VERTICAL else HORIZONTAL
                layoutParams = RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    if (isCardsMode) {
                        topMargin = dp(4)
                        bottomMargin = dp(6)
                    }
                }
                minimumHeight = dp(44)
                val p = if (isCardsMode) dp(12) else dp(4)
                setPadding(p, p, p, p)
            }
            val cellCount = if (cols.isNotEmpty()) cols.size else 3
            val cells = ArrayList<TextView>(cellCount)
            for (c in 0 until cellCount) {
                val tv = TextView(parent.context).apply {
                    setTextColor(Color.WHITE)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, if (isCardsMode && c == 0) 15f else if (isCardsMode) 13f else 12f)
                    if (isCardsMode && c == 0) setTypeface(typeface, android.graphics.Typeface.BOLD)
                    gravity = if (isCardsMode) Gravity.START else (if (cols.getOrNull(c)?.align == "right") Gravity.END else Gravity.START) or Gravity.CENTER_VERTICAL
                    setPadding(dp(6), dp(2), dp(6), dp(2))
                    maxLines = 1
                    ellipsize = TextUtils.TruncateAt.END
                }
                val lp = if (isCardsMode) LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT) else LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
                row.addView(tv, lp)
                cells.add(tv)
            }
            return VH(row, cells)
        }

        override fun getItemCount(): Int = visibleRows.size

        override fun onBindViewHolder(holder: VH, position: Int) {
            val entry = visibleRows[position]
            val rowData = entry.cells
            val evenBg = org.danphe.nativepro.layout.DolphinThemeEngine.panelBgColor()
            val oddBg = org.danphe.nativepro.layout.DolphinThemeEngine.panelAltRowBgColor()
            if (isCardsMode) {
                holder.rowLayout.background = GradientDrawable().apply {
                    setColor(org.danphe.nativepro.layout.DolphinThemeEngine.panelNestedBgColor())
                    cornerRadius = dp(12).toFloat()
                    setStroke(dp(1), org.danphe.nativepro.layout.DolphinThemeEngine.panelBorderColor())
                }
            } else {
                holder.rowLayout.setBackgroundColor(if (position % 2 == 0) evenBg else oddBg)
            }
            val selected = BulkSelectionManager.isSelected(position)
            holder.rowLayout.alpha = if (selected) 0.90f else 1.0f
            BulkSelectionManager.applySelectionTick(holder.rowLayout, selected)
            holder.rowLayout.setOnLongClickListener {
                val pos = holder.bindingAdapterPosition
                if (pos != RecyclerView.NO_POSITION) {
                    BulkSelectionManager.onTargetLongPressed(this@NativeDataTableView, pos)
                }
                true
            }
            if (crudEnabled && entityName.isNotEmpty() && httpDriverRef != null) {
                holder.rowLayout.setOnClickListener {
                    val pos = holder.bindingAdapterPosition
                    if (BulkSelectionManager.isSelectionMode && pos != RecyclerView.NO_POSITION) {
                        BulkSelectionManager.toggleSelection(pos)
                    } else {
                        openRowCrudDialog(entry)
                    }
                }
            } else {
                holder.rowLayout.setOnClickListener {
                    val pos = holder.bindingAdapterPosition
                    if (BulkSelectionManager.isSelectionMode && pos != RecyclerView.NO_POSITION) {
                        BulkSelectionManager.toggleSelection(pos)
                    }
                }
            }
            holder.cells.forEachIndexed { idx, tv ->
                val txt = rowData.getOrNull(idx) ?: ""
                val colLabel = cols.getOrNull(idx)?.label.orEmpty()
                tv.text = if (isCardsMode && idx > 0 && colLabel.isNotEmpty()) "$colLabel: $txt" else txt
                if (cols.getOrNull(idx)?.pill == true && txt.isNotEmpty()) {
                    val lower = txt.lowercase()
                    val pillColor = when {
                        lower.contains("fault") || lower.contains("crit") || lower.contains("alarm") || lower.contains("err") || lower.startsWith("l1") -> Color.rgb(185, 28, 28)
                        lower.contains("warn") || lower.contains("hold") || lower.contains("high") || lower.contains("med") || lower.startsWith("l2") || lower.startsWith("l3") -> Color.rgb(217, 119, 6)
                        lower.contains("low") || lower.startsWith("l4") -> Color.rgb(71, 85, 105)
                        else -> Color.rgb(4, 120, 87)
                    }
                    tv.background = GradientDrawable().apply {
                        setColor(pillColor)
                        cornerRadius = dp(10).toFloat()
                    }
                    tv.setTextColor(Color.WHITE)
                    tv.gravity = Gravity.CENTER
                } else {
                    tv.background = null
                    tv.setTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.textPrimaryColor())
                }
            }
        }
    }

    private fun openRowCrudDialog(entry: RowEntry) {
        val drv = httpDriverRef ?: return
        val docId = entry.raw["id"]?.trim().orEmpty()
        if (entityName.isBlank()) return
        val formBox = LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(8))
        }
        val editors = ArrayList<Pair<String, EditText>>()
        cols.forEachIndexed { idx, col ->
            if (col.key.equals("id", ignoreCase = true)) return@forEachIndexed
            val lbl = TextView(context).apply {
                text = col.label
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(6), 0, dp(2))
            }
            val curVal = entry.raw[col.key.lowercase()] ?: entry.cells.getOrNull(idx).orEmpty()
            val et = EditText(context).apply {
                setText(curVal)
                minHeight = dp(44)
                isSingleLine = true
            }
            formBox.addView(lbl)
            formBox.addView(et)
            editors.add(col.key to et)
        }
        val scroll = android.widget.ScrollView(context).apply { addView(formBox) }
        val dlgTitle = if (docId.isNotEmpty()) "${entityName} #$docId" else entityName
        android.app.AlertDialog.Builder(context)
            .setTitle(dlgTitle)
            .setView(scroll)
            .setPositiveButton("Save") { _, _ ->
                val fields = editors.map { (k, et) -> k to (et.text?.toString() ?: "") }
                val sisoReq = TitanSisoWire.encodeSisoEntityRequest("save", entityName, docId = docId, fields = fields)
                drv.executeSiso(sisoReq) { code, _ ->
                    post {
                        if (code in 200..299) {
                            val stamp = android.os.SystemClock.uptimeMillis().toString()
                            TitanBus.txKey(0, "siso_mutated:$entityName", stamp)
                            TitanBus.txKey(0, "data_refresh", stamp)
                            android.widget.Toast.makeText(context, "Saved ✓", android.widget.Toast.LENGTH_SHORT).show()
                        } else {
                            android.widget.Toast.makeText(context, "Save failed (HTTP $code)", android.widget.Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            }
            .setNeutralButton("Delete") { _, _ ->
                val sisoReq = TitanSisoWire.encodeSisoEntityRequest("delete", entityName, docId = docId)
                drv.executeSiso(sisoReq) { code, _ ->
                    post {
                        if (code in 200..299) {
                            val stamp = android.os.SystemClock.uptimeMillis().toString()
                            TitanBus.txKey(0, "siso_mutated:$entityName", stamp)
                            TitanBus.txKey(0, "data_refresh", stamp)
                            android.widget.Toast.makeText(context, "Deleted ✓", android.widget.Toast.LENGTH_SHORT).show()
                        } else {
                            android.widget.Toast.makeText(context, "Delete failed (HTTP $code)", android.widget.Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    override fun bulkItemCount(): Int = visibleRows.size

    override fun bulkNotifyAll() {
        adapter.notifyDataSetChanged()
    }

    override fun bulkNotifyItem(position: Int) {
        if (position in 0 until visibleRows.size) adapter.notifyItemChanged(position)
    }

    override fun bulkExportSummary(positions: List<Int>): String {
        val sb = StringBuilder()
        for (pos in positions) {
            val row = visibleRows.getOrNull(pos) ?: continue
            if (sb.isNotEmpty()) sb.append('\n')
            sb.append(row.cells.joinToString(" | "))
        }
        return sb.toString()
    }

    override fun bulkDeletePositions(sortedDesc: List<Int>, onDone: (deletedCount: Int) -> Unit) {
        val drv = httpDriverRef
        val ent = entityName
        val targets = sortedDesc.mapNotNull { pos -> visibleRows.getOrNull(pos)?.let { pos to it } }
        if (targets.isEmpty()) {
            onDone(0)
            return
        }
        if (drv != null && ent.isNotBlank()) {
            val remaining = AtomicInteger(targets.size)
            val deleted = AtomicInteger(0)
            for ((_, entry) in targets) {
                val docId = entry.raw["id"]?.trim().orEmpty()
                if (docId.isEmpty()) {
                    if (remaining.decrementAndGet() == 0) post { onDone(deleted.get()) }
                    continue
                }
                val sisoReq = TitanSisoWire.encodeSisoEntityRequest("delete", ent, docId = docId)
                drv.executeSiso(sisoReq) { code, _ ->
                    if (code in 200..299) {
                        deleted.incrementAndGet()
                        post {
                            allRows.remove(entry)
                            visibleRows.remove(entry)
                        }
                    }
                    if (remaining.decrementAndGet() == 0) {
                        post {
                            val stamp = android.os.SystemClock.uptimeMillis().toString()
                            TitanBus.txKey(0, "siso_mutated:$ent", stamp)
                            TitanBus.txKey(0, "data_refresh", stamp)
                            adapter.notifyDataSetChanged()
                            onDone(deleted.get())
                        }
                    }
                }
            }
            return
        }
        var localDeleted = 0
        for ((pos, entry) in targets) {
            if (pos in 0 until visibleRows.size) {
                visibleRows.removeAt(pos)
                allRows.remove(entry)
                localDeleted++
            }
        }
        adapter.notifyDataSetChanged()
        onDone(localDeleted)
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
