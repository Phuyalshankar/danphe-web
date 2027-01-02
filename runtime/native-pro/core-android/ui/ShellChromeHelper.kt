package org.danphe.nativepro.ui

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.IntentDriver
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.drivers.TitanCppDiskBridge
import org.danphe.nativepro.layout.TitanListAdapter
import org.danphe.nativepro.layout.TitanMetaLoader

/**
 * ShellChromeHelper.kt
 * Non-overlapping framework shell chrome utilities:
 * - Docks drawer/dolp utility bar outside scroll viewport
 * - Wraps wide scrollable tab strips cleanly without mid-border clipping
 * - Houses stateless scroll/log/media/CRUD delegation helpers to keep MainActivity concise
 */
object ShellChromeHelper {

    fun dockUtilityBar(activity: Activity, shellContainer: LinearLayout, insertBeforeTabBar: View, dpFn: (Int) -> Int): LinearLayout {
        val utilityBar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(org.danphe.nativepro.layout.DolphinThemeEngine.current().chromeBarBg)
            val padH = dpFn(10)
            val padV = dpFn(4)
            setPadding(padH, padV, padH, padV)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        org.danphe.nativepro.layout.DolphinThemeEngine.registerChromeListener(utilityBar) {
            val pal = org.danphe.nativepro.layout.DolphinThemeEngine.current()
            utilityBar.setBackgroundColor(pal.chromeBarBg)
            val menu = utilityBar.findViewWithTag<TextView>("danphe_menu_drawer_pill")
            if (menu != null) {
                menu.setTextColor(pal.primaryText)
                (menu.background as? android.graphics.drawable.GradientDrawable)?.apply {
                    setColor(if (pal.isLight) Color.rgb(241, 245, 249) else Color.rgb(15, 23, 42))
                }
            }
            val dolp = utilityBar.findViewWithTag<TextView>("danphe_dolp_pill")
            if (dolp != null) {
                dolp.setTextColor(pal.accent)
                (dolp.background as? android.graphics.drawable.GradientDrawable)?.apply {
                    setColor(if (pal.isLight) Color.rgb(241, 245, 249) else Color.rgb(15, 23, 42))
                }
            }
        }
        val sisoBar = View(activity).apply {
            tag = "danphe_siso_progress_bar"
            setBackgroundColor(Color.rgb(56, 189, 248))
            alpha = 0f
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dpFn(2).coerceAtLeast(2)
            )
        }
        val tabIdx = shellContainer.indexOfChild(insertBeforeTabBar)
        if (tabIdx >= 0) {
            shellContainer.addView(sisoBar, tabIdx)
            shellContainer.addView(utilityBar, tabIdx + 1)
        } else {
            shellContainer.addView(sisoBar)
            shellContainer.addView(utilityBar)
        }
        var clearToken = 0
        val statusSub = TitanBus.rx(RegSymbols.GATEWAY_INBOUND_STATUS, 0) { code ->
            utilityBar.post {
                val dolp = utilityBar.findViewWithTag<TextView>("danphe_dolp_pill")
                val pal = org.danphe.nativepro.layout.DolphinThemeEngine.current()
                when {
                    code == 1 || code == 3 -> {
                        clearToken++
                        sisoBar.animate().cancel()
                        sisoBar.setBackgroundColor(Color.rgb(56, 189, 248))
                        sisoBar.alpha = 1f
                        (dolp?.background as? android.graphics.drawable.GradientDrawable)?.setStroke(dpFn(1).coerceAtLeast(1), Color.rgb(56, 189, 248))
                    }
                    code in 200..299 -> {
                        val tok = ++clearToken
                        sisoBar.setBackgroundColor(Color.rgb(74, 222, 128))
                        sisoBar.alpha = 1f
                        (dolp?.background as? android.graphics.drawable.GradientDrawable)?.setStroke(dpFn(1).coerceAtLeast(1), Color.rgb(74, 222, 128))
                        sisoBar.postDelayed({
                            if (clearToken == tok) {
                                sisoBar.animate().alpha(0f).setDuration(250).start()
                                (dolp?.background as? android.graphics.drawable.GradientDrawable)?.setStroke(dpFn(1).coerceAtLeast(1), pal.accent)
                            }
                        }, 550)
                    }
                    code >= 400 -> {
                        val tok = ++clearToken
                        sisoBar.setBackgroundColor(Color.rgb(255, 71, 87))
                        sisoBar.alpha = 1f
                        (dolp?.background as? android.graphics.drawable.GradientDrawable)?.setStroke(dpFn(1).coerceAtLeast(1), Color.rgb(255, 71, 87))
                        sisoBar.postDelayed({
                            if (clearToken == tok) {
                                sisoBar.animate().alpha(0f).setDuration(250).start()
                                (dolp?.background as? android.graphics.drawable.GradientDrawable)?.setStroke(dpFn(1).coerceAtLeast(1), pal.accent)
                            }
                        }, 1100)
                    }
                }
            }
        }
        utilityBar.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {}
            override fun onViewDetachedFromWindow(v: View) { statusSub.unsubscribe() }
        })
        return utilityBar
    }

    fun attachUtilityPills(activity: Activity, utilityBar: LinearLayout, dpFn: (Int) -> Int) {
        val overlayRoot = activity.findViewById<ViewGroup>(android.R.id.content)
        val menuPill = overlayRoot?.findViewWithTag<View>("danphe_menu_drawer_pill")
        val dolpPill = overlayRoot?.findViewWithTag<View>("danphe_dolp_pill")
        if (menuPill == null && dolpPill == null) {
            utilityBar.visibility = View.GONE
            return
        }
        (menuPill?.parent as? ViewGroup)?.removeView(menuPill)
        (dolpPill?.parent as? ViewGroup)?.removeView(dolpPill)
        if (menuPill != null) {
            (menuPill as? TextView)?.apply {
                minHeight = 0
                setPadding(dpFn(10), dpFn(4), dpFn(10), dpFn(4))
            }
            utilityBar.addView(menuPill, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ))
        }
        utilityBar.addView(android.widget.Space(activity).apply {
            layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
        })
        if (dolpPill != null) {
            utilityBar.addView(dolpPill, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ))
        }
        org.danphe.nativepro.layout.DolphinThemeEngine.registerChromeListener(utilityBar) {
            val pal = org.danphe.nativepro.layout.DolphinThemeEngine.current()
            utilityBar.setBackgroundColor(pal.chromeBarBg)
            (menuPill as? TextView)?.apply {
                setTextColor(pal.primaryText)
                (background as? android.graphics.drawable.GradientDrawable)?.setColor(
                    if (pal.isLight) Color.rgb(241, 245, 249) else Color.rgb(15, 23, 42)
                )
            }
            (dolpPill as? TextView)?.apply {
                setTextColor(pal.accent)
                (background as? android.graphics.drawable.GradientDrawable)?.setColor(
                    if (pal.isLight) Color.rgb(241, 245, 249) else Color.rgb(15, 23, 42)
                )
            }
        }
    }

    fun wrapScrollableTabBar(context: Context, view: View, slotLp: LinearLayout.LayoutParams): HorizontalScrollView {
        val hsv = HorizontalScrollView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(slotLp.leftMargin, slotLp.topMargin, slotLp.rightMargin, slotLp.bottomMargin)
            }
            isHorizontalScrollBarEnabled = false
            isFillViewport = true
            if (view.background != null) {
                background = view.background
                view.background = null
                clipToOutline = true
            }
            setPadding(view.paddingLeft, view.paddingTop, view.paddingRight, view.paddingBottom)
            clipToPadding = true
            view.setPadding(0, 0, 0, 0)
        }
        view.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
        hsv.addView(view)
        return hsv
    }

    fun isRightRailConfigEnabled(context: Context, dolpBytes: ByteArray? = null): Boolean {
        if (dolpBytes != null && dolpBytes.size >= 24 &&
            dolpBytes[0] == 'D'.code.toByte() && dolpBytes[1] == 'O'.code.toByte() &&
            dolpBytes[2] == 'L'.code.toByte() && dolpBytes[3] == 'P'.code.toByte()
        ) {
            val flags = (dolpBytes[6].toInt() and 0xFF) or ((dolpBytes[7].toInt() and 0xFF) shl 8)
            if ((flags and 0x0001) != 0) return false
        }
        try {
            val railTxt = context.assets.open("right_rail.txt").bufferedReader().use { it.readText().trim().lowercase() }
            if (railTxt == "0" || railTxt == "false" || railTxt == "off") return false
        } catch (_: Throwable) {}
        return true
    }

    fun postDevLog(context: Context, msg: String) {
        Thread {
            try {
                val host = org.danphe.nativepro.bus.TitanNetworkUtils.getHostIps(context).firstOrNull() ?: ""
                val httpPort = org.danphe.nativepro.bus.TitanNetworkUtils.getHttpPort(context)
                if (host.isNotEmpty()) {
                    val conn = java.net.URL("http://$host:$httpPort/log").openConnection() as java.net.HttpURLConnection
                    conn.requestMethod = "POST"
                    conn.connectTimeout = 1000
                    conn.readTimeout = 1000
                    conn.doOutput = true
                    conn.outputStream.use { it.write(msg.toByteArray()) }
                    conn.responseCode
                    conn.disconnect()
                }
            } catch (_: Throwable) {}
        }.start()
    }

    fun reportLastExitReason(context: Context) {
        if (android.os.Build.VERSION.SDK_INT < 30) return
        Thread {
            try {
                val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager ?: return@Thread
                val list = am.getHistoricalProcessExitReasons(context.packageName, 0, 3)
                if (list.isEmpty()) return@Thread
                val top = list[0]
                val trace = try {
                    val full = top.traceInputStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    val mIdx = full.indexOf("\"main\" prio=")
                    val atIdx = if (mIdx >= 0) full.indexOf("  at ", mIdx) else -1
                    when {
                        atIdx >= 0 -> full.substring(atIdx).take(1400)
                        mIdx >= 0 -> full.substring(mIdx).take(1400)
                        else -> full.take(1400)
                    }
                } catch (_: Exception) { "" }
                postDevLog(
                    context,
                    "PREV_EXIT reason=${top.reason} status=${top.status} desc=${top.description} pssMB=${top.pss / 1024}\n$trace"
                )
            } catch (_: Exception) {}
        }.start()
    }

    fun setupScrollTelemetry(scrollView: ScrollView, rootContainer: LinearLayout) {
        val density = scrollView.resources.displayMetrics.density.coerceAtLeast(1f)
        var lastScrollProgressPct = 0
        scrollView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            val contentH = rootContainer.height
            val viewportH = scrollView.height
            val maxY = (contentH - viewportH).coerceAtLeast(1)
            val progressPct = ((scrollY.toFloat() / maxY.toFloat()) * 1000f).toInt().coerceIn(0, 1000)
            lastScrollProgressPct = progressPct
            TitanBus.tx(RegSymbols.REG_SCROLL_Y_DP, 0, (scrollY / density).toInt())
            TitanBus.tx(RegSymbols.REG_SCROLL_MAX_Y_DP, 0, (maxY / density).toInt())
            TitanBus.tx(RegSymbols.REG_SCROLL_VIEWPORT_H_DP, 0, (viewportH / density).toInt())
            TitanBus.tx(RegSymbols.REG_SCROLL_PROGRESS_PCT, 0, progressPct)
        }
        TitanBus.rx(RegSymbols.REG_SCROLL_CMD_AUTO, 0) { cmd ->
            scrollView.post {
                when (cmd) {
                    1 -> scrollView.smoothScrollTo(0, 0)
                    2 -> scrollView.fullScroll(View.FOCUS_DOWN)
                    4 -> if (lastScrollProgressPct >= 950) scrollView.fullScroll(View.FOCUS_DOWN)
                }
            }
        }
    }

    fun handleCardCrudAction(
        context: Context,
        action: String,
        cardViewsByReg: Map<Int, ViewGroup>,
        formSlotsByReg: Map<Int, MutableSet<Int>>
    ) {
        val baseAction = action.substringBefore('|')
        val parts = baseAction.split(':')
        if (parts.size < 3) return
        val op = parts[1].lowercase()
        val reg = parts[2].toIntOrNull() ?: return
        if (!BulkSelectionManager.isAuthorizedForAction(action)) {
            if (op == "save" || op == "create" || op == "update" || op == "add" || op == "delete" || op == "camera" || op == "gallery") {
                Toast.makeText(context, "Owner Mode ON गर्नुहोस् (CRUD unlock)", Toast.LENGTH_SHORT).show()
            }
            return
        }
        when (op) {
            "flip" -> TitanBus.tx(reg, 44, RegSymbols.TARGET_FLIP)
            "editable" -> TitanListAdapter.toggleStaticEditable(cardViewsByReg[reg])
            "camera", "gallery" -> {
                TitanListAdapter.onPendingMedia = { path ->
                    TitanBus.txKey(reg, "url", path)
                    TitanCppDiskBridge.nativePutKV("$reg:url", path, reg, 0, 0)
                }
                if (op == "camera") TitanBus.tx(RegSymbols.INTENT_MEDIA_PICKER, 1, 1)
                else TitanBus.txString(RegSymbols.INTENT_MEDIA_PICKER, 3, "image/*")
            }
            "add" -> {
                if (!TitanListAdapter.appendDefaultRow(reg)) {
                    TitanMetaLoader.handleFormDbAction(context, "db:save", reg, formSlotsByReg)
                    TitanListAdapter.showFront(cardViewsByReg[reg])
                }
            }
            "save", "create", "update" -> {
                TitanMetaLoader.handleFormDbAction(context, "db:save", reg, formSlotsByReg)
                TitanListAdapter.showFront(cardViewsByReg[reg])
            }
            "mirror", "read" -> TitanMetaLoader.handleFormDbAction(context, "db:get", reg, formSlotsByReg)
            "delete" -> {
                val doDelete = {
                    TitanMetaLoader.handleFormDbAction(context, "db:delete", reg, formSlotsByReg)
                    if (TitanCppDiskBridge.isAvailable()) {
                        if (TitanCppDiskBridge.nativeGetRowCount(reg) > 0) TitanCppDiskBridge.nativeClearRows(reg)
                        TitanCppDiskBridge.nativeDeleteKV("reg_$reg")
                    }
                    TitanBus.tx(reg, 44, RegSymbols.TARGET_DELETE)
                    cardViewsByReg[reg]?.let { card ->
                        TitanListAdapter.resetToFront(card)
                        card.visibility = View.GONE
                    }
                }
                if (context is android.app.Activity && !context.isFinishing && !context.isDestroyed) {
                    android.app.AlertDialog.Builder(context)
                        .setTitle("Confirm Delete")
                        .setMessage("Delete this item?")
                        .setPositiveButton("Delete") { _, _ -> doDelete() }
                        .setNegativeButton("Cancel", null)
                        .show()
                } else {
                    doDelete()
                }
            }
        }
    }

    fun balanceJustifyBetweenRow(fv: LinearLayout, gravityCode: Int, availWidthPx: Int) {
        if (fv.childCount < 2) return
        val nonSpacers = ArrayList<View>(fv.childCount)
        for (i in 0 until fv.childCount) {
            val c = fv.getChildAt(i)
            if (c !is android.widget.Space) nonSpacers.add(c)
        }
        val anyWeighted = nonSpacers.any { (it.layoutParams as? LinearLayout.LayoutParams)?.weight ?: 0f > 0f }
        if (!anyWeighted && nonSpacers.size == 2 && (gravityCode == 6 || gravityCode == 9)) {
            val c0 = nonSpacers[0]
            val c1 = nonSpacers[1]
            val unspec = View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
            c0.measure(unspec, unspec)
            c1.measure(unspec, unspec)
            val w0 = c0.measuredWidth
            val w1 = c1.measuredWidth
            val budget = (availWidthPx * 0.58f).toInt()
            if (w0 + w1 > budget) {
                val lp0 = (c0.layoutParams as? LinearLayout.LayoutParams)
                    ?: LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                val lp1 = (c1.layoutParams as? LinearLayout.LayoutParams)
                    ?: LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                if (w0 >= w1) {
                    lp0.width = 0
                    lp0.weight = 1f
                    c0.layoutParams = lp0
                    lp1.leftMargin = Math.max(lp1.leftMargin, (fv.resources.displayMetrics.density * 8).toInt())
                    c1.layoutParams = lp1
                } else {
                    lp1.width = 0
                    lp1.weight = 1f
                    lp1.leftMargin = Math.max(lp1.leftMargin, (fv.resources.displayMetrics.density * 8).toInt())
                    c1.layoutParams = lp1
                    if (c1 is TextView) c1.gravity = Gravity.END
                }
                return
            }
        }
        if (gravityCode == 6 || gravityCode == 9) {
            for (sIdx in fv.childCount - 1 downTo 1) {
                val spacer = android.widget.Space(fv.context).apply {
                    layoutParams = LinearLayout.LayoutParams(0, 0, 1f)
                }
                fv.addView(spacer, sIdx)
            }
        } else if (!anyWeighted) {
            for (sIdx in fv.childCount downTo 0) {
                val spacer = android.widget.Space(fv.context).apply {
                    layoutParams = LinearLayout.LayoutParams(0, 0, 1f)
                }
                fv.addView(spacer, sIdx)
            }
        }
    }

    fun closeTopOverlayIfOpen(): Boolean {
        if (NativeLeftDrawer.isOpen) { NativeLeftDrawer.close(); return true }
        if (NativeRightRail.isOpen) { NativeRightRail.close(); return true }
        if (NativeTopRail.isOpen) { NativeTopRail.close(); return true }
        if (NativeBottomSheet.isOpen) { NativeBottomSheet.close(); return true }
        return false
    }

    fun handlePickedMedia(activity: Activity, requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        if (resultCode != Activity.RESULT_OK || data == null) return
        try {
            if (requestCode == IntentDriver.REQ_FILE_PICKER_ZERO_COPY) {
                val uris = ArrayList<android.net.Uri>()
                val clip = data.clipData
                if (clip != null && clip.itemCount > 0) {
                    for (i in 0 until clip.itemCount) clip.getItemAt(i)?.uri?.let { uris.add(it) }
                } else if (data.data != null) {
                    uris.add(data.data!!)
                }
                if (uris.isNotEmpty()) {
                    val sb = StringBuilder()
                    for (u in uris) {
                        try { activity.contentResolver.takePersistableUriPermission(u, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Throwable) {}
                        if (sb.isNotEmpty()) sb.append('\n')
                        sb.append(u.toString())
                    }
                    TitanBus.onReceiveString(RegSymbols.INTENT_MEDIA_PICKER, 9, sb.toString())
                }
                return
            }
            val outDir = java.io.File(activity.filesDir, "picked").apply { if (!exists()) mkdirs() }
            if (requestCode == IntentDriver.REQ_FILE_PICKER && data.data != null) {
                val uri = data.data!!
                val outFile = java.io.File(outDir, "pick_${System.currentTimeMillis()}")
                activity.contentResolver.openInputStream(uri)?.use { inp ->
                    outFile.outputStream().use { out -> inp.copyTo(out) }
                }
                TitanBus.txString(RegSymbols.INTENT_MEDIA_PICKER, 4, outFile.absolutePath)
                TitanBus.tx(RegSymbols.INTENT_MEDIA_PICKER, 2, 1)
            } else if (requestCode == IntentDriver.REQ_CAMERA_CAPTURE) {
                @Suppress("DEPRECATION")
                val bmp = data.extras?.get("data") as? android.graphics.Bitmap
                if (bmp != null) {
                    val outFile = java.io.File(outDir, "cam_${System.currentTimeMillis()}.jpg")
                    outFile.outputStream().use { out -> bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, out) }
                    TitanBus.txString(RegSymbols.INTENT_MEDIA_PICKER, 4, outFile.absolutePath)
                    TitanBus.tx(RegSymbols.INTENT_MEDIA_PICKER, 2, 1)
                }
            }
        } catch (_: Throwable) {}
    }
}
