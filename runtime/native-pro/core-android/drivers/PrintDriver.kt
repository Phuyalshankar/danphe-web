package org.danphe.nativepro.drivers

import android.app.Activity
import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference

/**
 * PrintDriver.kt
 * Danphe-Native Pro
 *
 * Generic Android PrintManager / Save-as-PDF A4 Document Printer.
 * Listens on RegSymbols.INTENT_PRINT (0x0184):
 *   - Slot 1: Raw HTML string -> A4 Print / PDF dialog
 *   - Slot 2: HTTP/local URL -> A4 Print / PDF dialog (auto-attaches Bearer token if stored)
 *   - Slot 3: Optional Document Job Name
 *   - Slot 0: Print status (1=STARTED, 0=IDLE, -1=UNAVAILABLE)
 */
class PrintDriver(private val activityProvider: () -> Activity?) {

    @Volatile
    private var currentJobName: String = "Danphe Document"

    @Volatile
    private var activeWebView: WebView? = null

    fun bind() {
        TitanBus.rxString(RegSymbols.INTENT_PRINT, 3) { jobName ->
            if (jobName.isNotBlank()) currentJobName = jobName.trim()
        }
        TitanBus.rxString(RegSymbols.INTENT_PRINT, 1) { htmlStr ->
            if (htmlStr.isNotBlank()) launchPrint(htmlStr = htmlStr, urlStr = null)
        }
        TitanBus.rxString(RegSymbols.INTENT_PRINT, 2) { urlStr ->
            if (urlStr.isNotBlank()) launchPrint(htmlStr = null, urlStr = urlStr.trim())
        }
    }

    private fun resolveAuthToken(): String? {
        val regToken = TitanBus.getLastString(RegSymbols.GATEWAY_CMD, 3)?.takeIf { it.isNotBlank() }
        if (regToken != null) return regToken
        if (TitanCppDiskBridge.isAvailable()) {
            return TitanCppDiskBridge.nativeGetKV("auth:token")?.takeIf { it.isNotBlank() }
        }
        return null
    }

    private fun launchPrint(htmlStr: String?, urlStr: String?) {
        val activity = activityProvider()
        if (activity == null || activity.isFinishing) {
            TitanBus.tx(RegSymbols.INTENT_PRINT, 0, -1)
            return
        }
        activity.runOnUiThread {
            try {
                val webView = WebView(activity)
                webView.settings.javaScriptEnabled = false
                activeWebView = webView

                webView.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String?) {
                        val pm = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                        if (pm == null) {
                            TitanBus.tx(RegSymbols.INTENT_PRINT, 0, -1)
                            activeWebView = null
                            return
                        }
                        val jobTitle = currentJobName.ifBlank { "Danphe Document" }
                        val adapter = view.createPrintDocumentAdapter(jobTitle)
                        val attrs = PrintAttributes.Builder()
                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .build()
                        pm.print(jobTitle, adapter, attrs)
                        TitanBus.tx(RegSymbols.INTENT_PRINT, 0, 1)
                        activeWebView = null
                    }
                }

                if (htmlStr != null) {
                    webView.loadDataWithBaseURL(null, htmlStr, "text/html", "UTF-8", null)
                } else if (urlStr != null) {
                    val token = resolveAuthToken()
                    if (token != null) {
                        webView.loadUrl(urlStr, mapOf("Authorization" to "Bearer $token"))
                    } else {
                        webView.loadUrl(urlStr)
                    }
                }
            } catch (_: Throwable) {
                TitanBus.tx(RegSymbols.INTENT_PRINT, 0, -1)
                activeWebView = null
            }
        }
    }
}
