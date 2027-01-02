package org.danphe.nativepro.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import org.danphe.nativepro.bus.SisoRingTracer
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.ComponentMeta
import java.io.File

/**
 * WebViewBinder.kt
 * Danphe-Native Pro — Register-Driven WebView / OAuth / Payment & Download Bridge (Opcode 0x3A)
 *
 * Binds <webview> / <iframe> views to TitanBus:
 *  - Loads initial URL from meta.text or bound rxReg:rxSlot or REG_WEBVIEW_URL (0x0491:0)
 *  - Navigation controls on REG_WEBVIEW_CTRL (0x0490:0):
 *      1=Reload, 2=GoBack, 3=GoForward, 4=Stop, 5=ClearCache, 6=ClearCookies
 *  - Input Auto-Fill on 0x0491:2 (WEBVIEW_INPUT_FILL) + Persistent CookieManager on 0x0491:3
 *  - Download Interceptor on REG_WEBVIEW_DOWNLOAD (0x0493):
 *      Slot 0=Target Folder (TX), Slot 1=Saved Path/URI (RX), Slot 2=Ask Dialog (TX), Slot 3=State (RX)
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
    const val CMD_CLEAR_COOKIES = 6

    const val STATE_IDLE = 0
    const val STATE_LOADING = 1
    const val STATE_FINISHED = 2
    const val STATE_ERROR = 3

    @Volatile private var activeOnBlob: ((String, String, String) -> Unit)? = null
    @Volatile private var activeOnDlUrl: ((String, String) -> Unit)? = null

    private class JsRegisterBridge {
        @JavascriptInterface
        fun tx(reg: Int, slot: Int, value: Int) {
            if (reg > 0) TitanBus.tx(reg, slot, value, BANK)
        }

        @JavascriptInterface
        fun txString(reg: Int, slot: Int, value: String) {
            if (reg > 0) TitanBus.txString(reg, slot, value, BANK)
        }

        @JavascriptInterface
        fun onBlobDownload(dataUrl: String, mime: String, fileName: String) {
            activeOnBlob?.invoke(dataUrl, mime, fileName)
        }

        @JavascriptInterface
        fun onDownloadUrl(url: String, fileName: String) {
            activeOnDlUrl?.invoke(url, fileName)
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

        // Persistent session cookies ON by default (0x0491:3 can toggle)
        val cm = try { CookieManager.getInstance() } catch (_: Throwable) { null }
        try {
            cm?.setAcceptCookie(true)
            cm?.setAcceptThirdPartyCookies(view, true)
        } catch (_: Throwable) {}

        var dlFolder = "Danphe"
        var dlAskMode = 0
        var pageReady = false
        var pendingFill = ""
        var lastObservedUrl = ""

        activeOnBlob = { dataUrl, mime, fname ->
            Thread({ saveDataUri(view.context.applicationContext, dataUrl, mime, sanitizeFolder(dlFolder), fname) }, "TitanBlobDl").apply { isDaemon = true; start() }
        }
        activeOnDlUrl = { url, fname ->
            view.post {
                val disp = if (fname.isNotEmpty()) "attachment; filename=\"$fname\"" else ""
                executeDownload(view, url, settings.userAgentString ?: "", disp, "image/png", sanitizeFolder(dlFolder))
            }
        }
        view.addJavascriptInterface(JsRegisterBridge(), "DanpheBus")

        val urlReg = if (header.regAddress > 0) header.regAddress else RegSymbols.REG_WEBVIEW_URL
        val urlSlot = if (header.regAddress > 0) meta.targetSlot else 0
        val callbackReg = meta.targetReg
        val callbackSlot = meta.targetSlot

        val initialText = meta.text.trim()
        val isStaticOnly = initialText.isNotEmpty() && meta.targetReg <= 0

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                val lower = url.lowercase()
                val isHttp = lower.startsWith("http://") || lower.startsWith("https://")
                if (lower.startsWith("blob:") || lower.startsWith("data:") ||
                    lower.contains("=d") || lower.contains("download=1") || lower.contains("content-disposition=attachment")
                ) {
                    ShellChromeHelper.postDevLog(view.context, "WEB_DL_OVERRIDE: ${url.take(120)}")
                    executeDownload(view, url, settings.userAgentString ?: "", "", "image/png", sanitizeFolder(dlFolder))
                    return true
                }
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
                pageReady = false
                TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_LOADING)
                if (!isStaticOnly && !url.isNullOrEmpty()) {
                    lastObservedUrl = url
                    TitanBus.onReceiveString(RegSymbols.REG_WEBVIEW_URL, 0, url)
                }
            }

            override fun onPageFinished(v: WebView?, url: String?) {
                pageReady = true
                try { cm?.flush() } catch (_: Throwable) {}
                TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_FINISHED)
                TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_EVENT, 1, 100)
                if (!isStaticOnly && !url.isNullOrEmpty()) {
                    lastObservedUrl = url
                    TitanBus.onReceiveString(RegSymbols.REG_WEBVIEW_URL, 0, url)
                }
                val title = v?.title
                if (!isStaticOnly && !title.isNullOrEmpty()) {
                    TitanBus.onReceiveString(RegSymbols.REG_WEBVIEW_URL, 1, title)
                }
                // Intercept URL.createObjectURL, programmatic a.click(), real user taps on <a download>/blob:/data:, AND window.open
                v?.evaluateJavascript(
                    "(function(){if(window.__danpheDlHook)return;window.__danpheDlHook=1;" +
                    "window.__danpheBlobs={};window.__danpheLastBlob=null;" +
                    "var ocu=URL.createObjectURL;URL.createObjectURL=function(obj){var u=ocu.apply(this,arguments);" +
                    "try{if(obj&&typeof obj.size==='number'&&obj.size>1024){window.__danpheBlobs[u]=obj;window.__danpheLastBlob=obj;}}catch(e){}" +
                    "return u;};" +
                    "function fire(h,n){if(window.DanpheBus){window.DanpheBus.onDownloadUrl(h,n||'');return true;}return false;}" +
                    "var oc=HTMLAnchorElement.prototype.click;" +
                    "HTMLAnchorElement.prototype.click=function(){var h=this.href||'';" +
                    "if(h&&(this.hasAttribute('download')||h.indexOf('blob:')===0||h.indexOf('data:')===0)){if(fire(h,this.getAttribute('download')))return;}" +
                    "return oc.apply(this,arguments);};" +
                    "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download],a[href^=\"blob:\"],a[href^=\"data:\"]');" +
                    "if(a&&a.href&&fire(a.href,a.getAttribute('download'))){e.preventDefault();e.stopPropagation();}},true);" +
                    "var wo=window.open;window.open=function(u){var s=String(u||'');" +
                    "if(s&&(s.indexOf('blob:')===0||s.indexOf('data:')===0||s.indexOf('=d')>0||s.indexOf('download')>0)){if(fire(s,''))return null;}" +
                    "return wo.apply(this,arguments);};})();", null
                )
                if (pendingFill.isNotEmpty() && v != null) {
                    scheduleFillRetries(v, { pendingFill }, { pendingFill = "" })
                }
            }

            override fun onReceivedError(
                v: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_EVENT, 0, STATE_ERROR)
                    SisoRingTracer.record("WEB_ERR", RegSymbols.REG_WEBVIEW_EVENT, 0, error?.description?.toString() ?: "err", BANK)
                }
            }
        }

        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(v: WebView?, newProgress: Int) {
                TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_EVENT, 1, newProgress.coerceIn(0, 100))
            }
        }

        // Universal WebView Download Interceptor (0x0493 REG_WEBVIEW_DOWNLOAD)
        view.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener
            val startDl: (String) -> Unit = { folder ->
                executeDownload(view, url, userAgent ?: "", contentDisposition ?: "", mimeType ?: "*/*", sanitizeFolder(folder))
            }
            val ctx = view.context
            if (dlAskMode == 1 && ctx is Activity && !ctx.isFinishing && !ctx.isDestroyed) {
                val input = EditText(ctx).apply { setText(dlFolder) }
                AlertDialog.Builder(ctx)
                    .setTitle("Save Download To Folder")
                    .setView(input)
                    .setPositiveButton("Download") { _, _ ->
                        dlFolder = sanitizeFolder(input.text?.toString().orEmpty())
                        startDl(dlFolder)
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            } else {
                startDl(dlFolder)
            }
        }

        // Long-press any generated image in WebView -> Save directly to Phone Gallery + Titan-Gallery
        view.setOnLongClickListener {
            val hit = view.hitTestResult
            val imgUrl = hit.extra?.trim().orEmpty()
            val isImgHit = (hit.type == WebView.HitTestResult.IMAGE_TYPE || hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)
            ShellChromeHelper.postDevLog(view.context, "WEB_LONGPRESS type=${hit.type} url=${imgUrl.take(100)}")
            if (isImgHit && imgUrl.isNotEmpty()) {
                android.widget.Toast.makeText(view.context, "⏳ Saving image...", android.widget.Toast.LENGTH_SHORT).show()
                executeDownload(view, imgUrl, settings.userAgentString ?: "", "", "image/png", sanitizeFolder(dlFolder))
                true
            } else false
        }

        // Load initial URL from meta.text if it is an explicit http(s) URL
        if (initialText.startsWith("http://") || initialText.startsWith("https://")) {
            view.loadUrl(initialText)
        }

        // Subscribe idempotently (bindOnce) so hotpatch reloads never leak detached WebView listeners
        val loadIfValid: (String) -> Unit = { rawUrl ->
            val clean = rawUrl.trim()
            if ((clean.startsWith("http://") || clean.startsWith("https://")) && clean != lastObservedUrl) {
                view.post {
                    val cur = view.url ?: ""
                    if (clean != lastObservedUrl && clean != cur && !cur.startsWith(clean)) {
                        lastObservedUrl = clean
                        pageReady = false
                        view.loadUrl(clean)
                    }
                }
            }
        }
        // Only subscribe static-less or register-bound WebViews so sibling static URL WebViews never overwrite each other
        if (!isStaticOnly) {
            TitanBus.bindStringOnce("WebViewBinder.url", urlReg, urlSlot, BANK, loadIfValid)
            if (urlReg != RegSymbols.REG_WEBVIEW_URL) {
                TitanBus.bindStringOnce("WebViewBinder.regUrl", RegSymbols.REG_WEBVIEW_URL, 0, BANK, loadIfValid)
            }
            val cachedUrl = TitanBus.getLastString(urlReg, urlSlot)
                ?: if (urlReg != RegSymbols.REG_WEBVIEW_URL) TitanBus.getLastString(RegSymbols.REG_WEBVIEW_URL, 0) else null
            if (initialText.isEmpty() && !cachedUrl.isNullOrBlank()) {
                loadIfValid(cachedUrl)
            }
        }

        // 0x0491:2 WEBVIEW_INPUT_FILL — auto-fill active/first input or textarea
        TitanBus.bindStringOnce("WebViewBinder.fill", RegSymbols.REG_WEBVIEW_URL, 2, BANK) { text ->
            if (text.isEmpty()) return@bindStringOnce
            view.post {
                pendingFill = text
                // If navigating to a new URL, wait for onPageFinished so we don't fill & clear on the old page!
                if (pageReady) {
                    view.postDelayed({ scheduleFillRetries(view, { pendingFill }, { pendingFill = "" }) }, 350L)
                }
            }
        }

        // 0x0491:3 WEBVIEW_COOKIE_MODE — 1=Persist ON, 0=Clear & Disable
        TitanBus.bindOnce("WebViewBinder.cookies", RegSymbols.REG_WEBVIEW_URL, 3, BANK) { mode ->
            view.post {
                try {
                    if (mode == 0) {
                        cm?.removeAllCookies(null)
                        cm?.setAcceptCookie(false)
                        cm?.flush()
                    } else {
                        cm?.setAcceptCookie(true)
                        cm?.setAcceptThirdPartyCookies(view, true)
                        cm?.flush()
                    }
                } catch (_: Throwable) {}
            }
        }

        // 0x0493:0 Target Folder & 0x0493:2 Ask-Dialog Mode
        TitanBus.bindStringOnce("WebViewBinder.dlFolder", RegSymbols.REG_WEBVIEW_DOWNLOAD, 0, BANK) { f ->
            dlFolder = sanitizeFolder(f)
        }
        TitanBus.bindOnce("WebViewBinder.dlAsk", RegSymbols.REG_WEBVIEW_DOWNLOAD, 2, BANK) { m ->
            dlAskMode = if (m != 0) 1 else 0
        }

        // Navigation commands on REG_WEBVIEW_CTRL (0x0490:0)
        TitanBus.bindOnce("WebViewBinder.ctrl", RegSymbols.REG_WEBVIEW_CTRL, 0, BANK) { cmd ->
            view.post {
                when (cmd) {
                    CMD_RELOAD -> view.reload()
                    CMD_GO_BACK -> if (view.canGoBack()) view.goBack()
                    CMD_GO_FORWARD -> if (view.canGoForward()) view.goForward()
                    CMD_STOP -> view.stopLoading()
                    CMD_CLEAR_CACHE -> view.clearCache(true)
                    CMD_CLEAR_COOKIES -> try { cm?.removeAllCookies(null); cm?.flush() } catch (_: Throwable) {}
                }
            }
        }
    }

    private fun executeDownload(view: WebView, url: String, ua: String, disposition: String, mime: String, folder: String) {
        val ctx = view.context.applicationContext
        ShellChromeHelper.postDevLog(ctx, "WEB_DL_START mime=$mime url=${url.take(120)}")
        TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_DOWNLOAD, 3, STATE_LOADING)
        if (url.startsWith("data:", ignoreCase = true)) {
            Thread({ saveDataUri(ctx, url, mime, folder, "") }, "TitanWebDl").apply { isDaemon = true; start() }
            return
        }
        if (url.startsWith("blob:", ignoreCase = true)) {
            val fileName = URLUtil.guessFileName(url, disposition.ifEmpty { null }, mime.ifEmpty { null })
            val escUrl = url.replace("\\", "\\\\").replace("'", "\\'")
            val escMime = mime.replace("'", "\\'")
            val escName = fileName.replace("'", "\\'")
            val js = "(function(){" +
                "function sendBlob(b){var fr=new FileReader();fr.onloadend=function(){if(window.DanpheBus&&fr.result)window.DanpheBus.onBlobDownload(String(fr.result),b.type||'$escMime','$escName');};fr.readAsDataURL(b);}" +
                "function fallbackImg(){var imgs=Array.from(document.querySelectorAll('img')).filter(function(i){return i.complete&&i.naturalWidth>=200&&i.src&&i.src.indexOf('blob:null')!==0;});" +
                "imgs.sort(function(a,b){return (b.naturalWidth*b.naturalHeight)-(a.naturalWidth*a.naturalHeight);});" +
                "var best=imgs[0];if(!best)return;" +
                "try{var c=document.createElement('canvas');c.width=best.naturalWidth;c.height=best.naturalHeight;c.getContext('2d').drawImage(best,0,0);" +
                "var d=c.toDataURL('image/png');if(d&&d.length>200&&window.DanpheBus){window.DanpheBus.onBlobDownload(d,'image/png','$escName');return;}}catch(e){}" +
                "if(best.src&&best.src.indexOf('http')===0&&window.DanpheBus){window.DanpheBus.onDownloadUrl(best.src,'$escName');}}" +
                "var cached=(window.__danpheBlobs&&window.__danpheBlobs['$escUrl'])||window.__danpheLastBlob;" +
                "if(cached){sendBlob(cached);return;}" +
                "fetch('$escUrl').then(function(r){if(!r.ok)throw 1;return r.blob();}).then(sendBlob).catch(fallbackImg);})();"
            view.post { view.evaluateJavascript(js, null) }
            return
        }
        val referer = try { view.url ?: "" } catch (_: Throwable) { "" }
        val fileName = URLUtil.guessFileName(url, disposition.ifEmpty { null }, mime.ifEmpty { null })
        Thread({
            try {
                // Follow up to 5 redirects manually so CookieManager attaches the right cookies for EACH host!
                var curUrl = url
                var conn: java.net.HttpURLConnection? = null
                for (hop in 0..5) {
                    val hopCookies = try { CookieManager.getInstance().getCookie(curUrl) } catch (_: Throwable) { null }
                    val c = (java.net.URL(curUrl).openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 12000; readTimeout = 30000; instanceFollowRedirects = false
                        setRequestProperty("Accept", "image/avif,image/webp,image/png,image/*,*/*")
                        if (ua.isNotEmpty()) setRequestProperty("User-Agent", ua)
                        if (referer.isNotEmpty()) setRequestProperty("Referer", referer)
                        if (!hopCookies.isNullOrEmpty()) setRequestProperty("Cookie", hopCookies)
                    }
                    val code = c.responseCode
                    if (code in 300..399) {
                        val loc = c.getHeaderField("Location")
                        c.disconnect()
                        if (loc.isNullOrBlank()) throw IllegalStateException("Redirect missing Location")
                        curUrl = java.net.URL(java.net.URL(curUrl), loc).toString()
                        continue
                    }
                    conn = c
                    break
                }
                val finalConn = conn ?: throw IllegalStateException("Too many redirects")
                val code = finalConn.responseCode
                if (code !in 200..299) {
                    finalConn.disconnect()
                    throw IllegalStateException("HTTP $code")
                }
                val effMime = (finalConn.contentType?.substringBefore(';')?.trim()).orEmpty().ifEmpty { mime }
                val bytes = finalConn.inputStream.use { it.readBytes() }
                finalConn.disconnect()
                if (bytes.isEmpty() || effMime.contains("text/html", ignoreCase = true)) {
                    throw IllegalStateException("Not media ($effMime, ${bytes.size}B)")
                }
                persistDownloadedBytes(ctx, bytes, effMime, folder, fileName)
            } catch (e: Throwable) {
                ShellChromeHelper.postDevLog(ctx, "WEB_DL_HTTP_ERR: ${e.message} -> trying JS fetch")
                // Fallback: fetch inside WebView JS with full browser session cookies & credentials
                val escUrl = url.replace("\\", "\\\\").replace("'", "\\'")
                val escMime = mime.replace("'", "\\'")
                val escName = fileName.replace("'", "\\'")
                val js = "(function(){fetch('$escUrl',{credentials:'include'}).then(function(r){if(!r.ok)throw 1;return r.blob();}).then(function(b){" +
                    "var fr=new FileReader();fr.onloadend=function(){if(window.DanpheBus&&fr.result)window.DanpheBus.onBlobDownload(String(fr.result),b.type||'$escMime','$escName');};" +
                    "fr.readAsDataURL(b);}).catch(function(){});})();"
                view.post { view.evaluateJavascript(js, null) }
            }
        }, "TitanHttpDl").apply { isDaemon = true; start() }
    }

    private fun saveDataUri(ctx: Context, dataUrl: String, fallbackMime: String, folder: String, suggestedName: String) {
        try {
            val comma = dataUrl.indexOf(',')
            if (comma <= 5 || comma + 1 >= dataUrl.length) throw IllegalArgumentException("bad data uri")
            val hdr = dataUrl.substring(5, comma)
            val semi = hdr.indexOf(';')
            val mime = (if (semi > 0) hdr.substring(0, semi) else fallbackMime).ifEmpty { "application/octet-stream" }
            val ext = when {
                mime.contains("png") -> "png"; mime.contains("jpeg") || mime.contains("jpg") -> "jpg"
                mime.contains("webp") -> "webp"; mime.contains("pdf") -> "pdf"; mime.contains("mp4") -> "mp4"
                else -> "bin"
            }
            val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
            val name = if (suggestedName.contains('.') && !suggestedName.endsWith(".bin")) suggestedName else "danphe_${System.currentTimeMillis()}.$ext"
            persistDownloadedBytes(ctx, bytes, mime, folder, name)
        } catch (_: Throwable) {
            TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_DOWNLOAD, 3, STATE_ERROR)
        }
    }

    private fun persistDownloadedBytes(ctx: Context, bytes: ByteArray, mime: String, folder: String, name: String) {
        val localDir = File(ctx.filesDir, "danphe_dl/$folder").apply { mkdirs() }
        val localFile = File(localDir, "${System.currentTimeMillis()}_$name").apply { writeBytes(bytes) }
        var publicUri = ""
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val isImg = mime.startsWith("image/", ignoreCase = true)
                val isVid = mime.startsWith("video/", ignoreCase = true)
                val vals = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, when {
                        isImg -> "${Environment.DIRECTORY_PICTURES}/$folder"
                        isVid -> "${Environment.DIRECTORY_MOVIES}/$folder"
                        else -> "${Environment.DIRECTORY_DOWNLOADS}/$folder"
                    })
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val colUri = when {
                    isImg -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    isVid -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                    else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
                }
                ctx.contentResolver.insert(colUri, vals)?.let { u ->
                    ctx.contentResolver.openOutputStream(u)?.use { it.write(bytes) }
                    ctx.contentResolver.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                    publicUri = u.toString()
                }
            } else {
                val pub = File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: ctx.filesDir, folder).apply { mkdirs() }
                val outF = File(pub, name).apply { writeBytes(bytes) }
                android.media.MediaScannerConnection.scanFile(ctx, arrayOf(outF.absolutePath), arrayOf(mime), null)
            }
        } catch (_: Throwable) {}
        if (publicUri.isNotEmpty()) TitanBus.txKey(RegSymbols.REG_WEBVIEW_DOWNLOAD, "pub_${localFile.name}", publicUri)
        val fileUri = "file://${localFile.absolutePath}"
        TitanBus.onReceiveString(RegSymbols.REG_WEBVIEW_DOWNLOAD, 1, fileUri)
        TitanBus.onReceiveInt(RegSymbols.REG_WEBVIEW_DOWNLOAD, 3, STATE_FINISHED)
        SisoRingTracer.record("WEB_DL", RegSymbols.REG_WEBVIEW_DOWNLOAD, 1, name.take(32), BANK)
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            android.widget.Toast.makeText(ctx, "📥 Saved to Gallery ($folder/$name)", android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    private fun scheduleFillRetries(view: WebView, getPending: () -> String, clearPending: () -> Unit, attempt: Int = 0) {
        val text = getPending()
        if (text.isEmpty() || attempt > 6) return
        injectInputFill(view, text) { filled ->
            if (filled) clearPending()
            else view.postDelayed({ scheduleFillRetries(view, getPending, clearPending, attempt + 1) }, 1000L)
        }
    }

    private fun injectInputFill(view: WebView, text: String, onResult: (Boolean) -> Unit = {}) {
        val esc = buildString(text.length + 8) {
            for (c in text) when (c) {
                '\\' -> append("\\\\"); '\'' -> append("\\'"); '\n' -> append("\\n"); '\r' -> append("\\r")
                else -> append(c)
            }
        }
        val js = "(function(){var v='$esc',sels=['[contenteditable=\"true\"][role=\"textbox\"]','[contenteditable=\"true\"]','textarea','input[type=\"text\"],input[type=\"search\"],input:not([type])'];" +
            "var el=null;for(var k=0;k<sels.length&&!el;k++){var list=document.querySelectorAll(sels[k]);for(var j=0;j<list.length;j++){var rc=list[j].getBoundingClientRect();if(rc.width>40&&rc.height>16){el=list[j];break;}}}" +
            "if(!el)return 'WAIT';el.focus();el.click();" +
            "if(el.isContentEditable){document.execCommand('selectAll',false,null);document.execCommand('insertText',false,v);" +
            "if((el.textContent||'').trim().length===0){el.innerText=v;}" +
            "el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:v}));}else{" +
            "var p=Object.getPrototypeOf(el),d=Object.getOwnPropertyDescriptor(p,'value');" +
            "if(d&&d.set)d.set.call(el,v);else el.value=v;" +
            "el.dispatchEvent(new Event('input',{bubbles:true}));}" +
            "el.dispatchEvent(new Event('change',{bubbles:true}));" +
            "var got=el.isContentEditable?(el.textContent||''):(el.value||'');return got.trim().length>0?'OK':'WAIT';})();"
        view.evaluateJavascript(js) { res -> onResult(res != null && res.contains("OK")) }
    }

    private fun sanitizeFolder(raw: String): String {
        val sb = StringBuilder(raw.length)
        for (c in raw.trim()) {
            if (c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c == '_' || c == '-') sb.append(c)
        }
        return if (sb.isNotEmpty()) sb.toString() else "Danphe"
    }

    private fun emitCallback(url: String, callbackReg: Int, callbackSlot: Int) {
        SisoRingTracer.record("WEB_CB", RegSymbols.REG_WEBVIEW_EVENT, 2, url.take(32), BANK)
        TitanBus.txString(RegSymbols.REG_WEBVIEW_EVENT, 2, url, BANK)
        if (callbackReg > 0) {
            TitanBus.txString(callbackReg, callbackSlot, url, BANK)
        }
    }
}
