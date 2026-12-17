package org.danphe.nativepro.ui.panel

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import androidx.appcompat.widget.SwitchCompat
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.bus.TitanSisoWire
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.layout.DolphinThemeEngine

/**
 * NativeSchemaFormView.kt (Opcode 0x5D <schema-form>)
 * Zero-hardcode dynamic native form built from metadata schema.
 * Emits field writes to TitanBus registers and dispatches submit payload without WebView.
 */
class NativeSchemaFormView(context: Context) : LinearLayout(context) {

    private data class FieldBinding(
        val name: String,
        val type: String,
        val rxReg: Int,
        val rxSlot: Int,
        val reader: () -> String,
        val writer: (String) -> Unit
    )

    private val fieldsContainer: LinearLayout
    private val titleView: TextView
    private val submitBtn: Button
    private val statusView: TextView
    private val bindings = ArrayList<FieldBinding>()
    private var submitAction = ""
    private var entityName = ""
    private var targetOp = ""
    private var nextPageVal: Int? = null
    private var nextPageReg = 10
    private var targetValsReg = 0
    private var httpDriver: HttpDriver? = null
    private val subBag = PanelSpecParser.SubBag()

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    init {
        orientation = VERTICAL
        setPadding(dp(10), dp(10), dp(10), dp(10))

        titleView = TextView(context).apply {
            setTextColor(DolphinThemeEngine.current().primaryText)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, android.graphics.Typeface.BOLD)
            visibility = View.GONE
            DolphinThemeEngine.registerReadableText(this)
        }
        addView(titleView)

        fieldsContainer = LinearLayout(context).apply { orientation = VERTICAL }
        addView(fieldsContainer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

        submitBtn = Button(context).apply {
            text = "Apply"
            setTextColor(Color.WHITE)
            minHeight = dp(48)
            background = GradientDrawable().apply {
                setColor(Color.rgb(16, 185, 129))
                cornerRadius = dp(8).toFloat()
            }
            setOnClickListener { handleSubmit() }
        }
        addView(submitBtn, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(10)
        })

