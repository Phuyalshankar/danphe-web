package org.danphe.nativepro.ui

import android.text.Editable
import android.text.InputFilter
import android.text.TextWatcher
import android.widget.EditText
import org.danphe.nativepro.layout.ComponentMeta

/**
 * InputValidator.kt
 * Danphe-Native Pro — Phase C Form Validation Parity
 *
 * Parses `validate:required,min=N,max=M` from meta.action and applies
 * Android InputFilter.LengthFilter + live error feedback on EditText.
 */
object InputValidator {
    private const val PREFIX = "validate:"

    fun attach(editText: EditText, meta: ComponentMeta?) {
        val action = meta?.action ?: return
        if (!action.startsWith(PREFIX)) return
        val rules = action.substring(PREFIX.length).split(',').map { it.trim() }
        var required = false
        var minLen = 0
        var maxLen = 0
        for (r in rules) {
            when {
                r == "required" -> required = true
                r.startsWith("min=") -> minLen = r.substring(4).toIntOrNull() ?: 0
                r.startsWith("max=") -> maxLen = r.substring(4).toIntOrNull() ?: 0
            }
        }
        if (maxLen > 0) {
            editText.filters = arrayOf(InputFilter.LengthFilter(maxLen))
        }
        if (required || minLen > 0) {
            editText.addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    val len = s?.length ?: 0
                    editText.error = when {
                        required && len == 0 -> "Required"
                        minLen > 0 && len < minLen -> "Min $minLen chars"
                        else -> null
                    }
                }
            })
        }
    }
}
