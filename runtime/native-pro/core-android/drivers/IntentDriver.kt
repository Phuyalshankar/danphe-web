package org.danphe.nativepro.drivers

import android.Manifest
import android.app.Activity
import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import org.danphe.nativepro.bus.TitanBus
import java.lang.ref.WeakReference

/**
 * IntentDriver.kt
 * Danphe-Native Pro
 *
 * 100% Register-Driven Android Intent Dispatcher.
 * Implements 0x0180 (User Actions 1..8), 0x0181 (Media/SAF 1..8),
 * and delegates 0x0182/0x0183 to IntentSettingsBroadcasts.
 * ZERO METHOD CHANNELS, ZERO STRING GLUE.
 */
class IntentDriver(private val context: Context) {

    companion object {
        const val REQ_FILE_PICKER = 9101
        const val REQ_CAMERA_CAPTURE = 9102
        const val REQ_VIDEO_CAPTURE = 9103
        const val REQ_CONTACT_PICKER = 9104
        const val REQ_DOC_TREE = 9105
        const val REQ_FILE_PICKER_ZERO_COPY = 9106

        @Volatile private var bound = false
        @Volatile private var activityRef: WeakReference<Activity>? = null
        private val printDriver = PrintDriver { activityRef?.get() }
    }

    fun initialize() {
        if (context is Activity) {
            activityRef = WeakReference(context)
        }
        val appCtx = context.applicationContext ?: context
        IntentSettingsBroadcasts.initialize(appCtx)
        if (bound) return
        synchronized(IntentDriver::class.java) {
            if (bound) return
            bound = true
            bindUserActions(appCtx)
            bindMediaPickers()
            printDriver.bind()
        }
    }