        statusView = TextView(context).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(6), 0, 0)
            visibility = View.GONE
        }
        addView(statusView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    }

    fun configure(spec: String, rxReg: Int, rxSlot: Int, driver: HttpDriver? = null) {
        subBag.clear()
        bindings.clear()
        fieldsContainer.removeAllViews()
        httpDriver = driver

        val kv = PanelSpecParser.parseKv(spec)
        submitAction = kv["act"] ?: ""
        entityName = kv["ent"]?.trim().orEmpty()
        targetOp = kv["tgt"]?.trim()?.lowercase().orEmpty()
        targetValsReg = kv["valsRx"]?.toIntOrNull() ?: rxReg
        nextPageVal = kv["next"]?.trim()?.toIntOrNull()
        nextPageReg = kv["nextReg"]?.trim()?.toIntOrNull() ?: 10
        val customSubmit = kv["submit"]?.trim().orEmpty()
        submitBtn.text = customSubmit.ifEmpty { "Apply" }
        statusView.text = ""
        statusView.visibility = View.GONE
        val lbl = kv["lbl"] ?: ""
        if (lbl.isNotEmpty()) {
            titleView.text = lbl
            titleView.visibility = View.VISIBLE
        } else {
            titleView.visibility = View.GONE
        }

        val rawFields = kv["fields"] ?: ""
        rawFields.split(',').filter { it.isNotBlank() }.forEachIndexed { idx, raw ->
            val p = raw.split(':')
            val name = p.getOrNull(0)?.trim() ?: "field_$idx"
            val type = (p.getOrNull(1)?.trim() ?: "text").lowercase()
            val label = p.getOrNull(2)?.trim().orEmpty().ifEmpty { name }
            val defVal = p.getOrNull(3)?.trim() ?: ""
            val optsRaw = p.getOrNull(4)?.trim() ?: ""
            val explicitFieldReg = p.getOrNull(5)?.trim()?.toIntOrNull() ?: 0
            val isHttpOrEntity = submitAction.startsWith("post:") || submitAction.startsWith("fetch:") || submitAction.startsWith("siso:") || (entityName.isNotEmpty() && !submitAction.startsWith("calc:") && !submitAction.startsWith("bulk:"))
            val fReg = if (explicitFieldReg > 0) explicitFieldReg else if (!isHttpOrEntity) targetValsReg else 0
            val fSlot = idx + 1

            addFieldRow(name, type, label, defVal, optsRaw, fReg, fSlot)
        }

        if (targetValsReg > 0) {
            subBag.track(TitanBus.rxStringSticky(targetValsReg, rxSlot) { payload ->
                post {
                    val map = PanelSpecParser.parseKv(payload)
                    for (b in bindings) {
                        val v = map[b.name]
                        if (v != null) b.writer(v)
                    }
                }
            })
        }
    }

    private fun addFieldRow(
        name: String,
        type: String,
        label: String,
        defVal: String,
        optsRaw: String,
        fReg: Int,
        fSlot: Int
    ) {
        val row = LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(0, dp(4), 0, dp(4))
        }
        val lblTv = TextView(context).apply {
            text = label
            setTextColor(DolphinThemeEngine.current().mutedText)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            DolphinThemeEngine.registerReadableText(this)
        }
        row.addView(lblTv)

        when (type) {
            "select", "dropdown" -> {
                val opts = optsRaw.split('|', '/').map { it.trim() }.filter { it.isNotEmpty() }.ifEmpty { listOf(defVal.ifEmpty { "-" }) }
                val sp = Spinner(context).apply {
                    minimumHeight = dp(46)
                    setPadding(dp(8), dp(4), dp(8), dp(4))
                    val spBg = GradientDrawable().apply {
                        shape = GradientDrawable.RECTANGLE
                        cornerRadius = dp(6).toFloat()
                        setColor(Color.rgb(30, 41, 59))
                        setStroke(dp(1).coerceAtLeast(1), Color.rgb(71, 85, 105))
                    }
                    background = spBg
                    DolphinThemeEngine.registerNeutralSurface(
                        view = this,
                        drawable = spBg,
                        origBgColor = Color.rgb(30, 41, 59),
                        isDeepShade = true,
                        borderWidthPx = dp(1).coerceAtLeast(1),
                        origBorderColor = Color.rgb(71, 85, 105)
                    )
                    adapter = object : ArrayAdapter<String>(context, android.R.layout.simple_spinner_item, opts) {
                        override fun getView(position: Int, convertView: View?, parent: android.view.ViewGroup): View {
                            val v = super.getView(position, convertView, parent)
                            if (v is TextView) {
                                v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                                v.setTextColor(DolphinThemeEngine.current().primaryText)
                                v.setPadding(dp(6), dp(6), dp(6), dp(6))
                                DolphinThemeEngine.registerReadableText(v)
                            }
                            return v
                        }
                        override fun getDropDownView(position: Int, convertView: View?, parent: android.view.ViewGroup): View {
                            val v = super.getDropDownView(position, convertView, parent)
                            if (v is TextView) {
                                val pal = DolphinThemeEngine.current()
                                v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                                v.setTextColor(pal.primaryText)
                                v.setBackgroundColor(pal.surfaceBg)
                                v.setPadding(dp(12), dp(10), dp(12), dp(10))
                            }
                            return v
                        }
                    }
                    val defIdx = opts.indexOf(defVal)
                    if (defIdx >= 0) setSelection(defIdx)
                }
                row.addView(sp)
                bindings.add(FieldBinding(
                    name, type, fReg, fSlot,
                    reader = { sp.selectedItem?.toString() ?: "" },
                    writer = { v -> val idx = opts.indexOf(v); if (idx >= 0) sp.setSelection(idx) }
                ))
            }
            "bool", "switch", "toggle" -> {
                val sw = SwitchCompat(context).apply {
                    minimumHeight = dp(48)
                    isChecked = defVal == "1" || defVal.equals("true", true)
                }
                row.addView(sw)
                bindings.add(FieldBinding(
                    name, type, fReg, fSlot,
                    reader = { if (sw.isChecked) "1" else "0" },
                    writer = { v -> sw.isChecked = (v == "1" || v.equals("true", true)) }
                ))
            }
            else -> {
                val et = EditText(context).apply {
                    setText(defVal)
                    setTextColor(DolphinThemeEngine.current().primaryText)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                    minimumHeight = dp(46)
                    isSingleLine = true
                    if (type == "number" || type == "int" || type == "float") {
                        inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_SIGNED or InputType.TYPE_NUMBER_FLAG_DECIMAL
                    } else if (type == "password") {
                        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                        transformationMethod = android.text.method.PasswordTransformationMethod.getInstance()
                    }
                    setPadding(dp(10), dp(6), dp(10), dp(6))
                    val etBg = GradientDrawable().apply {
                        shape = GradientDrawable.RECTANGLE
                        setColor(Color.rgb(30, 41, 59))
                        setStroke(dp(1).coerceAtLeast(1), Color.rgb(71, 85, 105))
                        cornerRadius = dp(6).toFloat()
                    }
                    background = etBg
                    DolphinThemeEngine.registerNeutralSurface(
                        view = this,
                        drawable = etBg,
                        origBgColor = Color.rgb(30, 41, 59),
                        isDeepShade = true,
                        borderWidthPx = dp(1).coerceAtLeast(1),
                        origBorderColor = Color.rgb(71, 85, 105)
                    )
                    DolphinThemeEngine.registerReadableText(this)
                    gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(et)
                bindings.add(FieldBinding(
                    name, type, fReg, fSlot,
                    reader = { et.text?.toString() ?: "" },
                    writer = { v -> if (et.text?.toString() != v) et.setText(v) }
                ))
            }
        }
        fieldsContainer.addView(row)
    }

    private fun handleSubmit() {
        val sb = StringBuilder()
        val pairs = ArrayList<Pair<String, String>>(bindings.size)
        for ((i, b) in bindings.withIndex()) {
            val v = b.reader()
            if (b.rxReg > 0) {
                TitanBus.txString(b.rxReg, b.rxSlot, v)
                v.toIntOrNull()?.let { TitanBus.tx(b.rxReg, b.rxSlot, it) }
            }
            if (i > 0) sb.append(';')
            sb.append(b.name).append('=').append(v)
            pairs.add(b.name to v)
        }
        val sisoPayload = TitanSisoWire.encodeKvPayload(pairs)
        if (targetValsReg > 0) {
            TitanBus.txString(targetValsReg, 0, sb.toString())
        }
        val isSisoTarget = entityName.isNotEmpty() && (submitAction.isEmpty() || submitAction.startsWith("siso:") || targetOp in setOf("add", "save", "update", "delete", "put", "patch", "del"))
        if (isSisoTarget) {
            statusView.setTextColor(DolphinThemeEngine.current().mutedText)
            statusView.text = "Saving..."
            statusView.visibility = View.VISIBLE
            submitBtn.isEnabled = false
            val drv = httpDriver
            if (drv == null) {
                submitBtn.isEnabled = true
                statusView.setTextColor(Color.rgb(252, 165, 165))
                statusView.text = "SISO gateway offline"
                return
            }
            val opFromAction = if (submitAction.startsWith("siso:")) submitAction.removePrefix("siso:").substringBefore(':').trim() else ""
            val effOp = targetOp.ifEmpty { opFromAction }.ifEmpty { "add" }
            val fieldTypes = bindings.associate { it.name to it.type }
            val reqSiso = TitanSisoWire.encodeSisoEntityRequest(
                op = effOp,
                entity = entityName,
                fields = pairs,
                fieldTypes = fieldTypes
            )
            drv.executeSiso(reqSiso) { code, body ->
                post {
                    submitBtn.isEnabled = true
                    if (code in 200..299) {
                        statusView.setTextColor(Color.rgb(52, 211, 153))
                        statusView.text = "Saved"
                        statusView.visibility = View.GONE
                        val stamp = android.os.SystemClock.uptimeMillis().toString()
                        TitanBus.txKey(0, "siso_mutated:$entityName", stamp)
                        TitanBus.txKey(0, "data_refresh", stamp)
                        val nextVal = nextPageVal
                        if (nextVal != null) {
                            TitanBus.tx(nextPageReg, 0, nextVal)
                        }
                    } else {
                        statusView.setTextColor(Color.rgb(252, 165, 165))
                        val errHint = if (TitanSisoWire.isSisoWire(body)) {
                            TitanSisoWire.decodeResponse(body).kv["error"].orEmpty()
                        } else ""
                        statusView.text = if (errHint.isNotEmpty()) errHint else "Request failed (HTTP $code)"
                        statusView.visibility = View.VISIBLE
                    }
                }
            }
        } else if (submitAction.startsWith("post:") || submitAction.startsWith("fetch:")) {
            statusView.setTextColor(DolphinThemeEngine.current().mutedText)
            statusView.text = "Submitting..."
            statusView.visibility = View.VISIBLE
            submitBtn.isEnabled = false
            val drv = httpDriver
            if (drv == null) {
                submitBtn.isEnabled = true
                statusView.setTextColor(Color.rgb(252, 165, 165))
                statusView.text = "SISO gateway offline"
                return
            }
            drv.executeAction(submitAction, sisoPayload) { code, body ->
                post {
                    submitBtn.isEnabled = true
                    if (code in 200..299) {
                        statusView.setTextColor(Color.rgb(52, 211, 153))
                        statusView.text = "Done"
                        statusView.visibility = View.GONE
                        TitanBus.txKey(0, "data_refresh", android.os.SystemClock.uptimeMillis().toString())
                        val nextVal = nextPageVal
                        if (nextVal != null) {
                            TitanBus.tx(nextPageReg, 0, nextVal)
                        }
                    } else {
                        statusView.setTextColor(Color.rgb(252, 165, 165))
                        val errHint = if (TitanSisoWire.isSisoWire(body)) {
                            TitanSisoWire.decodeResponse(body).kv["error"].orEmpty()
                        } else if (body.contains("\"error\"")) {
                            body.substringAfter("\"error\"").substringAfter(":").trim().trimStart('"').substringBefore('"')
                        } else ""
                        statusView.text = if (errHint.isNotEmpty()) errHint else "Request failed (HTTP $code)"
                        statusView.visibility = View.VISIBLE
                    }
                }
            }
        }
    }

    fun release() { subBag.clear() }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        subBag.clear()
    }
}
