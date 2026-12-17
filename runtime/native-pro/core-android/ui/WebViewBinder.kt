package org.danphe.nativepro.ui

import android.annotation.SuppressLint
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta

/**
 * WebViewBinder.kt
 * Danphe-Native Pro — Register-Driven WebView / OAuth / Payment Bridge (Opcode 0x3A)
 *
 * Binds <webview> / <iframe> views to TitanBus:
 *  - Loads initial URL from meta.text or bound rxReg:rxSlot or REG_WEBVIEW_URL (0x0491:0)
 *  - Handles navigation controls on REG_WEBVIEW_CTRL (0x0490:0):
 *      1=Reload, 2=GoBack, 3=GoForward, 4=Stop, 5=ClearCache
 *  - Emits load state (0x0492:0), progress 0..100 (0x0492:1), page title (0x0491:1),
 *    and OAuth/Payment redirect callback URLs (0x0492:2 + optional meta.targetReg)
 *  - Exposes window.DanpheBus.tx(reg, slot, val) / txString(reg, slot, str) (Zero JSON)
 *
 * STRICTLY ZERO JSON, ZERO REGEX. Strictly under 1000 lines.
 */
object WebViewBinder {
    private const val BANK = "WebViewBinder"

    const val CMD_RELOAD = 1
    const val CMD_GO_BACK = 2
    const val CMD_GO_FORWARD = 3
    const val CMD_STOP = 4
    const val CMD_CLEAR_CACHE = 5

    const val STATE_IDLE = 0
    const val STATE_LOADING = 1
    const val STATE_FINISHED = 2
    const val STATE_ERROR = 3

    private class JsRegisterBridge {
        @JavascriptInterface
        fun tx(reg: Int, slot: Int, value: Int) {
            if (reg > 0) TitanBus.tx(reg, slot, value, BANK)
        }

        @JavascriptInterface
        fun txString(reg: Int, slot: Int, value: String) {
            if (reg > 0) TitanBus.txString(reg, slot, value, BANK)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun bind(view: WebView, meta: ComponentMeta, header: ComponentHeader24) {
        val settings = view.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE

        view.addJavascriptInterface(JsRegisterBridge(), "DanpheBus")

        val urlReg = if (header.regAddress > 0) header.regAddress else RegSymbols.REG_WEBVIEW_URL
        val urlSlot = if (header.regAddress > 0) meta.targetSlot else 0
        val callbackReg = meta.targetReg
        val callbackSlot = meta.targetSlot

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                val lower = url.lowercase()
                val isHttp = lower.startsWith("http://") || lower.startsWith("https://")
                if (!isHttp) {
                    emitCallback(url, callbackReg, callbackSlot)
                    return true
                }
                if (lower.contains("oauth") && (lower.contains("code=") || lower.contains("token="))) {
                    emitCallback(url, callbackReg, callbackSlot)
                }
                return false
            }

            override fun onPageStarted(v: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                TitanBus.tx(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_LOADING, BANK)
                if (!url.isNullOrEmpty()) {
                    TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 0, url, BANK)
                }
            }

            override fun onPageFinished(v: WebView?, url: String?) {
                TitanBus.tx(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_FINISHED, BANK)
                TitanBus.tx(RegSymbols.REG_WEBVIEW_EVENT, 1, 100, BANK)
                if (!url.isNullOrEmpty()) {
                    TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 0, url, BANK)
                }
                val title = v?.title
                if (!title.isNullOrEmpty()) {
                    TitanBus.txString(RegSymbols.REG_WEBVIEW_URL, 1, title, BANK)
                }
            }

            override fun onReceivedError(
                v: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    TitanBus.tx(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_ERROR, BANK)
                    SisoRingTracer.record("WEB_ERR", RegSymbols.REG_WEBVIEW_EVENT, 0, error?.description?.toString() ?: "err", BANK)
                }
            }
        }

        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(v: WebView?, newProgress: Int) {
                TitanBus.tx(RegSymbols.REG_WEBVIEW_EVENT, 1, newProgress.coerceIn(0, 100), BANK)
            }
        }

        // Load initial URL from meta.text if it is an explicit http(s) URL
        val initialText = meta.text.trim()
        if (initialText.startsWith("http://") || initialText.startsWith("https://")) {
            view.loadUrl(initialText)
        }

        // Subscribe to URL changes on component register (or REG_WEBVIEW_URL)
        val loadIfValid: (String) -> Unit = { rawUrl ->
            val clean = rawUrl.trim()
            if (clean.startsWith("http://") || clean.startsWith("https://")) {
                view.post {
                    if (view.url != clean) view.loadUrl(clean)
                }
            }
        }
        TitanBus.rxStringSticky(urlReg, urlSlot, loadIfValid)
        if (urlReg != RegSymbols.REG_WEBVIEW_URL) {
            TitanBus.rxStringTagged(RegSymbols.REG_WEBVIEW_URL, 0, BANK, loadIfValid)
        }

        // Navigation commands on REG_WEBVIEW_CTRL (0x0490:0)
        TitanBus.rxTagged(RegSymbols.REG_WEBVIEW_CTRL, 0, BANK) { cmd ->
            view.post {
                when (cmd) {
                    CMD_RELOAD -> view.reload()
                    CMD_GO_BACK -> if (view.canGoBack()) view.goBack()
                    CMD_GO_FORWARD -> if (view.canGoForward()) view.goForward()
                    CMD_STOP -> view.stopLoading()
                    CMD_CLEAR_CACHE -> view.clearCache(true)
                }
            }
        }
    }

    private fun emitCallback(url: String, callbackReg: Int, callbackSlot: Int) {
        SisoRingTracer.record("WEB_CB", RegSymbols.REG_WEBVIEW_EVENT, 2, url.take(32), BANK)
        TitanBus.txString(RegSymbols.REG_WEBVIEW_EVENT, 2, url, BANK)
        if (callbackReg > 0) {
            TitanBus.txString(callbackReg, callbackSlot, url, BANK)
        }
    }
}
