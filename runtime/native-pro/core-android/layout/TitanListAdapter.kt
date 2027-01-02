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
    val textAlign: Int, val maxLines: Int = 0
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
        val action: String,
        val spec: ListBindingSpec,
        val isIcon: Boolean = false,
        val iconSizePx: Int = 0
    )

    class CardVH(
        root: View,
        val bindings: List<BoundView>,
        val cardRoot: ViewGroup?,
        var isEditable: Boolean = false,
        var itemId: String = "",
        var isOwnDevice: Boolean = false,
        var hasDeviceOwner: Boolean = false
    ) : RecyclerView.ViewHolder(root)

    private var itemCountCached: Int = 0
    private var viewIndices: IntArray? = null
    @Volatile var collectionName: String = ""

    init {
        TitanCppDiskBridge.initDisk(context.applicationContext); TitanListQueryEngine.ensureWired()
        if (listReg > 0) listAdaptersByReg[listReg] = WeakReference(this)
        refreshCountOnly()
    }

    fun appendDefaultRow(): Boolean {
        if (!TitanCppDiskBridge.isAvailable() || listReg <= 0) return false
        val defaults = LinkedHashMap<String, String>()
        for (m in templateMetas) {
            if (m == null) continue
            val k = when { m.action.startsWith("key:") -> m.action.substring(4).trim(); m.action.startsWith("rx:") -> m.action.substring(3).trim(); else -> "" }
            if (k.isNotEmpty() && !defaults.containsKey(k)) defaults[k] = m.text
        }
        val pairs = ArrayList<String>(defaults.size + 1)
        val nextNum = itemCountCached + 1
        pairs.add("id\u001F${System.currentTimeMillis()}_$nextNum")
        for ((k, v) in defaults) pairs.add("$k\u001F$v")
        if (pairs.size == 1) pairs.add("name\u001FItem $nextNum")
        val ok = TitanCppDiskBridge.nativeAppendRowFields(listReg, pairs.toTypedArray())
        if (ok) refreshFromDisk()
        return ok
    }

    fun refreshCountOnly() {
        itemCountCached = if (TitanCppDiskBridge.isAvailable() && listReg > 0) TitanCppDiskBridge.nativeGetRowCount(listReg) else 0
        viewIndices = TitanListQueryEngine.resolveIndices(listReg, collectionName, itemCountCached)
    }

    fun refreshFromDisk() { refreshCountOnly(); notifyDataSetChanged() }

    override fun getItemCount(): Int {
        viewIndices?.let { return it.size }
        if (itemCountCached > 0) return itemCountCached
        val seedCount = seedRowsByReg[listReg]?.size ?: 0
        if (seedCount > 0) return seedCount
        return if (templateHeaders.isNotEmpty()) 1 else 0
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): CardVH {
        if (templateHeaders.isEmpty()) return CardVH(LinearLayout(context), emptyList(), null)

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
                val isVdiskTail = m != null && m.action.startsWith("vdisk:tail:")
                v.scaleType = if (isVdiskTail) ImageView.ScaleType.CENTER_CROP else ImageView.ScaleType.FIT_CENTER
                v.adjustViewBounds = !isVdiskTail
                if (m != null && !isVdiskTail && m.text.isNotBlank()) {
                    NativeImageLoader.load(v, m.text.trim())
                }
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
                    if (m.textAlign == 1) v.gravity = Gravity.CENTER else if (m.textAlign == 2) v.gravity = Gravity.END
                    if (m.maxLines > 0 && v !is EditText) { v.maxLines = m.maxLines; v.ellipsize = android.text.TextUtils.TruncateAt.END; if (m.maxLines == 1) v.isSingleLine = true }
                    if (v is EditText) v.hint = m.text else if (m.text.isNotEmpty()) v.text = m.text
                }
            }

            if (m != null && (m.action.startsWith("key:") || m.action.startsWith("rx:") || m.action.startsWith("bus:") || m.action.contains("mov:") || m.targetSlot > 0 || m.action.startsWith("card:") || m.action.startsWith("vdisk:tail:"))) {
                val keyName = when {
                    m.action.startsWith("key:") -> m.action.substring(4).trim()
                    m.action.startsWith("rx:") -> m.action.substring(3).trim()
                    m.action.startsWith("vdisk:tail:") -> m.text.trim()
                    else -> ""
                }
                val jsxIconSizePx = if (h.opcode == 0x23) {
                    if (h.width in 1..0xFFFD && h.height in 1..0xFFFD) Math.min(viewFactory.dp(h.width), viewFactory.dp(h.height))
                    else if (m.fontSizeSp > 0) viewFactory.dp(m.fontSizeSp + 6)
                    else viewFactory.dp(16)
                } else 0
                bindings.add(BoundView(v, keyName, m.targetSlot, m.action, ListBindingSpec.parse(m.action, m.targetSlot), h.opcode == 0x23, jsxIconSizePx))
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
                val isHoriz = (parent as? RecyclerView)?.layoutManager?.canScrollHorizontally() == true
                val rw = if (isHoriz) { if (h.width in 1..0xFFEF) viewFactory.dp(h.width) else ViewGroup.LayoutParams.WRAP_CONTENT } else ViewGroup.LayoutParams.MATCH_PARENT
                val rootLp = RecyclerView.LayoutParams(rw, ViewGroup.LayoutParams.WRAP_CONTENT)
                rootLp.setMargins(viewFactory.dp(4), 0, viewFactory.dp(4), if (isHoriz) 0 else viewFactory.dp(8))
                v.layoutParams = rootLp
            }

            if (h.childCount > 0 && v is ViewGroup) {
                stack.addLast(Node(v, h, h.childCount))
            }
        }

        val finalRoot = rootView ?: LinearLayout(context)
        return CardVH(finalRoot, bindings, firstCard)
    }

    override fun onBindViewHolder(holder: CardVH, position: Int) {
        if (holder.isEditable) toggleEditable(holder)
        // Always start every (re)bound card (including empty-DB template placeholder) on its front face.
        resetToFront(holder.cardRoot)
        val realPos = viewIndices?.getOrNull(position) ?: position
        val raw = if (itemCountCached > 0 && TitanCppDiskBridge.isAvailable()) {
            TitanCppDiskBridge.nativeGetRowFields(listReg, realPos)
        } else {
            seedRowsByReg[listReg]?.getOrNull(position) ?: emptyArray()
        }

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
        holder.itemId = map["_id"] ?: map["id"] ?: ""
        val rowDevId = (map["deviceid"] ?: "").trim()
        val myDevId = org.danphe.nativepro.drivers.TitanDeviceManager.deviceId.trim()
        holder.hasDeviceOwner = rowDevId.isNotEmpty()
        holder.isOwnDevice = myDevId.isNotEmpty() && (
            rowDevId == myDevId ||
            holder.itemId == myDevId ||
            holder.itemId == "info_$myDevId"
        )
        val canMutateRow = { action: String ->
            if (holder.hasDeviceOwner) {
                TitanBus.tx(RegSymbols.REG_ROLE_IS_SELF, 0, if (holder.isOwnDevice) 1 else 0)
                holder.isOwnDevice || org.danphe.nativepro.ui.BulkSelectionManager.isAdmin()
            } else {
                BulkSelectionManager.isAuthorizedForAction(action)
            }
        }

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
            val sp = b.spec
            when (sp.directiveOp) {
                RegSymbols.TARGET_FLIP -> {
                    // Every (re)bind starts on the front face: after save/add/delete the
                    // adapter rebinds, so a finished CRUD action always returns to front.
                    resetToFront(holder.cardRoot)
                    val allowFlip = canMutateRow(b.action)
                    b.view.visibility = if (allowFlip) View.VISIBLE else View.GONE
                    b.view.setOnClickListener {
                        if (canMutateRow(b.action)) {
                            flipCard(holder.cardRoot, onBackShown = { makeHolderBackEditable(holder) })
                        }
                    }
                    continue
                }
                RegSymbols.TARGET_EDITABLE -> {
                    b.view.setOnClickListener {
                        if (canMutateRow(b.action)) toggleEditable(holder)
                    }
                    continue
                }
                RegSymbols.TARGET_SAVE -> {
                    b.view.setOnClickListener {
                        if (canMutateRow(b.action)) saveCardRow(holder)
                    }
                    continue
                }
                RegSymbols.TARGET_MIRROR -> {
                    b.view.setOnClickListener {
                        val pos = holder.bindingAdapterPosition
                        if (pos != RecyclerView.NO_POSITION) notifyItemChanged(pos)
                    }
                    continue
                }
                RegSymbols.TARGET_ADD -> {
                    b.view.setOnClickListener {
                        if (!BulkSelectionManager.isAuthorizedForAction(b.action)) return@setOnClickListener
                        appendDefaultRow()
                    }
                    continue
                }
                ListBindingSpec.OP_CAMERA, ListBindingSpec.OP_GALLERY -> {
                    val isCam = sp.directiveOp == ListBindingSpec.OP_CAMERA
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
                RegSymbols.TARGET_DELETE -> {
                    b.view.setOnClickListener {
                        if (!canMutateRow(b.action)) return@setOnClickListener
                        val doDelete = {
                            val pos = holder.bindingAdapterPosition
                            val realPos = viewIndices?.getOrNull(pos) ?: pos
                            if (pos != RecyclerView.NO_POSITION) {
                                if (itemCountCached > 0 && TitanCppDiskBridge.nativeDeleteRow(listReg, realPos)) {
                                    resetToFront(holder.cardRoot)
                                    refreshFromDisk()
                                    HttpDriver.syncDelete(listReg, holder.itemId)
                                    val col = collectionName
                                    if (col.isNotEmpty() && holder.itemId.isNotBlank()) {
                                        org.danphe.nativepro.bus.TitanHotpatchReceiver.sendTitanCrud(
                                            0x2D, col, "{\"_id\":\"${TitanListCodec.escapeJson(holder.itemId)}\"}"
                                        )
                                    }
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
                ListBindingSpec.OP_BUS_MOV -> {
                    if (sp.movOps.any { it.destReg == RegSymbols.REG_REL_LINK && it.destSlot == 1 }) { (b.view.getTag(0x7F000052) as? TitanBus.Subscription)?.unsubscribe(); val rid = (map["id"] ?: map["_id"] ?: "").trim(); b.view.setTag(0x7F000052, TitanBus.rxKeySticky(RegSymbols.REG_REL_LINK, "active_parent") { ap -> val on = rid.isNotEmpty() && ap == rid; b.view.post { b.view.isSelected = on; b.view.alpha = if (on) 1f else 0.52f; val sc = if (on) 1.04f else 0.96f; b.view.scaleX = sc; b.view.scaleY = sc } }) }
                    b.view.isClickable = true
                    b.view.isFocusable = true
                    b.view.setOnClickListener {
                        if (BulkSelectionManager.isSelectionMode) {
                            val pos = holder.bindingAdapterPosition
                            if (pos != RecyclerView.NO_POSITION) BulkSelectionManager.toggleSelection(pos)
                        } else {
                            // Load WebView URL first so subsequent 0x0491:2 prompt auto-fill buffers for the new page
                            if (sp.urlTarget.isNotEmpty()) TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 0, sp.urlTarget)
                            // Execute pre-parsed MOV transfers with zero runtime string splitting
                            for (op in sp.movOps) {
                                var picked = ""
                                for (cleanK in op.srcKeys) {
                                    val v = map[cleanK]?.trim() ?: ""
                                    if (v.isNotEmpty()) { picked = v; break }
                                }
                                if (picked.isNotEmpty() || op.destReg == RegSymbols.REG_PROFILE_VIEW_IMG) {
                                    TitanBus.txString(op.destReg, op.destSlot, picked)
                                }
                            }
                            if (holder.hasDeviceOwner) {
                                val isSelfVal = if (holder.isOwnDevice || BulkSelectionManager.isAdmin()) 1 else 0
                                TitanBus.tx(RegSymbols.REG_ROLE_IS_SELF, 0, isSelfVal)
                                TitanBus.tx(RegSymbols.REG_ROLE_IS_SELF, 1, isSelfVal)
                            }
                            if (sp.busReg > 0) TitanBus.tx(sp.busReg, sp.busSlot, sp.busVal)
                        }
                    }
                    continue
                }
                ListBindingSpec.OP_VDISK_TAIL -> {
                    if (b.view is ImageView) {
                        val iv = b.view as ImageView
                        val tail = sp.vdiskTail
                        val fallbackSrc = b.keyName
                        val rowMediaUri = (map["avatar"] ?: map["image"] ?: map["photo"] ?: "").trim()
                        val rowOwnerId = (map["deviceid"] ?: map["_id"] ?: "").trim().removePrefix("info_")
                            .ifEmpty { if (holder.isOwnDevice) org.danphe.nativepro.drivers.TitanDeviceManager.deviceId.trim() else "" }
                        val rowIp = (map["ip"] ?: "").trim()
                        if (rowOwnerId.isNotEmpty() && tail.isNotEmpty() && tailListenerBound[iv] != "$rowOwnerId:$tail") {
                            tailListenerBound[iv] = "$rowOwnerId:$tail"
                            org.danphe.nativepro.drivers.TitanVdiskManager.onOwnerTailUpdated(rowOwnerId, tail) { _, diskUri ->
                                if (tailListenerBound[iv] == "$rowOwnerId:$tail") iv.post { NativeImageLoader.load(iv, diskUri, fallbackSrc.ifEmpty { null }) }
                            }
                        }
                        if (holder.isOwnDevice && tail.equals("profile", true) && rowMediaUri.isNotEmpty() && rowMediaUri != fallbackSrc && org.danphe.nativepro.drivers.TitanDeviceManager.savedAvatar.isBlank()) {
                            org.danphe.nativepro.drivers.TitanDeviceManager.savedAvatar = rowMediaUri
                            org.danphe.nativepro.drivers.TitanVdiskManager.notifyOwnTail("profile", rowMediaUri)
                            mediaHydrateExec.execute { try { TitanCppDiskBridge.nativePutKV("sys:ownAvatar", rowMediaUri, RegSymbols.REG_PROFILE_VIEW_IMG, 0, 0) } catch (_: Exception) {} }
                        }
                        if (rowMediaUri.startsWith("disk://")) {
                            if (rowIp.isNotEmpty()) org.danphe.nativepro.drivers.TitanVdiskManager.pullMissingUri(context, rowIp, rowMediaUri)
                            NativeImageLoader.load(iv, rowMediaUri, fallbackSrc.ifEmpty { null })
                        } else if (rowOwnerId.isNotEmpty() && tail.isNotEmpty()) {
                            mediaHydrateExec.execute {
                                val latest = org.danphe.nativepro.drivers.TitanVdiskManager.resolveLatestUriForOwner(context, tail, rowOwnerId)
                                val toLoad = latest ?: rowMediaUri.ifEmpty { fallbackSrc }
                                if (toLoad.isNotEmpty()) iv.post { if (tailListenerBound[iv] == "$rowOwnerId:$tail") NativeImageLoader.load(iv, toLoad, fallbackSrc.ifEmpty { null }) }
                            }
                        } else if (rowMediaUri.isNotEmpty() || fallbackSrc.isNotEmpty()) {
                            NativeImageLoader.load(iv, rowMediaUri.ifEmpty { fallbackSrc }, fallbackSrc.ifEmpty { null })
                        }
                        continue
                    }
                }
            }
            if (sp.isGenericClick) {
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
            val optHide = b.keyName.equals("thumb", true) || b.keyName.equals("fileaction", true) || b.keyName.equals("filepct", true) || b.keyName.equals("relbadge", true)
            val rawVal: String = (when {
                b.keyName.isNotEmpty() -> map[b.keyName.lowercase()]
                b.slotNum > 0 && map.containsKey("slot_${b.slotNum}") -> map["slot_${b.slotNum}"]
                b.slotNum >= 2 && (b.slotNum - 2) < ordered.size -> ordered[b.slotNum - 2]
                else -> null
            }) ?: when { optHide -> ""; b.keyName.equals("username", true) -> map["model"] ?: "Device"; else -> continue }

            val displayVal = if (b.keyName.equals("price", ignoreCase = true) && rawVal.toDoubleOrNull() != null) {
                "$$rawVal"
            } else rawVal

            when (val v = b.view) {
                is ImageView -> {
                    if (displayVal.isNotEmpty()) { v.visibility = View.VISIBLE; NativeImageLoader.load(v, displayVal) }
                    else if (b.keyName.equals("thumb", true)) v.visibility = View.GONE
                }
                is android.widget.SeekBar -> { (v.getTag(0x7F000051) as? TitanBus.Subscription)?.unsubscribe(); val fid = map["fileid"] ?: ""; if (fid.isEmpty()) v.visibility = View.GONE else { v.visibility = View.VISIBLE; v.max = 255; v.progress = 0; v.setTag(0x7F000051, TitanBus.rxKeySticky(0x4200, "p_$fid") { p -> v.post { v.progress = p.toIntOrNull()?.coerceIn(0, 255) ?: 0 } }) } }
                is EditText -> {
                    v.setText(displayVal)
                }
                is TextView -> {
                    if (b.isIcon && displayVal.isNotEmpty()) {
                        val sz = if (b.iconSizePx > 0) b.iconSizePx else viewFactory.dp(16)
                        val tint = when (displayVal) {
                            "4", "missed_call" -> android.graphics.Color.parseColor("#F43F5E")
                            "1", "incoming_voice", "2", "incoming_video" -> android.graphics.Color.parseColor("#10B981")
                            "3", "outgoing_voice" -> android.graphics.Color.parseColor("#38BDF8")
                            else -> v.currentTextColor
                        }
                        val iconDrawable = DanpheIconEngine.getIconDrawable(context, displayVal, tint, sz)
                        if (iconDrawable != null) {
                            v.text = ""
                            v.setCompoundDrawablesWithIntrinsicBounds(iconDrawable, null, null, null)
                            v.gravity = Gravity.CENTER
                        } else {
                            v.text = HtmlTagMatcher.resolveIconOrText(displayVal)
                        }
                    } else {
                        if (b.keyName.equals("fileaction", true)) { (v.getTag(0x7F000051) as? TitanBus.Subscription)?.unsubscribe(); val fid = map["fileid"] ?: ""; v.visibility = if (displayVal.isEmpty() && fid.isEmpty()) View.GONE else View.VISIBLE; if (fid.isNotEmpty()) v.setTag(0x7F000051, TitanBus.rxKeySticky(RegSymbols.REG_P2P_SYNC, "a_$fid") { s -> v.post { v.text = s } }) }
                        else if (b.keyName.equals("relbadge", true)) { (v.getTag(0x7F000051) as? TitanBus.Subscription)?.unsubscribe(); val cid = (map["deviceid"] ?: map["_id"] ?: map["id"] ?: "").trim(); val lbl = org.danphe.nativepro.drivers.TitanRelLinkDriver.registerChild(cid); v.visibility = if (lbl.isEmpty()) View.GONE else View.VISIBLE; v.text = lbl; if (cid.isNotEmpty()) v.setTag(0x7F000051, TitanBus.rxKeySticky(RegSymbols.REG_REL_LINK, "r_$cid") { s -> v.post { v.visibility = if (s.isEmpty()) View.GONE else View.VISIBLE; v.text = s } }); continue }
                        v.text = displayVal
                    }
                }
            }
        }
    }

    companion object {
        @Volatile var onPendingMedia: ((String) -> Unit)? = null
        private val mediaHydrateExec = java.util.concurrent.Executors.newSingleThreadExecutor()
        private val tailListenerBound = java.util.Collections.synchronizedMap(java.util.WeakHashMap<ImageView, String>())
        private val tailOwnFlag = java.util.Collections.synchronizedMap(java.util.WeakHashMap<ImageView, Boolean>())
        private val listAdaptersByReg = HashMap<Int, WeakReference<TitanListAdapter>>()
        private val listAdaptersByCol = java.util.concurrent.ConcurrentHashMap<String, MutableList<WeakReference<TitanListAdapter>>>()
        private val pendingDocsByCol = java.util.concurrent.ConcurrentHashMap<String, java.util.LinkedHashMap<String, java.util.LinkedHashMap<String, String>>>()
        private val seedRowsByReg = java.util.concurrent.ConcurrentHashMap<Int, List<Array<String>>>()
        private val bootstrappedCols = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

        /**
         * Generic framework binding: associates any `<list collection="...">` adapter
         * with its official titan-bus collection name (`0x2A` / `0x2C` / `0x2D`).
         */
        fun registerCollection(collectionName: String, adapter: TitanListAdapter) {
            val col = collectionName.trim()
            if (col.isEmpty() || adapter.listReg <= 0) return
            adapter.collectionName = col
            val list = listAdaptersByCol.getOrPut(col) { java.util.Collections.synchronizedList(ArrayList()) }
            synchronized(list) {
                list.removeAll { it.get() == null || it.get() === adapter }
                list.add(WeakReference(adapter))
            }
            val cached = pendingDocsByCol[col]
            if (cached != null && cached.isNotEmpty() && TitanCppDiskBridge.isAvailable()) {
                synchronized(cached) {
                    for ((docId, fields) in cached) {
                        upsertRowToDisk(adapter.listReg, docId, fields)
                    }
                }
                android.os.Handler(android.os.Looper.getMainLooper()).post {
                    adapter.refreshFromDisk()
                }
            }
            // One-shot HTTP bootstrap helper: always runs once per collection on cold start so
            // saved rows (e.g. username, other devices) survive App Clear even if own row arrived first.
            if (bootstrappedCols.add(col)) {
                TitanListCodec.bootstrapCollectionViaHttp(adapter.context.applicationContext, col)
            }
        }

        private fun upsertRowToDisk(listReg: Int, docId: String, fields: Map<String, String>) {
            if (!TitanCppDiskBridge.isAvailable() || listReg <= 0 || docId.isEmpty()) return
            try {
                val count = TitanCppDiskBridge.nativeGetRowCount(listReg)
                var matchPos = -1
                for (i in 0 until count) {
                    val row = TitanCppDiskBridge.nativeGetRowFields(listReg, i)
                    for (pair in row) {
                        val sep = pair.indexOf('\u001F')
                        if (sep <= 0) continue
                        val k = pair.substring(0, sep)
                        val v = pair.substring(sep + 1)
                        if ((k == "_id" || k == "id" || k == "deviceId") && v == docId) {
                            matchPos = i
                            break
                        }
                    }
                    if (matchPos >= 0) break
                }
                if (matchPos >= 0) {
                    for ((k, v) in fields) {
                        TitanCppDiskBridge.nativeUpdateRowField(listReg, matchPos, k, v)
                    }
                } else {
                    val pairs = ArrayList<String>(fields.size + 2)
                    if (!fields.containsKey("_id")) pairs.add("_id\u001F$docId")
                    if (!fields.containsKey("id")) pairs.add("id\u001F$docId")
                    for ((k, v) in fields) pairs.add("$k\u001F$v")
                    TitanCppDiskBridge.nativeAppendRowFields(listReg, pairs.toTypedArray())
                }
            } catch (_: Throwable) {}
        }

        fun clearCollection(collectionName: String) {
            val col = collectionName.trim()
            if (col.isEmpty()) return
            pendingDocsByCol.remove(col)
            val adapters = listAdaptersByCol[col]?.let { l -> synchronized(l) { l.removeAll { it.get() == null }; l.mapNotNull { it.get() } } } ?: return
            val h = android.os.Handler(android.os.Looper.getMainLooper())
            for (a in adapters) { TitanListCodec.deleteAllRowsFromDisk(a.listReg); h.post { a.refreshFromDisk() } }
        }

        fun refreshQueryViews(scopeCol: String) {
            val h = android.os.Handler(android.os.Looper.getMainLooper())
            val list = if (scopeCol.isNotEmpty()) listAdaptersByCol[scopeCol]?.let { l -> synchronized(l) { l.mapNotNull { it.get() } } } ?: emptyList() else listAdaptersByReg.values.mapNotNull { it.get() }
            for (a in list) h.post { a.refreshFromDisk() }
        }

        private fun deleteRowFromDisk(listReg: Int, docId: String) = TitanListCodec.deleteRowFromDisk(listReg, docId)

        /**
         * Generic handler for official titan-bus / titan-bus-udp CRUD frames:
         * `0x2A` (RX_INGEST), `0x2C` (DOC_UPDATE), `0x2D` (DOC_DELETE).
         * Works for ANY `<list collection="...">` with zero app-specific hardcoding.
         */
        fun onTitanCrudFrame(cmd: Int, payloadUtf8: String, applySisoStrings: Boolean = true) {
            try {
                val colKeyIdx = payloadUtf8.indexOf("\"col\"")
                val dataKeyIdx = payloadUtf8.indexOf("\"data\"")
                if (colKeyIdx < 0 || dataKeyIdx < 0) return
                val colColon = payloadUtf8.indexOf(':', colKeyIdx + 5)
                if (colColon < 0) return
                val colQ = payloadUtf8.indexOf('"', colColon + 1)
                if (colQ < 0) return
                val col = TitanListCodec.readJsonQuoted(payloadUtf8, colQ)?.first?.trim() ?: return
                if (col.isEmpty()) return

                val braceStart = payloadUtf8.indexOf('{', dataKeyIdx + 6)
                val braceEnd = payloadUtf8.lastIndexOf('}')
                if (braceStart < 0 || braceEnd <= braceStart) return
                // Extract matching inner object for `data`
                var depth = 0
                var innerEnd = -1
                var inStr = false
                var esc = false
                for (i in braceStart until payloadUtf8.length) {
                    val c = payloadUtf8[i]
                    if (esc) { esc = false; continue }
                    if (c == '\\' && inStr) { esc = true; continue }
                    if (c == '"') { inStr = !inStr; continue }
                    if (!inStr) {
                        if (c == '{') depth++
                        else if (c == '}') {
                            depth--
                            if (depth == 0) { innerEnd = i; break }
                        }
                    }
                }
                if (innerEnd <= braceStart) return
                val fields = TitanListCodec.parseFlatObject(payloadUtf8.substring(braceStart + 1, innerEnd))
                if (applySisoStrings && col == "siso_strings" && cmd != 0x2D &&
                    (org.danphe.nativepro.bus.TitanHotpatchReceiver.busMode and org.danphe.nativepro.bus.TitanHotpatchReceiver.MODE_RX_ONLY) != 0
                ) {
                    val rawReg = (fields["reg"] ?: "").trim()
                    val regNum = if (rawReg.startsWith("0x", ignoreCase = true)) {
                        rawReg.substring(2).toIntOrNull(16)
                    } else {
                        rawReg.toIntOrNull()
                    }
                    val slotNum = (fields["slot"] ?: "0").trim().toIntOrNull() ?: 0
                    val strVal = fields["value"]
                    if (regNum != null && regNum != RegSymbols.REG_P2P_SYNC && strVal != null) {
                        org.danphe.nativepro.bus.TitanBus.onReceiveString(regNum, slotNum, strVal)
                    }
                }
                val docId = (fields["_id"] ?: fields["id"] ?: fields["deviceId"] ?: "").trim()
                if (docId.isEmpty()) return

                val cache = pendingDocsByCol.getOrPut(col) { LinkedHashMap() }
                synchronized(cache) {
                    if (cmd == 0x2D) {
                        cache.remove(docId)
                    } else {
                        val existing = cache[docId] ?: LinkedHashMap()
                        for ((k, v) in fields) existing[k] = v
                        existing["_id"] = docId
                        cache[docId] = existing
                    }
                }

                val adapters = listAdaptersByCol[col]?.let { list ->
                    synchronized(list) {
                        list.removeAll { it.get() == null }
                        list.mapNotNull { it.get() }
                    }
                } ?: return
                if (adapters.isEmpty()) return
                val mergedFields = synchronized(cache) { cache[docId]?.toMap() ?: fields }
                val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
                for (adapter in adapters) {
                    if (cmd == 0x2D) deleteRowFromDisk(adapter.listReg, docId)
                    else upsertRowToDisk(adapter.listReg, docId, mergedFields)
                    mainHandler.post {
                        adapter.refreshFromDisk()
                    }
                }
            } catch (_: Throwable) {}
        }

        /**
         * Reads the self-contained binary "SEED"..."DSED" tail block embedded in DOLP metaBytes.
         * Zero DevServer state, zero JSON, zero regex — works 100% offline and over hotpatch.
         * DB rows (TitanCppDiskBridge.nativeGetRowCount > 0) always take priority when present.
         */
        fun loadSeedBlock(metaBytes: ByteArray?) {
            seedRowsByReg.clear()
            seedRowsByReg.putAll(TitanListCodec.parseSeedRows(metaBytes))
        }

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
            val realPos = viewIndices?.getOrNull(pos) ?: pos
            for ((k, v) in updated) TitanCppDiskBridge.nativeUpdateRowField(listReg, realPos, k, v)
        }
        if (holder.isEditable) toggleEditable(holder)
        notifyItemChanged(pos)
        HttpDriver.syncUpdate(listReg, holder.itemId, updated)
        val col = collectionName
        if (col.isNotEmpty() && holder.itemId.isNotBlank()) {
            val sb = StringBuilder(128)
            sb.append("{\"_id\":\"").append(TitanListCodec.escapeJson(holder.itemId)).append('"')
            for ((k, v) in updated) {
                if (k == "_id") continue
                sb.append(",\"").append(TitanListCodec.escapeJson(k)).append("\":\"").append(TitanListCodec.escapeJson(v)).append('"')
            }
            sb.append('}')
            org.danphe.nativepro.bus.TitanHotpatchReceiver.sendTitanCrud(0x2C, col, sb.toString())
        }
        android.widget.Toast.makeText(context, "💾 Card #$pos सेभ र titan-bus Sync भयो", android.widget.Toast.LENGTH_SHORT).show()
    }

    private fun escapeJson(s: String): String = TitanListCodec.escapeJson(s)
}