    private fun startSafe(appCtx: Context, intent: Intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            appCtx.startActivity(intent)
        } catch (_: Throwable) {}
    }

    private fun startForResultSafe(intent: Intent, reqCode: Int) {
        val act = activityRef?.get() ?: return
        try {
            act.startActivityForResult(intent, reqCode)
        } catch (_: Throwable) {}
    }

    private fun bindUserActions(appCtx: Context) {
        // 1. ACTION_VIEW: URL or File (0x0180 Slot 1)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 1) { uriStr ->
            if (uriStr.isNotEmpty()) {
                val u = Uri.parse(uriStr)
                val i = Intent(Intent.ACTION_VIEW).apply {
                    if (u.scheme == "content") setDataAndType(u, appCtx.contentResolver.getType(u) ?: "*/*") else data = u
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startSafe(appCtx, i)
            }
        }
        // 2. ACTION_SEND: Share Sheet (0x0180 Slot 2)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 2) { textStr ->
            if (textStr.isNotEmpty()) {
                val share = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, textStr)
                }
                startSafe(appCtx, Intent.createChooser(share, "Share via"))
            }
        }
        // 3. ACTION_SENDTO: mailto: or smsto: (0x0180 Slot 3)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 3) { uriStr ->
            if (uriStr.isNotEmpty()) startSafe(appCtx, Intent(Intent.ACTION_SENDTO, Uri.parse(uriStr)))
        }
        // 4. ACTION_DIAL: Phone Dial (0x0180 Slot 4)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 4) { phoneNum ->
            if (phoneNum.isNotEmpty()) startSafe(appCtx, Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phoneNum")))
        }
        // 5. ACTION_CALL: Direct Call if permitted, else safe ACTION_DIAL fallback (0x0180 Slot 5)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 5) { phoneNum ->
            if (phoneNum.isNotEmpty()) {
                val granted = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
                val action = if (granted) Intent.ACTION_CALL else Intent.ACTION_DIAL
                startSafe(appCtx, Intent(action, Uri.parse("tel:$phoneNum")))
            }
        }
        // 6. ACTION_WEB_SEARCH: Search Query (0x0180 Slot 6)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 6) { query ->
            if (query.isNotEmpty()) {
                startSafe(appCtx, Intent(Intent.ACTION_WEB_SEARCH).putExtra(SearchManager.QUERY, query))
            }
        }
        // 7. ACTION_EDIT: Content URI Editor (0x0180 Slot 7)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 7) { uriStr ->
            if (uriStr.isNotEmpty()) startSafe(appCtx, Intent(Intent.ACTION_EDIT, Uri.parse(uriStr)))
        }
        // 8. ACTION_CHOOSER: System Share Chooser (0x0180 Slot 8)
        TitanBus.rxString(RegSymbols.INTENT_USER_ACTIONS, 8) { textStr ->
            if (textStr.isNotEmpty()) {
                val target = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, textStr)
                }
                startSafe(appCtx, Intent.createChooser(target, "Open with"))
            }
        }
    }

    private fun bindMediaPickers() {
        // 1. ACTION_IMAGE_CAPTURE (0x0181 Slot 1)
        TitanBus.rx(RegSymbols.INTENT_MEDIA_PICKER, 1) {
            startForResultSafe(Intent(MediaStore.ACTION_IMAGE_CAPTURE), REQ_CAMERA_CAPTURE)
        }
        // 2. ACTION_VIDEO_CAPTURE (0x0181 Slot 2)
        TitanBus.rx(RegSymbols.INTENT_MEDIA_PICKER, 2) {
            startForResultSafe(Intent(MediaStore.ACTION_VIDEO_CAPTURE), REQ_VIDEO_CAPTURE)
        }
        // 3. ACTION_GET_CONTENT: File Picker (0x0181 Slot 3)
        TitanBus.rxString(RegSymbols.INTENT_MEDIA_PICKER, 3) { mimeType ->
            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                type = if (mimeType.isNotEmpty()) mimeType else "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
            }
            startForResultSafe(intent, REQ_FILE_PICKER)
        }
        // 4. ACTION_PICK: Contact Picker (0x0181 Slot 4)
        TitanBus.rx(RegSymbols.INTENT_MEDIA_PICKER, 4) {
            val intent = Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI)
            startForResultSafe(intent, REQ_CONTACT_PICKER)
        }
        // 5. ACTION_OPEN_DOCUMENT: SAF File Picker (0x0181 Slot 5)
        TitanBus.rxString(RegSymbols.INTENT_MEDIA_PICKER, 5) { mimeType ->
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                type = if (mimeType.isNotEmpty()) mimeType else "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
            }
            startForResultSafe(intent, REQ_FILE_PICKER)
        }
        // 6. ACTION_OPEN_DOCUMENT_TREE: SAF Folder Picker (0x0181 Slot 6)
        TitanBus.rx(RegSymbols.INTENT_MEDIA_PICKER, 6) {
            startForResultSafe(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_DOC_TREE)
        }
        // 7. ACTION_CREATE_DOCUMENT: SAF Save-As Dialog (0x0181 Slot 7)
        TitanBus.rxString(RegSymbols.INTENT_MEDIA_PICKER, 7) { fileName ->
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                type = "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
                if (fileName.isNotEmpty()) putExtra(Intent.EXTRA_TITLE, fileName)
            }
            startForResultSafe(intent, REQ_FILE_PICKER)
        }
        // 8. ACTION_PICK_IMAGES (API 33+) / fallback image picker (0x0181 Slot 8)
        TitanBus.rx(RegSymbols.INTENT_MEDIA_PICKER, 8) {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                Intent(MediaStore.ACTION_PICK_IMAGES)
            } else {
                Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "image/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
            }
            startForResultSafe(intent, REQ_FILE_PICKER)
        }
        // 9. Zero-Copy SAF Picker (0x0181 Slot 9 -> publishes raw content:// URI on 0x0181:9)
        TitanBus.rxString(RegSymbols.INTENT_MEDIA_PICKER, 9) { mimeType ->
            if (mimeType.isEmpty() || mimeType.startsWith("content:") || mimeType.startsWith("file:")) return@rxString
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                type = mimeType
                addCategory(Intent.CATEGORY_OPENABLE)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
            startForResultSafe(intent, REQ_FILE_PICKER_ZERO_COPY)
        }
    }
}
