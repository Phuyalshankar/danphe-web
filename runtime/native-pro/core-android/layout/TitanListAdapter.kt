package org.danphe.nativepro.layout

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import java.lang.ref.WeakReference
import android.graphics.Color
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.drivers.NativeImageLoader
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.ui.BulkSelectionManager

data class ListTemplateMeta(
    val text: String,
    val action: String,
    val targetReg: Int,
    val targetSlot: Int,
    val textColorId: Int,
    val textShade: Int,
    val fontSizeSp: Int,
    val fontWeight: Int,
    val textAlign: Int
)

class TitanListAdapter(
    private val context: Context,
    private val viewFactory: ProViewFactory,
    private val listReg: Int,
    private val templateHeaders: List<ComponentHeader24>,
    private val templateMetas: List<ListTemplateMeta?>
) : RecyclerView.Adapter<TitanListAdapter.CardVH>() {

    data class BoundView(
        var view: View,
        val keyName: String,
        val slotNum: Int,
        val action: String
    )

    class CardVH(
        root: View,
        val bindings: List<BoundView>,
        val cardRoot: ViewGroup?,
        var isEditable: Boolean = false,
        var itemId: String = ""
    ) : RecyclerView.ViewHolder(root)

    private var itemCountCached: Int = 0

    init {
        if (listReg > 0) listAdaptersByReg[listReg] = WeakReference(this)
        refreshCountOnly()
    }

    fun appendDefaultRow(): Boolean {
        if (!TitanCppDiskBridge.isAvailable() || listReg <= 0) return false
        val defaults = LinkedHashMap<String, String>()
        for (m in templateMetas) {
            if (m == null) continue
            val k = when {
                m.action.startsWith("key:") -> m.action.substring(4).trim()
                m.action.startsWith("rx:") -> m.action.substring(3).trim()
                else -> ""
            }
            if (k.isNotEmpty() && !defaults.containsKey(k)) {
                defaults[k] = m.text
            }
        }
        val pairs = ArrayList<String>(defaults.size + 1)
        val nextNum = itemCountCached + 1
        pairs.add("id\u001F${System.currentTimeMillis()}_$nextNum")
        for ((k, v) in defaults) {
            pairs.add("$k\u001F$v")
        }
        if (pairs.size == 1) pairs.add("name\u001FItem $nextNum")
        val ok = TitanCppDiskBridge.nativeAppendRowFields(listReg, pairs.toTypedArray())
        if (ok) refreshFromDisk()
        return ok
    }

    fun refreshCountOnly() {
        itemCountCached = if (TitanCppDiskBridge.isAvailable() && listReg > 0) {
            TitanCppDiskBridge.nativeGetRowCount(listReg)
        } else 0
    }

    fun refreshFromDisk() {
        refreshCountOnly()
        notifyDataSetChanged()
    }

    override fun getItemCount(): Int = if (itemCountCached > 0) itemCountCached else if (templateHeaders.isNotEmpty()) 1 else 0

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): CardVH {
        if (templateHeaders.isEmpty()) {
            return CardVH(LinearLayout(context), emptyList(), null)
        }

        data class Node(val view: View, val header: ComponentHeader24, var rem: Int)
        val stack = ArrayDeque<Node>()
        val bindings = mutableListOf<BoundView>()
        var rootView: View? = null
        var firstCard: ViewGroup? = null

        for (i in templateHeaders.indices) {
            val h = templateHeaders[i]
            val m = templateMetas.getOrNull(i)
            val v = viewFactory.createView(h)

            // Template views bypass MainActivity's A11yBinder pass; give
            // wrap-sized buttons a 48dp touch target without bloating fixed w-7 h-7 icons.
            if (h.opcode == 0x20) {
                if (h.width == ComponentHeader24.WRAP_CONTENT) v.minimumWidth = viewFactory.dp(44)
                if (h.height == ComponentHeader24.WRAP_CONTENT) v.minimumHeight = viewFactory.dp(34)
            }

            if (firstCard == null && h.opcode == 0x36 && v is ViewGroup) {
                firstCard = v
            }

            if (v is ImageView) {
                v.scaleType = ImageView.ScaleType.FIT_CENTER
                v.adjustViewBounds = true
            } else if (v is TextView && m != null) {
                val tTrim = m.text.trim()
                val looksLikeSvgPath = tTrim.length > 2 && (tTrim[0] == 'M' || tTrim[0] == 'm') && (tTrim[1] == ' ' || tTrim[1] == '-' || tTrim[1] in '0'..'9')
                if (h.opcode == 0x23 || looksLikeSvgPath) {
                    val tint = if (m.textColorId > 0) viewFactory.resolvePaletteColor(m.textColorId, m.textShade) else Color.WHITE
                    val sizePx = if (h.width in 1..0xFFFD && h.height in 1..0xFFFD) Math.min(viewFactory.dp(h.width), viewFactory.dp(h.height)) else if (m.fontSizeSp > 0) viewFactory.dp(m.fontSizeSp + 6) else viewFactory.dp(20)
                    val iconDrawable = DanpheIconEngine.getIconDrawable(context, m.text, tint, sizePx)
                    if (iconDrawable != null) {
                        v.text = ""
                        v.setCompoundDrawablesWithIntrinsicBounds(iconDrawable, null, null, null)
                        v.gravity = Gravity.CENTER
                    } else {
                        v.text = HtmlTagMatcher.resolveIconOrText(m.text)
                    }
                } else {
                    if (m.fontSizeSp > 0) v.setTextSize(TypedValue.COMPLEX_UNIT_SP, m.fontSizeSp.toFloat())
                    v.setTextColor(
                        if (m.textColorId > 0) viewFactory.resolvePaletteColor(m.textColorId, m.textShade)
                        else Color.WHITE
                    )
                    if (m.fontWeight > 0) v.typeface = Typeface.DEFAULT_BOLD
                    if (m.textAlign == 1) v.gravity = Gravity.CENTER
                    else if (m.textAlign == 2) v.gravity = Gravity.END
                    if (v is EditText) v.hint = m.text else if (m.text.isNotEmpty()) v.text = m.text
                }
            }

            if (m != null && (m.action.startsWith("key:") || m.action.startsWith("rx:") || m.targetSlot > 0 || m.action.startsWith("card:"))) {
                val keyName = when {
                    m.action.startsWith("key:") -> m.action.substring(4).trim()
                    m.action.startsWith("rx:") -> m.action.substring(3).trim()
                    else -> ""
                }
                bindings.add(BoundView(v, keyName, m.targetSlot, m.action))
            }

            if (stack.isNotEmpty()) {
                val p = stack.last()
                val pv = p.view
                if (pv is ViewGroup) {
                    if (pv is LinearLayout) {
                        val lp = (v.layoutParams as? LinearLayout.LayoutParams)
                            ?: LinearLayout.LayoutParams(
                                v.layoutParams?.width ?: ViewGroup.LayoutParams.WRAP_CONTENT,
                                v.layoutParams?.height ?: ViewGroup.LayoutParams.WRAP_CONTENT
                            )
                        if (p.header.gap > 0 && pv.childCount > 0) {
                            if (pv.orientation == LinearLayout.HORIZONTAL) {
                                lp.leftMargin = Math.max(lp.leftMargin, viewFactory.dp(p.header.gap))
                            } else {
                                lp.topMargin = Math.max(lp.topMargin, viewFactory.dp(p.header.gap))
                            }
                        }
                        if (pv.orientation == LinearLayout.HORIZONTAL && h.flex > 0 && h.width == ComponentHeader24.WRAP_CONTENT) {
                            lp.width = 0
                            lp.weight = h.flex.toFloat()
                        } else if (pv.orientation == LinearLayout.VERTICAL && (h.width == ComponentHeader24.MATCH_PARENT || h.flex > 0)) {
                            lp.width = ViewGroup.LayoutParams.MATCH_PARENT
                        }
                        v.layoutParams = lp
                    }
                    pv.addView(v)
                }
                p.rem--
                while (stack.isNotEmpty() && stack.last().rem == 0) {
                    stack.removeLast()
                }
            } else if (rootView == null) {
                rootView = v
                val rootLp = RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
                rootLp.setMargins(viewFactory.dp(4), 0, viewFactory.dp(4), viewFactory.dp(8))
                v.layoutParams = rootLp
            }

            if (h.childCount > 0 && v is ViewGroup) {
                stack.addLast(Node(v, h, h.childCount))
            }
        }

        val finalRoot = rootView ?: LinearLayout(context)
        return CardVH(finalRoot, bindings, firstCard ?: (finalRoot as? ViewGroup))
    }

    override fun onBindViewHolder(holder: CardVH, position: Int) {
        if (holder.isEditable) toggleEditable(holder)
        // Always start every (re)bound card (including empty-DB template placeholder) on its front face.
        resetToFront(holder.cardRoot)
        val raw = if (itemCountCached > 0 && TitanCppDiskBridge.isAvailable()) {
            TitanCppDiskBridge.nativeGetRowFields(listReg, position)
        } else emptyArray()

        val map = HashMap<String, String>(raw.size)
        val ordered = ArrayList<String>(raw.size)
        for (entry in raw) {
            val idx = entry.indexOf('\u001F')
            if (idx > 0) {
                val k = entry.substring(0, idx)
                val v = entry.substring(idx + 1)
                map[k.lowercase()] = v
                ordered.add(v)
            }
        }
        holder.itemId = map["id"] ?: ""

        val selected = BulkSelectionManager.isSelected(position)
        holder.itemView.alpha = if (selected) 0.90f else 1.0f
        holder.itemView.scaleX = if (selected) 0.98f else 1.0f
        holder.itemView.scaleY = if (selected) 0.98f else 1.0f
        BulkSelectionManager.applySelectionTick(holder.itemView, selected)
        holder.itemView.setOnLongClickListener {
            val pos = holder.bindingAdapterPosition
            if (pos != RecyclerView.NO_POSITION) {
                BulkSelectionManager.onItemLongPressed(this, listReg, pos)
            }
            true
        }
        holder.itemView.setOnClickListener {
            if (BulkSelectionManager.isSelectionMode) {
                val pos = holder.bindingAdapterPosition
                if (pos != RecyclerView.NO_POSITION) {
                    BulkSelectionManager.toggleSelection(pos)
                }
            }
        }

        for (b in holder.bindings) {
            if (b.action.startsWith("card:flip:")) {
                // Every (re)bind starts on the front face: after save/add/delete the
                // adapter rebinds, so a finished CRUD action always returns to front.
                resetToFront(holder.cardRoot)
                b.view.setOnClickListener {
                    if (BulkSelectionManager.isAuthorizedForAction(b.action)) {
                        flipCard(holder.cardRoot, onBackShown = { makeHolderBackEditable(holder) })
                    }
                }
                continue
            }
            if (b.action.startsWith("card:editable:")) {
                b.view.setOnClickListener {
                    if (BulkSelectionManager.isAuthorizedForAction(b.action)) toggleEditable(holder)
                }
                continue
            }
            if (b.action.startsWith("card:save:")) {
                b.view.setOnClickListener {
                    if (BulkSelectionManager.isAuthorizedForAction(b.action)) saveCardRow(holder)
                }
                continue
            }
            if (b.action.startsWith("card:mirror:")) {
                b.view.setOnClickListener {
                    val pos = holder.bindingAdapterPosition
                    if (pos != RecyclerView.NO_POSITION) notifyItemChanged(pos)
                }
                continue
            }
            if (b.action.startsWith("card:add:")) {
                b.view.setOnClickListener {
                    if (!BulkSelectionManager.isAuthorizedForAction(b.action)) return@setOnClickListener
                    appendDefaultRow()
                }
                continue
            }
            if (b.action.startsWith("card:camera:") || b.action.startsWith("card:gallery:")) {
                val isCam = b.action.startsWith("card:camera:")
                b.view.setOnClickListener {
                    if (!BulkSelectionManager.isAuthorizedForAction(b.action)) return@setOnClickListener
                    val pos = holder.bindingAdapterPosition
                    if (pos != RecyclerView.NO_POSITION) {
                        onPendingMedia = { path ->
                            TitanCppDiskBridge.nativeUpdateRowField(listReg, pos, "url", path)
                            (b.view.context as? android.app.Activity)?.runOnUiThread { notifyItemChanged(pos) }
                        }
                        if (isCam) TitanBus.tx(RegSymbols.INTENT_MEDIA_PICKER, 1, 1)
                        else TitanBus.txString(RegSymbols.INTENT_MEDIA_PICKER, 3, "image/*")
                    }
                }
                continue
            }
            if (b.action.startsWith("card:delete:")) {
                b.view.setOnClickListener {
                    if (!BulkSelectionManager.isAuthorizedForAction(b.action)) return@setOnClickListener
                    val doDelete = {
                        val pos = holder.bindingAdapterPosition
                        if (pos != RecyclerView.NO_POSITION) {
                            if (itemCountCached > 0 && TitanCppDiskBridge.nativeDeleteRow(listReg, pos)) {
                                itemCountCached = (itemCountCached - 1).coerceAtLeast(0)
                                resetToFront(holder.cardRoot)
                                if (itemCountCached > 0) notifyItemRemoved(pos) else notifyDataSetChanged()
                                HttpDriver.syncDelete(listReg, holder.itemId)
                            }
                        }
                    }
                    if (context is Activity && !context.isFinishing && !context.isDestroyed) {
                        AlertDialog.Builder(context)
                            .setTitle("Confirm Delete")
                            .setMessage("Delete this item?")
                            .setPositiveButton("Delete") { _, _ -> doDelete() }
                            .setNegativeButton("Cancel", null)
                            .show()
                    } else {
                        doDelete()
                    }
                }
                continue
            }
            if (b.action.isNotEmpty() && !b.action.startsWith("key:") && !b.action.startsWith("rx:") && !b.action.startsWith("card:") && !b.action.startsWith("row:") && !b.action.startsWith("video:")) {
                b.view.isClickable = true
                b.view.isFocusable = true
                if (b.view is ViewGroup) {
                    (b.view as ViewGroup).descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                }
                val peerName = map["username"]?.ifEmpty { map["shortname"] } ?: map["shortname"] ?: map["name"] ?: map["title"] ?: holder.itemId
                val peerIp = map["ip"] ?: ""
                val peerExt = map["ext"] ?: holder.itemId
                val peerImg = map["image"] ?: ""
                val payload = "${b.action}\u001F${holder.itemId}\u001F$peerName\u001F$peerIp\u001F$peerExt\u001F$peerImg"
                val clickAction = View.OnClickListener {
                    if (BulkSelectionManager.isSelectionMode) {
                        val pos = holder.bindingAdapterPosition
                        if (pos != RecyclerView.NO_POSITION) BulkSelectionManager.toggleSelection(pos)
                    } else {
                        TitanBus.txString(RegSymbols.GATEWAY_CMD, 10, payload)
                    }
                }
                b.view.setOnClickListener(clickAction)
                continue
            }

            val rawVal: String = (when {
                b.keyName.isNotEmpty() -> map[b.keyName.lowercase()]
                b.slotNum >= 2 && (b.slotNum - 2) < ordered.size -> ordered[b.slotNum - 2]
                else -> null
            }) ?: continue

            val displayVal = if (b.keyName.equals("price", ignoreCase = true) && rawVal.toDoubleOrNull() != null) {
                "$$rawVal"
            } else rawVal

            when (val v = b.view) {
                is ImageView -> {
                    if (displayVal.isNotEmpty()) {
                        NativeImageLoader.load(v, displayVal)
                    }
                }
                is EditText -> {
                    v.setText(displayVal)
                }
                is TextView -> {
                    v.text = displayVal
                }
            }
        }
    }

    companion object {
        @Volatile var onPendingMedia: ((String) -> Unit)? = null
        private val listAdaptersByReg = HashMap<Int, WeakReference<TitanListAdapter>>()

        fun appendDefaultRow(listReg: Int): Boolean {
            val adapter = listAdaptersByReg[listReg]?.get() ?: return false
            return adapter.appendDefaultRow()
        }

        fun setFlipped(card: ViewGroup?, showBack: Boolean, autoEditableBack: Boolean = false, onBackShown: (() -> Unit)? = null) {
            if (card == null || card.childCount < 2) return
            val front = card.getChildAt(0)
            val back = card.getChildAt(1)
            card.animate().cancel()
            card.tag = if (showBack) "flipped" else null
            if ((back.visibility == View.VISIBLE) == showBack) {
                front.visibility = if (showBack) View.GONE else View.VISIBLE
                back.visibility = if (showBack) View.VISIBLE else View.GONE
                card.rotationY = 0f
                return
            }
            card.animate().rotationY(90f).setDuration(140).withEndAction {
                front.visibility = if (showBack) View.GONE else View.VISIBLE
                back.visibility = if (showBack) View.VISIBLE else View.GONE
                card.tag = if (showBack) "flipped" else null
                if (showBack && autoEditableBack) makeBackEditable(card)
                if (showBack) onBackShown?.invoke()
                card.rotationY = -90f
                card.animate().rotationY(0f).setDuration(140).start()
            }.start()
        }

        fun flipCard(card: ViewGroup?, autoEditableBack: Boolean = false, onBackShown: (() -> Unit)? = null) {
            if (card == null || card.childCount < 2) return
            val showBack = card.tag != "flipped" && card.getChildAt(1).visibility != View.VISIBLE
            setFlipped(card, showBack, autoEditableBack, onBackShown)
        }

        // CRUD/bulk done (save/add/update/delete): return a flipped card to its front face.
        fun showFront(card: ViewGroup?) {
            if (card == null || card.childCount < 2) return
            val isFlipped = (card.tag == "flipped") || (card.getChildAt(1).visibility == View.VISIBLE)
            if (!isFlipped) return
            setFlipped(card, false)
        }

        // Immediate non-animated reset to front face (for views being hidden or rebound).
        fun resetToFront(card: ViewGroup?) {
            if (card == null || card.childCount < 2) return
            card.animate().cancel()
            card.rotationY = 0f
            card.tag = null
            card.getChildAt(0).visibility = View.VISIBLE
            card.getChildAt(1).visibility = View.GONE
        }

        // Flip-card back face: heading/p/span texts become editable in place
        // (simple tinted fields, no rounded card chrome). Front never touched.
        fun makeBackEditable(card: ViewGroup?) {
            if (card == null || card.childCount < 2) return
            val face = card.getChildAt(1) as? ViewGroup ?: return
            var hasBoundText = false
            val scan = ArrayDeque<ViewGroup>()
            scan.addLast(face)
            while (scan.isNotEmpty() && !hasBoundText) {
                val vg = scan.removeFirst()
                if (vg.hasOnClickListeners()) continue
                for (idx in 0 until vg.childCount) {
                    val child = vg.getChildAt(idx)
                    if (child is ViewGroup) scan.addLast(child)
                    else if (child is TextView && child !is EditText && child.getTag(0x7F000045) != null) {
                        hasBoundText = true
                        break
                    }
                }
            }
            val stack = ArrayDeque<ViewGroup>()
            stack.addLast(face)
            while (stack.isNotEmpty()) {
                val vg = stack.removeFirst()
                if (vg.hasOnClickListeners()) continue
                for (idx in 0 until vg.childCount) {
                    val child = vg.getChildAt(idx)
                    if (child is ViewGroup) {
                        stack.addLast(child)
                    } else if (child is TextView && child !is EditText && child !is android.widget.Button && !child.isClickable && (!hasBoundText || child.getTag(0x7F000045) != null)) {
                        val et = EditText(vg.context).apply {
                            layoutParams = child.layoutParams
                            setText(child.text)
                            setTextColor(child.currentTextColor)
                            setTextSize(TypedValue.COMPLEX_UNIT_PX, child.textSize)
                            typeface = child.typeface
                            setBackgroundColor(Color.argb(60, 99, 102, 241))
                            setPadding(12, 8, 12, 8)
                            (child.getTag(0x7F000045) as? Int)?.let { tagVal ->
                                setTag(0x7F000045, tagVal)
                                val tReg = tagVal ushr 8
                                val tSlot = tagVal and 0xFF
                                addTextChangedListener(object : android.text.TextWatcher {
                                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                                    override fun afterTextChanged(s: android.text.Editable?) {
                                        TitanBus.txString(tReg, tSlot, s?.toString() ?: "")
                                    }
                                })
                            }
                        }
                        vg.removeViewAt(idx)
                        vg.addView(et, idx)
                    }
                }
            }
        }

        fun toggleStaticEditable(card: ViewGroup?) {
            if (card == null || card.childCount == 0) return
            // Only the VISIBLE face toggles: flipped cards edit the back face,
            // the front face is never converted (display-only by design).
            val face = (if (card.tag == "flipped" && card.childCount > 1) card.getChildAt(1) else card.getChildAt(0)) as? ViewGroup ?: return
            val stack = ArrayDeque<ViewGroup>()
            stack.addLast(face)
            while (stack.isNotEmpty()) {
                val vg = stack.removeFirst()
                // Never convert labels inside clickable button containers:
                // they must stay tappable buttons, not become inputs.
                if (vg.hasOnClickListeners()) continue
                for (idx in 0 until vg.childCount) {
                    val child = vg.getChildAt(idx)
                    if (child is ViewGroup) {
                        stack.addLast(child)
                    } else if (child is EditText) {
                        val tv = TextView(vg.context).apply {
                            layoutParams = child.layoutParams
                            text = child.text.toString()
                            setTextColor(child.currentTextColor)
                            setTextSize(TypedValue.COMPLEX_UNIT_PX, child.textSize)
                            typeface = child.typeface
                            (child.getTag(0x7F000045) as? Int)?.let { setTag(0x7F000045, it) }
                        }
                        vg.removeViewAt(idx)
                        vg.addView(tv, idx)
                    } else if (child is TextView && child !is android.widget.Button && !child.isClickable) {
                        val et = EditText(vg.context).apply {
                            layoutParams = child.layoutParams
                            setText(child.text)
                            setTextColor(child.currentTextColor)
                            setTextSize(TypedValue.COMPLEX_UNIT_PX, child.textSize)
                            typeface = child.typeface
                            setBackgroundColor(Color.argb(60, 99, 102, 241))
                            setPadding(12, 8, 12, 8)
                            // Keep the register binding: edited text must reach
                            // the bus so a following SAVE persists the new value.
                            (child.getTag(0x7F000045) as? Int)?.let { tagVal ->
                                setTag(0x7F000045, tagVal)
                                val tReg = tagVal ushr 8
                                val tSlot = tagVal and 0xFF
                                addTextChangedListener(object : android.text.TextWatcher {
                                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                                    override fun afterTextChanged(s: android.text.Editable?) {
                                        TitanBus.txString(tReg, tSlot, s?.toString() ?: "")
                                    }
                                })
                            }
                        }
                        vg.removeViewAt(idx)
                        vg.addView(et, idx)
                    }
                }
            }
        }
    }

    // List flip cards: when the back face shows, its bound texts become
    // editable in place (front face bindings are never touched). Converted
    // views stay in holder.bindings so SAVE harvests the edited text.
    private fun makeHolderBackEditable(holder: CardVH) {
        val root = holder.cardRoot ?: return
        if (root.childCount < 2) return
        for (b in holder.bindings) {
            if (b.action.startsWith("card:") || b.view is ImageView) continue
            var anc: View = b.view
            var inBack = false
            while (anc.parent != null && anc.parent != root) {
                anc = anc.parent as View
            }
            if (anc.parent == root) inBack = root.indexOfChild(anc) == 1
            if (!inBack) continue
            val v = b.view
            if (v is TextView && v !is EditText) {
                val parent = v.parent as? ViewGroup ?: continue
                val idx = parent.indexOfChild(v)
                val et = EditText(context).apply {
                    layoutParams = v.layoutParams
                    setText(v.text)
                    setTextColor(v.currentTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_PX, v.textSize)
                    typeface = v.typeface
                    setBackgroundColor(Color.argb(60, 99, 102, 241))
                    setPadding(viewFactory.dp(6), viewFactory.dp(4), viewFactory.dp(6), viewFactory.dp(4))
                }
                parent.removeViewAt(idx)
                parent.addView(et, idx)
                b.view = et
            }
        }
    }

    private fun toggleEditable(holder: CardVH) {
        holder.isEditable = !holder.isEditable
        for (b in holder.bindings) {
            val v = b.view
            if (b.action.startsWith("card:") || v is ImageView) continue
            if (holder.isEditable && v is TextView && v !is EditText) {
                val parent = v.parent as? ViewGroup ?: continue
                val idx = parent.indexOfChild(v)
                val et = EditText(context).apply {
                    layoutParams = v.layoutParams
                    setText(v.text)
                    setTextColor(v.currentTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_PX, v.textSize)
                    typeface = v.typeface
                    setBackgroundColor(Color.argb(60, 99, 102, 241))
                    setPadding(viewFactory.dp(6), viewFactory.dp(4), viewFactory.dp(6), viewFactory.dp(4))
                }
                parent.removeViewAt(idx)
                parent.addView(et, idx)
                b.view = et
            } else if (!holder.isEditable && v is EditText) {
                val parent = v.parent as? ViewGroup ?: continue
                val idx = parent.indexOfChild(v)
                val tv = TextView(context).apply {
                    layoutParams = v.layoutParams
                    text = v.text.toString()
                    setTextColor(v.currentTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_PX, v.textSize)
                    typeface = v.typeface
                }
                parent.removeViewAt(idx)
                parent.addView(tv, idx)
                b.view = tv
            }
        }
    }

    private fun saveCardRow(holder: CardVH) {
        val pos = holder.bindingAdapterPosition
        if (pos == RecyclerView.NO_POSITION || !TitanCppDiskBridge.isAvailable()) return
        val updated = LinkedHashMap<String, String>()
        // Prefer edited EditText values over mirror read-only TextViews for duplicate keys
        for (b in holder.bindings) {
            if (b.action.startsWith("card:") || b.keyName.isEmpty()) continue
            val et = b.view as? EditText ?: continue
            updated[b.keyName] = et.text?.toString() ?: ""
        }
        for (b in holder.bindings) {
            if (b.action.startsWith("card:") || b.keyName.isEmpty() || updated.containsKey(b.keyName)) continue
            val tv = b.view as? TextView ?: continue
            updated[b.keyName] = tv.text?.toString() ?: ""
        }
        if (itemCountCached == 0) {
            val pairs = ArrayList<String>(updated.size + 1)
            pairs.add("id\u001F${System.currentTimeMillis()}_1")
            for ((k, v) in updated) pairs.add("$k\u001F$v")
            TitanCppDiskBridge.nativeAppendRowFields(listReg, pairs.toTypedArray())
            refreshCountOnly()
        } else {
            for ((k, v) in updated) {
                TitanCppDiskBridge.nativeUpdateRowField(listReg, pos, k, v)
            }
        }
        if (holder.isEditable) toggleEditable(holder)
        notifyItemChanged(pos)
        HttpDriver.syncUpdate(listReg, holder.itemId, updated)
        android.widget.Toast.makeText(context, "💾 Card #$pos सेभ र API Sync भयो", android.widget.Toast.LENGTH_SHORT).show()
    }
}
