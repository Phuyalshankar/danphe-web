package org.danphe.nativepro.ui.panel

import android.view.View
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta

/**
 * PanelViewBinder.kt
 * Clean binding & hotpatch teardown bridge for generic 0x58..0x5E panel views.
 */
object PanelViewBinder {

    fun bind(view: View, meta: ComponentMeta?, header: ComponentHeader24, httpDriver: HttpDriver? = null): Boolean {
        val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
        val rxSlot = meta?.targetSlot ?: 0
        val spec = meta?.text ?: ""
        val action = meta?.action ?: ""
        return when (view) {
            is NativeGaugeView -> { view.configure(spec, rxReg, rxSlot, action); true }
            is NativeChartView -> { view.configure(spec, rxReg, rxSlot, action); true }
            is NativeDataTableView -> { view.configure(spec, rxReg, rxSlot, httpDriver); true }
            is NativeFlowGraphView -> { view.configure(spec, rxReg, rxSlot); true }
            is NativeMetricMatrixView -> { view.configure(spec, rxReg, rxSlot); true }
            is NativeSchemaFormView -> { view.configure(spec, rxReg, rxSlot, httpDriver); true }
            is NativeDrawBytecodeView -> { view.configure(spec, rxReg, rxSlot, action); true }
            else -> false
        }
    }

    fun release(view: View?) {
        when (view) {
            is NativeGaugeView -> view.release()
            is NativeChartView -> view.release()
            is NativeDataTableView -> view.release()
            is NativeFlowGraphView -> view.release()
            is NativeMetricMatrixView -> view.release()
            is NativeSchemaFormView -> view.release()
            is NativeDrawBytecodeView -> view.release()
        }
    }
}
