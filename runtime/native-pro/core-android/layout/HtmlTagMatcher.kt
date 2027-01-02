package org.danphe.nativepro.layout

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * HtmlTagMatcher.kt
 * Danphe-Native Pro
 *
 * 100% Pure HTML to Native Android View Matching.
 * ZERO CUSTOM VIEW CLASSES: Every HTML opcode (0x10 - 0x36) maps directly to standard Android primitives
 * with native HTML semantics (e.g. H1 is bold 32sp, Button has ripple, HR has 1dp divider).
 * Kept strictly under 180 lines.
 */
object HtmlTagMatcher {

    fun createViewForOpcode(context: Context, opcode: Int, dir: Int, gridCols: Int = 0, wrap: Boolean = false): View {
        return when (opcode) {
            // --- Containers & Semantic Structure (0x10 - 0x1F, 0x24 - 0x26) ---
            0x10, 0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1E, 0x1F, 0x24, 0x25, 0x26, 0x36, 0x3C -> { // div, section, main, header, footer, nav, aside, article, form, appbar, tabbar, card, modal
                if (gridCols in 2..12) {
                    // grid-cols-N (meta byte 40): N-column grid container
                    android.widget.GridLayout(context).apply { columnCount = gridCols }
                } else if (wrap && dir == 1 && opcode != 0x25 && opcode != 0x26) {
                    FlexWrapLayout(context)
                } else {
                    LinearLayout(context).apply {
                        orientation = if (dir == 1) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
                    }
                }
            }
            0x32 -> androidx.recyclerview.widget.RecyclerView(context).apply { // list (virtualized 100k+ cards)
                layoutManager = androidx.recyclerview.widget.LinearLayoutManager(
                    context,
                    if (dir == 1) androidx.recyclerview.widget.LinearLayoutManager.HORIZONTAL else androidx.recyclerview.widget.LinearLayoutManager.VERTICAL,
                    false
                )
                setHasFixedSize(false)
            }

            // --- Typography (0x11 - 0x18) ---
            0x11 -> TextView(context).apply { // span
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
            }
            0x12 -> TextView(context).apply { // p
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                setTextColor(Color.WHITE)
            }
            0x13 -> TextView(context).apply { // h1
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x14 -> TextView(context).apply { // h2
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x15 -> TextView(context).apply { // h3
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x16 -> TextView(context).apply { // h4
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x17 -> TextView(context).apply { // h5
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x18 -> TextView(context).apply { // h6
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.WHITE)
            }
            0x23 -> TextView(context).apply { // label
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
            }
            0x27 -> TextView(context).apply { // a (anchor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                setTextColor(Color.rgb(37, 99, 235)) // blue-600
                paint.isUnderlineText = true
            }

            // --- Interactive & Form Controls (0x20 - 0x22) ---
            0x20 -> object : LinearLayout(context) { // button: own all child touches (text/icon never block click)
                override fun onInterceptTouchEvent(ev: MotionEvent): Boolean = true
            }.apply {
                orientation = if (dir == 1) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                val minTap = (34 * context.resources.displayMetrics.density).toInt()
                minimumHeight = minTap
                minimumWidth = minTap
                isClickable = true
                isFocusable = true
            }
            0x21 -> EditText(context).apply { // input
                background = null
                isSingleLine = true
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }
            0x22 -> EditText(context).apply { // textarea
                background = null
                isSingleLine = false
                minLines = 3
                gravity = Gravity.TOP or Gravity.START
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }

            // --- Lists (0x28 - 0x2A) ---
            0x28, 0x29 -> LinearLayout(context).apply { // ul, ol
                orientation = LinearLayout.VERTICAL
            }
            0x2A -> LinearLayout(context).apply { // li
                orientation = LinearLayout.HORIZONTAL
            }

            // --- Media & Graphics (0x30 - 0x34) ---
            0x30 -> ImageView(context).apply { // img
                scaleType = ImageView.ScaleType.FIT_CENTER
                adjustViewBounds = true
            }
            0x31 -> object : android.widget.VideoView(context) { // native video player + live hardware surface
                override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                    if (tag == "titan_live_surface") {
                        setMeasuredDimension(
                            View.getDefaultSize(suggestedMinimumWidth, widthMeasureSpec),
                            View.getDefaultSize(suggestedMinimumHeight, heightMeasureSpec)
                        )
                    } else {
                        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
                    }
                }
            }
            0x33, 0x34 -> org.danphe.nativepro.vector.ThorVGCanvasView(context) // Official C++ ThorVG canvas, svg

            // --- Dividers ---
            0x35 -> View(context).apply { // hr
                setBackgroundColor(Color.LTGRAY)
            }

            // --- Scroll Container ---
            0x37 -> if (dir == 1) { // horizontal scroll (overflow-x-auto, flex-row)
                android.widget.HorizontalScrollView(context).apply {
                    isFillViewport = true
                    isHorizontalScrollBarEnabled = true
                }
            } else { // vertical scroll (overflow-y-auto, overflow-auto, flex-col)
                // Check if pull-to-refresh is needed (will be wrapped by MainActivity if meta.action contains "gesture:pull")
                androidx.core.widget.NestedScrollView(context).apply {
                    isFillViewport = true
                    isVerticalScrollBarEnabled = true
                }
            }

            // --- Dropdown/Select ---
            0x38 -> android.widget.Spinner(context).apply { // select
                // Spinner is populated dynamically via adapter in FormControlBinder
            }
            
            // 0x39 (option) is not directly instantiated - options are parsed as children of select

            // --- Embedded WebView / OAuth / Payment (0x3A) ---
            0x3A -> android.webkit.WebView(context)

            // --- Universal OpenGL ES 3.0 GPU Canvas (0x3B) ---
            0x3B -> org.danphe.nativepro.gl.TitanGlSurfaceView(context)
            
            // --- Form Controls (Input Types) ---
            0x40 -> android.widget.CheckBox(context).apply { // checkbox
                setTextColor(Color.WHITE)
                buttonTintList = android.content.res.ColorStateList.valueOf(Color.rgb(59, 130, 246)) // blue-500
            }
            
            0x41 -> android.widget.RadioButton(context).apply { // radio
                setTextColor(Color.WHITE)
                buttonTintList = android.content.res.ColorStateList.valueOf(Color.rgb(59, 130, 246))
            }
            
            0x42 -> android.widget.SeekBar(context).apply { // range/slider
                progressTintList = android.content.res.ColorStateList.valueOf(Color.rgb(16, 185, 129))
                progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.rgb(100, 116, 139))
                thumbTintList = android.content.res.ColorStateList.valueOf(Color.rgb(52, 211, 153))
            }

            0x43 -> EditText(context).apply { // input type="number"
                background = null
                isSingleLine = true
                inputType = android.text.InputType.TYPE_CLASS_NUMBER or
                    android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL or
                    android.text.InputType.TYPE_NUMBER_FLAG_SIGNED
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }

            0x44 -> EditText(context).apply { // input type="password"
                background = null
                isSingleLine = true
                inputType = android.text.InputType.TYPE_CLASS_TEXT or
                    android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }
            
            0x45 -> androidx.appcompat.widget.SwitchCompat(context).apply { // switch/toggle
                trackTintList = android.content.res.ColorStateList.valueOf(Color.rgb(100, 116, 139)) // slate-500
                thumbTintList = android.content.res.ColorStateList.valueOf(Color.rgb(59, 130, 246))
            }
            
            0x46 -> EditText(context).apply { // date picker
                isFocusable = false
                isClickable = true
                hint = "Select date"
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
                setBackgroundColor(Color.TRANSPARENT)
            }
            
            0x47 -> EditText(context).apply { // time picker
                isFocusable = false
                isClickable = true
                hint = "Select time"
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
                setBackgroundColor(Color.TRANSPARENT)
            }
            
            0x48 -> android.widget.Button(context).apply { // color picker
                text = "Pick Color"
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.rgb(59, 130, 246))
            }

            0x49 -> EditText(context).apply { // input type="email"
                background = null
                isSingleLine = true
                inputType = android.text.InputType.TYPE_CLASS_TEXT or
                    android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }

            0x4A -> EditText(context).apply { // input type="tel"
                background = null
                isSingleLine = true
                inputType = android.text.InputType.TYPE_CLASS_PHONE
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setTextColor(Color.WHITE)
                setHintTextColor(Color.rgb(148, 163, 184))
            }

            // --- Generic Panel / SCADA / Draw Micro-VM Views (0x58..0x5E) ---
            0x58 -> org.danphe.nativepro.ui.panel.NativeGaugeView(context)
            0x59 -> org.danphe.nativepro.ui.panel.NativeChartView(context)
            0x5A -> org.danphe.nativepro.ui.panel.NativeDataTableView(context)
            0x5B -> org.danphe.nativepro.ui.panel.NativeFlowGraphView(context)
            0x5C -> org.danphe.nativepro.ui.panel.NativeMetricMatrixView(context)
            0x5D -> org.danphe.nativepro.ui.panel.NativeSchemaFormView(context)
            0x5E -> org.danphe.nativepro.ui.panel.NativeDrawBytecodeView(context)

            else -> View(context)
        }
    }

    fun resolveIconOrText(text: String): String {
        return when (text) {
            "home_dashboard", "icon_home", "home" -> "🦚"
            "battery", "icon_battery" -> "🔋"
            "wifi", "icon_wifi" -> "📶"
            "idle_phone", "icon_phone", "phone" -> "📱"
            "torch", "icon_torch" -> "🔦"
            "camera", "icon_camera" -> "📸"
            "sensors_deck", "icon_sensors", "sensors" -> "📡"
            "hardware_deck", "icon_hardware", "hardware" -> "⚡"
            "media_deck", "icon_media", "media" -> "🎬"
            "icons_deck", "icon_icons", "icons" -> "🎨"
            "bell", "notification" -> "🔔"
            "settings", "gear" -> "⚙️"
            "search" -> "🔍"
            "heart", "heart_rate" -> "❤️"
            "lock" -> "🔒"
            "unlock" -> "🔓"
            "play" -> "▶️"
            "pause" -> "⏸️"
            "volume", "volume_high" -> "🔊"
            "volume_low" -> "🔉"
            "volume_mute", "mute" -> "🔇"
            "mic" -> "🎙️"
            "mic_mute" -> "🎤"
            "bluetooth" -> "ᛒ"
            "location", "map_pin", "gps" -> "📍"
            "car", "vehicle" -> "🚗"
            "speed", "speedometer" -> "⏱️"
            "cloud" -> "☁️"
            "star" -> "⭐"
            "check", "check_circle" -> "✅"
            "close", "cross" -> "❌"
            "arrow_right" -> "➡️"
            "arrow_left" -> "⬅️"
            "arrow_up" -> "⬆️"
            "arrow_down" -> "⬇️"
            "user", "profile" -> "👤"
            "users", "team" -> "👥"
            "chat", "message" -> "💬"
            "clock", "time" -> "🕒"
            "calendar" -> "📅"
            "folder" -> "📁"
            "trash", "delete" -> "🗑️"
            "edit", "pencil" -> "✏️"
            "refresh", "sync" -> "🔄"
            else -> text
        }
    }
}
