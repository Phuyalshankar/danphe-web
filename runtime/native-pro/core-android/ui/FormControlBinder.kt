package org.danphe.nativepro.ui

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.graphics.Color
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.widget.*
import androidx.appcompat.widget.SwitchCompat
import org.danphe.nativepro.app.MainActivity
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta
import java.util.*

/**
 * FormControlBinder.kt
 * Danphe-Native Pro
 *
 * Unified Form Control Data Binding Handler.
 * Eliminates duplicate binding code from MainActivity (saves 300+ lines).
 * Handles all form control types with consistent two-way data binding.
 */
class FormControlBinder(
    private val activity: MainActivity,
    private val formSlotsByReg: MutableMap<Int, MutableSet<Int>> = mutableMapOf()
) {

    /**
     * Bind EditText controls (text, date, time pickers)
     */
    fun bindEditText(view: EditText, meta: ComponentMeta, header: ComponentHeader24) {
        InputValidator.attach(view, meta)
        when (header.opcode) {
            0x46 -> bindDatePicker(view, meta, header)
            0x47 -> bindTimePicker(view, meta, header)
            else -> bindRegularEditText(view, meta, header)
        }
    }

    /**
     * Regular text input binding
     */
    private fun bindRegularEditText(view: EditText, meta: ComponentMeta, header: ComponentHeader24) {
        view.hint = meta.text
        view.setHintTextColor(Color.rgb(148, 163, 184))
        applyTypography(view, meta)
        org.danphe.nativepro.layout.DolphinThemeEngine.registerReadableText(view)
        
        val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta.targetSlot
        
        if (rxReg > 0) {
            formSlotsByReg.getOrPut(rxReg) { mutableSetOf() }.add(rxSlot)
            var isProgrammatic = false
            
            view.addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) {
                    if (!isProgrammatic) {
                        TitanBus.txString(rxReg, rxSlot, s?.toString() ?: "")
                    }
                }
            })
            
            TitanBus.rxStringSticky(rxReg, rxSlot) { str ->
                view.post {
                    if (view.text.toString() != str) {
                        isProgrammatic = true
                        view.setText(str)
                        view.setSelection(str.length)
                        isProgrammatic = false
                    }
                }
            }
        }
    }

    /**
     * Date picker dialog binding
     */
    private fun bindDatePicker(view: EditText, meta: ComponentMeta, header: ComponentHeader24) {
        val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta.targetSlot
        
        view.setOnClickListener {
            val calendar = Calendar.getInstance()
            DatePickerDialog(activity, { _, year, month, day ->
                val dateStr = "%04d-%02d-%02d".format(year, month + 1, day)
                view.setText(dateStr)
                if (rxReg > 0) {
                    TitanBus.txString(rxReg, rxSlot, dateStr)
                }
            }, calendar.get(Calendar.YEAR),
               calendar.get(Calendar.MONTH),
               calendar.get(Calendar.DAY_OF_MONTH)).show()
        }
        
        if (rxReg > 0) {
            TitanBus.rxStringSticky(rxReg, rxSlot) { dateStr ->
                view.post { view.setText(dateStr) }
            }
        }
    }

    /**
     * Time picker dialog binding
     */
    private fun bindTimePicker(view: EditText, meta: ComponentMeta, header: ComponentHeader24) {
        val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta.targetSlot
        
        view.setOnClickListener {
            val calendar = Calendar.getInstance()
            TimePickerDialog(activity, { _, hour, minute ->
                val timeStr = "%02d:%02d".format(hour, minute)
                view.setText(timeStr)
                if (rxReg > 0) {
                    TitanBus.txString(rxReg, rxSlot, timeStr)
                }
            }, calendar.get(Calendar.HOUR_OF_DAY),
               calendar.get(Calendar.MINUTE),
               true).show()
        }
        
        if (rxReg > 0) {
            TitanBus.rxStringSticky(rxReg, rxSlot) { timeStr ->
                view.post { view.setText(timeStr) }
            }
        }
    }

    /**
     * CheckBox binding
     */
    fun bindCheckBox(view: CheckBox, meta: ComponentMeta?, header: ComponentHeader24) {
        bindToggleControl(
            view = view,
            meta = meta,
            header = header,
            valueMapper = { if (it) 1 else 0 }
        )
        
        if (meta != null && meta.text.isNotEmpty()) {
            view.text = meta.text
        }
    }

    /**
     * RadioButton binding
     */
    fun bindRadioButton(view: RadioButton, meta: ComponentMeta?, header: ComponentHeader24) {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0
        
        if (rxReg > 0) {
            view.setOnCheckedChangeListener { _, isChecked ->
                if (isChecked) {
                    val radioValue = meta?.targetVal ?: 1
                    TitanBus.tx(rxReg, rxSlot, radioValue)
                }
            }
            
            TitanBus.rxSticky(rxReg, rxSlot) { value ->
                view.post {
                    val radioValue = meta?.targetVal ?: 1
                    view.isChecked = (value == radioValue)
                }
            }
        }
        
        if (meta != null && meta.text.isNotEmpty()) {
            view.text = meta.text
        }
    }

    /**
     * Switch binding
     */
    fun bindSwitch(view: SwitchCompat, meta: ComponentMeta?, header: ComponentHeader24) {
        bindToggleControl(
            view = view,
            meta = meta,
            header = header,
            valueMapper = { if (it) 1 else 0 }
        )
        
        if (meta != null && meta.text.isNotEmpty()) {
            view.text = meta.text
        }
    }

    /**
     * SeekBar (slider) binding
     */
    fun bindSeekBar(view: SeekBar, meta: ComponentMeta?, header: ComponentHeader24) {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0
        
        // Set min/max from metadata if available
        val maxV = meta?.targetVal ?: -1
        view.max = if (maxV > 0) maxV else 255
        
        if (rxReg > 0) {
            view.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                    if (fromUser) {
                        TitanBus.tx(rxReg, rxSlot, progress)
                    }
                }
                override fun onStartTrackingTouch(seekBar: SeekBar?) {}
                override fun onStopTrackingTouch(seekBar: SeekBar?) {}
            })
            
            TitanBus.rxSticky(rxReg, rxSlot) { value ->
                view.post {
                    if (view.progress != value) {
                        view.progress = value
                    }
                }
            }
        }
    }

    /**
     * Color picker button binding
     */
    fun bindColorPicker(view: Button, meta: ComponentMeta?, header: ComponentHeader24) {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0
        var selectedColor = Color.rgb(59, 130, 246) // Default blue
        
        view.setOnClickListener {
            val colors = arrayOf(
                Color.RED, Color.GREEN, Color.BLUE, Color.YELLOW,
                Color.CYAN, Color.MAGENTA, Color.WHITE, Color.BLACK
            )
            val colorNames = arrayOf("Red", "Green", "Blue", "Yellow", "Cyan", "Magenta", "White", "Black")
            
            AlertDialog.Builder(activity)
                .setTitle("Pick a Color")
                .setItems(colorNames) { _, which ->
                    selectedColor = colors[which]
                    view.setBackgroundColor(selectedColor)
                    if (rxReg > 0) {
                        TitanBus.tx(rxReg, rxSlot, selectedColor)
                    }
                }
                .show()
        }
        
        if (rxReg > 0) {
            TitanBus.rxSticky(rxReg, rxSlot) { colorInt ->
                view.post {
                    selectedColor = colorInt
                    view.setBackgroundColor(selectedColor)
                }
            }
        }
    }

    /**
     * Generic toggle control binding (CheckBox, Switch)
     */
    private fun <T : CompoundButton> bindToggleControl(
        view: T,
        meta: ComponentMeta?,
        header: ComponentHeader24,
        valueMapper: (Boolean) -> Int
    ) {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0
        
        if (rxReg > 0) {
            var isProgrammatic = false
            view.setOnCheckedChangeListener { _, isChecked ->
                if (!isProgrammatic) {
                    TitanBus.tx(rxReg, rxSlot, valueMapper(isChecked))
                }
            }
            
            TitanBus.rxSticky(rxReg, rxSlot) { value ->
                view.post {
                    val shouldCheck = value != 0
                    if (view.isChecked != shouldCheck) {
                        isProgrammatic = true
                        view.isChecked = shouldCheck
                        isProgrammatic = false
                    }
                }
            }
        }
    }

    /**
     * Bind Spinner (dropdown/select) control
     */
    fun bindSpinner(view: Spinner, options: List<String>, meta: ComponentMeta, header: ComponentHeader24) {
        val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta.targetSlot
        
        // Create themed adapter so selected option text stays readable on Dark/Everest & Light themes
        val density = activity.resources.displayMetrics.density
        val adapter = object : ArrayAdapter<String>(activity, android.R.layout.simple_spinner_item, options) {
            override fun getView(position: Int, convertView: android.view.View?, parent: android.view.ViewGroup): android.view.View {
                val v = super.getView(position, convertView, parent)
                if (v is TextView) {
                    v.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (meta.fontSizeSp > 0) meta.fontSizeSp.toFloat() else 14f)
                    v.setTextColor(org.danphe.nativepro.layout.DolphinThemeEngine.current().primaryText)
                    v.setPadding((10 * density).toInt(), (8 * density).toInt(), (10 * density).toInt(), (8 * density).toInt())
                    org.danphe.nativepro.layout.DolphinThemeEngine.registerReadableText(v)
                }
                return v
            }
        }
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        view.adapter = adapter
        if (view.background == null || view.paddingLeft == 0) {
            val bg = android.graphics.drawable.GradientDrawable().apply {
                shape = android.graphics.drawable.GradientDrawable.RECTANGLE
                cornerRadius = 10f * density
                setColor(Color.rgb(30, 41, 59))
                setStroke((1 * density).toInt().coerceAtLeast(1), Color.rgb(71, 85, 105))
            }
            view.background = bg
            org.danphe.nativepro.layout.DolphinThemeEngine.registerNeutralSurface(
                view = view,
                drawable = bg,
                origBgColor = Color.rgb(30, 41, 59),
                isDeepShade = true,
                borderWidthPx = (1 * density).toInt().coerceAtLeast(1),
                origBorderColor = Color.rgb(71, 85, 105)
            )
            view.setPadding((8 * density).toInt(), (4 * density).toInt(), (8 * density).toInt(), (4 * density).toInt())
        }
        
        if (rxReg > 0) {
            formSlotsByReg.getOrPut(rxReg) { mutableSetOf() }.add(rxSlot)
            var isProgrammatic = false
            
            // Send selected item on change
            view.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, v: android.view.View?, position: Int, id: Long) {
                    if (!isProgrammatic) {
                        TitanBus.txString(rxReg, rxSlot, options[position])
                    }
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
            
            // Receive selected item from register
            TitanBus.rxStringSticky(rxReg, rxSlot) { str ->
                view.post {
                    isProgrammatic = true
                    val index = options.indexOf(str)
                    if (index >= 0) {
                        view.setSelection(index)
                    }
                    isProgrammatic = false
                }
            }
        }
    }

    /**
     * Apply typography styles to TextView
     */
    private fun applyTypography(view: TextView, meta: ComponentMeta) {
        if (meta.textColorId > 0) {
            // Would need viewFactory access - skip for now or pass as parameter
        }
        if (meta.fontWeight > 0) {
            view.typeface = Typeface.DEFAULT_BOLD
        }
        if (meta.textAlign == 1) {
            view.gravity = Gravity.CENTER
        } else if (meta.textAlign == 2) {
            view.gravity = Gravity.END
        }
        if (meta.fontSizeSp > 0) {
            view.setTextSize(TypedValue.COMPLEX_UNIT_SP, meta.fontSizeSp.toFloat())
        }
    }

    /**
     * Get all form slots for a register (for validation)
     */
    fun getFormSlots(reg: Int): Set<Int>? {
        return formSlotsByReg[reg]
    }
}
