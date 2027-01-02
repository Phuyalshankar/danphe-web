package org.danphe.nativepro.app

import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.os.PowerManager
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import org.danphe.nativepro.bus.TitanBus
import org.danphe.nativepro.layout.ComponentMeta
import org.danphe.nativepro.layout.ListTemplateMeta
import org.danphe.nativepro.layout.TitanListAdapter
import org.danphe.nativepro.layout.TitanMetaLoader
import org.danphe.nativepro.drivers.AudioDriver
import org.danphe.nativepro.drivers.BatteryDriver
import org.danphe.nativepro.drivers.CameraDriver
import org.danphe.nativepro.drivers.ConnectivityDriver
import org.danphe.nativepro.drivers.DisplayDriver
import org.danphe.nativepro.drivers.HapticDriver
import org.danphe.nativepro.drivers.HttpDriver
import org.danphe.nativepro.drivers.IntentDriver
import org.danphe.nativepro.drivers.LocationDriver
import org.danphe.nativepro.drivers.MediaFileDriver
import org.danphe.nativepro.drivers.MediaRingDriver
import org.danphe.nativepro.drivers.NotificationDriver
import org.danphe.nativepro.drivers.RegSymbols
import org.danphe.nativepro.ui.FormControlBinder
import org.danphe.nativepro.ui.GestureBinder
import org.danphe.nativepro.ui.HardwarePermissionGate
import org.danphe.nativepro.ui.MediaViewBinder
import org.danphe.nativepro.ui.TypographyBinder
import org.danphe.nativepro.drivers.SensorDriver
import org.danphe.nativepro.drivers.StorageDriver
import org.danphe.nativepro.drivers.TitanRelayDriver
import org.danphe.nativepro.drivers.TorchDriver
import org.danphe.nativepro.layout.ComponentHeader24
import org.danphe.nativepro.layout.DanpheIconEngine
import org.danphe.nativepro.layout.ProViewFactory
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque

/**
 * MainActivity.kt
 * Danphe-Native Pro
 *
 * Full Hierarchical Native View Tree & 120 FPS Optocoupler Navigation Engine.
 * 100% REGEX-FREE, 100% ZERO-JSON.
 * STRICTLY <= 1000 LINES.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var viewFactory: ProViewFactory
    private lateinit var rootContainer: LinearLayout
    private lateinit var formControlBinder: FormControlBinder
    private lateinit var typographyBinder: TypographyBinder
    private lateinit var mediaViewBinder: MediaViewBinder
    private val routePageViews = mutableMapOf<Int, MutableMap<Int, MutableList<View>>>()
    private val activeRoutePage = mutableMapOf<Int, Int>()
    private val rightRailByPage = mutableMapOf<Int, Boolean>()
    private var appRightRailDefault: Boolean = true
    private val navHistory = ArrayDeque<Pair<Int, Int>>()
    private val registeredRouteRegs = mutableSetOf<Int>()
    private val defaultAppBars = mutableListOf<View>()
    private val defaultTabBars = mutableListOf<View>()
    private val toggleStates = HashMap<Long, Int>()
    private val formSlotsByReg = HashMap<Int, MutableSet<Int>>()
    private val cardViewsByReg = HashMap<Int, ViewGroup>()
    private var batteryDriver: BatteryDriver? = null
    private var sensorDriver: SensorDriver? = null
    private var locationDriver: LocationDriver? = null
    private var connectivityDriver: ConnectivityDriver? = null
    private var httpDriver: HttpDriver? = null
    private var relayDriver: TitanRelayDriver? = null
    private var mediaRingDriver: MediaRingDriver? = null
    private var mediaFileDriver: MediaFileDriver? = null
    private var virtualDiskDriver: org.danphe.nativepro.drivers.VirtualDiskDriver? = null
    private lateinit var mainScrollView: ScrollView
    private lateinit var appBarContainer: LinearLayout
    private lateinit var tabBarContainer: LinearLayout
    private var lastScrollProgressPct = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Low-battery policy (<2% background): NO permanent Activity PARTIAL_WAKE_LOCK.
        // Active VoIP calls (TitanCallKeepalive), file pipes (TitanFastFilePipe), and wake alerts (TitanWakeService)
        // acquire bounded wake locks only while actively running.

        viewFactory = ProViewFactory(this)
        formControlBinder = FormControlBinder(this, formSlotsByReg)
        typographyBinder = TypographyBinder(viewFactory)
        mediaViewBinder = MediaViewBinder(this)
        DanpheIconEngine.load(this)

        val shellContainer = LinearLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            orientation = LinearLayout.VERTICAL
            fitsSystemWindows = true
            org.danphe.nativepro.layout.DolphinThemeEngine.registerRoot(this, fixedShell = true)
        }

        appBarContainer = LinearLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }

        val scrollFrame = FrameLayout(this).apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f) }
        val scrollView = org.danphe.nativepro.ui.PullRefreshScrollView(this).apply { layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); isFillViewport = true; setBackgroundColor(Color.TRANSPARENT) }
        mainScrollView = scrollView

        rootContainer = LinearLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            orientation = LinearLayout.VERTICAL
        }
        scrollView.addView(rootContainer)

        tabBarContainer = LinearLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }

        scrollFrame.addView(scrollView); scrollView.attachRegisterRefresh(scrollFrame)
        shellContainer.addView(appBarContainer); shellContainer.addView(scrollFrame); shellContainer.addView(tabBarContainer)
        val utilityBar = org.danphe.nativepro.ui.ShellChromeHelper.dockUtilityBar(this, shellContainer, tabBarContainer) { viewFactory.dp(it) }
        setContentView(shellContainer)
        val initialDolp = org.danphe.nativepro.ui.DolpPasteLoader.loadStartupDolpBytes(this)
        org.danphe.nativepro.ui.NativeRightRail.attach(this, scrollView, isRightRailConfigEnabled(initialDolp))
        org.danphe.nativepro.ui.NativeBottomSheet.attach(this)
        org.danphe.nativepro.ui.NativeTopRail.attach(this)
        org.danphe.nativepro.ui.NativeLeftDrawer.attach(this)
        org.danphe.nativepro.ui.ModalManager.attach(this)

        setupScrollTelemetry(scrollView)

        // 1. Render UI FIRST for instant <30ms boot (no main-thread driver blocking)
        postDevLog("BOOT_1_UI_START")
        try {
            val crashFile = java.io.File(filesDir, "last_crash.txt")
            if (crashFile.exists()) {
                postDevLog("PREV_CRASH: " + crashFile.readText().take(900))
                crashFile.delete()
            }
            org.danphe.nativepro.ui.ShellChromeHelper.reportLastExitReason(this)
        } catch (_: Throwable) {}
        try { httpDriver = HttpDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "Http init: ${e.message}") }
        loadBinaryLayout()
        setupOptocouplerNavigation()
        org.danphe.nativepro.ui.DolpPasteLoader.onDolpReloaded = { newLayout, newMeta ->
            loadBinaryLayout(newLayout, newMeta)
        }
        org.danphe.nativepro.ui.DolpPasteLoader.attachCornerTrigger(this)
        org.danphe.nativepro.ui.ShellChromeHelper.attachUtilityPills(this, utilityBar) { viewFactory.dp(it) }
        intent?.data?.let { uri -> org.danphe.nativepro.ui.DolpPasteLoader.handleIncomingUri(this, uri) }
        postDevLog("BOOT_2_UI_DONE")

        // 2. Initialize Hardware Drivers, Sensors & Dual-Bus Network AFTER UI is on screen
        rootContainer.post {
            initializeHardwareAndDualBus()
        }
    }

    private fun isRightRailConfigEnabled(dolpBytes: ByteArray? = null): Boolean =
        org.danphe.nativepro.ui.ShellChromeHelper.isRightRailConfigEnabled(this, dolpBytes)

    private fun postDevLog(msg: String) =
        org.danphe.nativepro.ui.ShellChromeHelper.postDevLog(this, msg)

    private fun initializeHardwareAndDualBus() {
        postDevLog("BOOT_3_DRIVERS_START")
        try { TorchDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Torch init: ${e.message}") }
        try { HapticDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Haptic init: ${e.message}") }
        try { AudioDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Audio init: ${e.message}") }
        try { org.danphe.nativepro.drivers.SfxDriver(this).initialize(); org.danphe.nativepro.os.TitanUniversalBridge.init(this) } catch (_: Throwable) {}
        try { DisplayDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Display init: ${e.message}") }
        try { CameraDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Camera init: ${e.message}") }
        try { IntentDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Intent init: ${e.message}") }
        try { org.danphe.nativepro.drivers.BiometricDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Bio init: ${e.message}") }
        try { org.danphe.nativepro.drivers.NfcDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Nfc init: ${e.message}") }
        try { org.danphe.nativepro.ui.LocaleBinder.bind(window.decorView) } catch (_: Throwable) {}
        try { org.danphe.nativepro.drivers.KeystoreDriver(this).initialize() } catch (_: Throwable) {}
        try { org.danphe.nativepro.drivers.AlarmDriver(this).initialize() } catch (_: Throwable) {}
        try { org.danphe.nativepro.drivers.UsbHostDriver(this).initialize() } catch (_: Throwable) {}
        try { org.danphe.nativepro.drivers.TelephonyDriver(this).initialize() } catch (_: Throwable) {}
        org.danphe.nativepro.os.TelecomPackLoader.initIfPresent(this)
        TitanBus.bindStringOnce("MainActivity.mediaPicker", RegSymbols.INTENT_MEDIA_PICKER, 4, "MainActivity") { path ->
            val cb = TitanListAdapter.onPendingMedia
            TitanListAdapter.onPendingMedia = null
            cb?.invoke(path)
        }
        try {
            org.danphe.nativepro.drivers.TitanDeviceManager.initialize(this)
            org.danphe.nativepro.drivers.TitanDeviceFinder.start(this)
        } catch (e: Throwable) { Log.e("DanphePro", "DeviceManager init: ${e.message}") }
        try {
            StorageDriver(this).initialize()
            virtualDiskDriver = org.danphe.nativepro.drivers.VirtualDiskDriver(this).apply { initialize() }
        } catch (e: Throwable) { Log.e("DanphePro", "Storage init: ${e.message}") }
        try { NotificationDriver(this).initialize() } catch (e: Throwable) { Log.e("DanphePro", "Notification init: ${e.message}") }
        try { batteryDriver = BatteryDriver(this).apply { start() } } catch (e: Throwable) { Log.e("DanphePro", "Battery init: ${e.message}") }
        try { sensorDriver = SensorDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "Sensor init: ${e.message}") }
        try { locationDriver = LocationDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "Location init: ${e.message}") }
        try { connectivityDriver = ConnectivityDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "Connectivity init: ${e.message}") }
        try { relayDriver = TitanRelayDriver.obtain(this).apply { start() } } catch (e: Throwable) { Log.e("DanphePro", "Relay init: ${e.message}") }
        try { mediaRingDriver = MediaRingDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "MediaRing init: ${e.message}") }
        try { mediaFileDriver = MediaFileDriver(this).apply { initialize() } } catch (e: Throwable) { Log.e("DanphePro", "MediaFile init: ${e.message}") }

        try { requestHardwarePermissions() } catch (_: Throwable) {}
        try { TitanMetaLoader.hydrateSavedFormsFromCppDisk(formSlotsByReg) } catch (_: Throwable) {}
        postDevLog("BOOT_4_DRIVERS_DONE")
        org.danphe.nativepro.drivers.NotificationDriver.applyLaunchRoute(intent)
        org.danphe.nativepro.services.TitanWakeService.startIfDeclared(this)
        org.danphe.nativepro.services.OemBatterySetupHelper.onActivityResumed(this)

        try {
            org.danphe.nativepro.bus.TitanHotpatchReceiver.onReloadRequested = { newLayout, newMeta ->
                loadBinaryLayout(newLayout, newMeta)
            }
            org.danphe.nativepro.bus.TitanHotpatchReceiver.startHotpatchClient(this, viewFactory)
        } catch (e: Throwable) {
            Log.e("DanphePro", "Hotpatch client notice: ${e.message}")
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        batteryDriver?.stop()
        sensorDriver?.stop()
        locationDriver?.stopListening()
        connectivityDriver?.stop()
        httpDriver?.stop()
        relayDriver?.stop()
        mediaRingDriver?.stopPipeline()
        mediaFileDriver?.release()
        virtualDiskDriver?.close()
        TitanBus.unbindOwner("MainActivity.mediaPicker")
        org.danphe.nativepro.bus.TitanHotpatchReceiver.stopHotpatchClient()
    }

    private fun loadBinaryLayout(customLayoutBytes: ByteArray? = null, customMetaBytes: ByteArray? = null) {
        try {
            appBarContainer.removeAllViews()
            appBarContainer.visibility = View.GONE
            org.danphe.nativepro.ui.BulkSelectionManager.clearRegistrations()
            org.danphe.nativepro.ui.NativeLeftDrawer.reset()
            org.danphe.nativepro.ui.ModalManager.reset()
            tabBarContainer.removeAllViews()
            tabBarContainer.visibility = View.GONE
            rootContainer.removeAllViews()
            routePageViews.clear()
            org.danphe.nativepro.ui.RouteLifecycleHelper.clear()
            org.danphe.nativepro.ui.CapabilityGateHelper.clear()
            org.danphe.nativepro.ui.CapabilityGateHelper.setHttpDriver(httpDriver)
            activeRoutePage.clear()
            rightRailByPage.clear()
            navHistory.clear()
            defaultAppBars.clear()
            defaultTabBars.clear()
            formSlotsByReg.clear()
            cardViewsByReg.clear()
            org.danphe.nativepro.ui.NavHighlight.clear()
            org.danphe.nativepro.layout.DolphinThemeEngine.resetBindings()
            org.danphe.nativepro.bus.TitanHotpatchReceiver.clearViews()
            val parsedDolp = if (customLayoutBytes == null && customMetaBytes == null) {
                org.danphe.nativepro.bus.TitanHotpatchReceiver.loadCachedBundle(this) ?: run {
                    val dolpBytes = org.danphe.nativepro.ui.DolpPasteLoader.loadStartupDolpBytes(this)
                    if (dolpBytes != null) {
                        appRightRailDefault = isRightRailConfigEnabled(dolpBytes)
                        org.danphe.nativepro.ui.NativeRightRail.setEnabled(appRightRailDefault)
                        org.danphe.nativepro.drivers.TitanCppDiskBridge.ensureLoaded()
                        org.danphe.nativepro.drivers.TitanCppDiskBridge.nativeParseDolp(dolpBytes)
                    } else null
                }
            } else null
            val layoutBytes = customLayoutBytes ?: parsedDolp?.get(0) ?: return
            val compCount = layoutBytes.size / 24
            val resolvedMetaBytes = customMetaBytes ?: parsedDolp?.get(1)
            if (customLayoutBytes == null && resolvedMetaBytes != null) org.danphe.nativepro.bus.TitanHotpatchReceiver.setInitialBundleHash(layoutBytes, resolvedMetaBytes)
            org.danphe.nativepro.layout.TitanListAdapter.loadSeedBlock(resolvedMetaBytes)
            val metaList = TitanMetaLoader.loadComponentMeta(resolvedMetaBytes)
            val isWide = resources.configuration.screenWidthDp >= 600 ||
                         resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE
            class HierarchyNode(val view: View, val header: ComponentHeader24, var remainingChildren: Int)
            val stack = ArrayDeque<HierarchyNode>()
            val topRoots = mutableListOf<View>()
            var skipUntilIndex = -1
            for (i in 0 until compCount) {
                if (i <= skipUntilIndex) continue
                val header = ComponentHeader24.decode(layoutBytes, i * 24)
                val meta = if (i < metaList.size) metaList[i] else null
                // Skip rendering option (0x39) children - they're data for parent select (0x38)
                if (header.opcode == 0x39) { skipUntilIndex = TitanMetaLoader.subtreeEnd(layoutBytes, compCount, i) - 1; continue }
                // 1. Container instantiation: If relative/stack, use FrameLayout for absolute overlays;
                // if inline text element (span/p/h1..h6/a) has children, wrap in horizontal LinearLayout so parentStack never drifts
                val isInlineTextContainer = header.childCount > 0 && (header.opcode in 0x11..0x18 || header.opcode == 0x27)
                val view: View = if (meta != null && meta.posCode == 1 && (header.opcode == 0x10 || header.opcode == 0x20 || header.opcode == 0x15)) {
                    object : FrameLayout(this) {
                        override fun onInterceptTouchEvent(ev: android.view.MotionEvent): Boolean = (header.opcode == 0x20)
                    }.apply {
                        viewFactory.applyGeometryToExisting(this, header)
                        viewFactory.applyStylingToExisting(this, header)
                        if (header.opcode == 0x20) viewFactory.applyTouchFeedback(this, header.radius)
                    }
                } else if (isInlineTextContainer) {
                    LinearLayout(this).apply {
                        orientation = if (header.dir == 0 && (meta?.text?.isEmpty() != false)) LinearLayout.HORIZONTAL else if (header.dir == 1) LinearLayout.HORIZONTAL else LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        viewFactory.applyGeometryToExisting(this, header)
                        viewFactory.applyStylingToExisting(this, header)
                    }
                } else {
                    viewFactory.createView(header, meta?.gridCols ?: 0)
                }
                // Register view in hotpatch registry by both index and register address
                org.danphe.nativepro.bus.TitanHotpatchReceiver.registerView(i, header.regAddress, view)
                // 2. Display Hidden & Z-Index Layering
                meta?.let { if (it.isHidden == 1) view.visibility = View.GONE; if (it.zIndex > 0) view.translationZ = viewFactory.dp(it.zIndex).toFloat() }
                // 3. Responsive Orientation Override for Tablets
                if (isWide && meta != null && meta.mdDir >= 0 && view is LinearLayout) view.orientation = if (meta.mdDir == 1) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
                // 4. DolphinCSS FX Surfaces, Gradients and Animations
                if (meta != null && (meta.gradDir > 0 || meta.fxMode > 0 || meta.animType > 0)) {
                    viewFactory.applyGradientAndAnimation(view, header, meta.gradDir, meta.gradFromColorId, meta.gradFromShade, meta.gradToColorId, meta.gradToShade, meta.animType, meta.durationMs, meta.fxMode)
                }
                // 4b. Transform & Typography
                val parentIsButton = stack.any { it.header.opcode == 0x20 }
                viewFactory.applyMetaTransforms(view, meta, header)
                org.danphe.nativepro.ui.A11yBinder.apply(view, meta, viewFactory.dp(48), enforceMinTouch = !parentIsButton)
                // 5. Text & Content Binding with 100% Tailwind Typography
                // (typography logic lives in ui/TypographyBinder.kt â€” Rule 1)
                if (org.danphe.nativepro.ui.panel.PanelViewBinder.bind(view, meta, header, httpDriver)) {
                    // Configured 0x58..0x5E Generic Panel / DrawVM native view
                } else if (view is org.danphe.nativepro.vector.ThorVGCanvasView) {
                    val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
                    val rxSlot = meta?.targetSlot ?: 0
                    view.configure(meta?.text ?: "", rxReg, rxSlot)
                } else if (view is org.danphe.nativepro.gl.TitanGlSurfaceView) {
                    val rxReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
                    val rxSlot = meta?.targetSlot ?: 0
                    view.configure(rxReg, rxSlot, meta?.text ?: "")
                } else if (view is android.webkit.WebView) {
                    if (meta != null) org.danphe.nativepro.ui.WebViewBinder.bind(view, meta, header)
                } else if (view is android.widget.VideoView) {
                    mediaViewBinder.bindVideo(view, meta, header)
                } else if (view is ImageView) {
                    mediaViewBinder.bindImage(view, meta, header)
                } else if (meta != null && (meta.text.isNotEmpty() || view is EditText || view is android.widget.CompoundButton || view is android.widget.SeekBar || view is android.widget.Spinner)) {
                    when (view) {
                        // Form Controls - Delegated to FormControlBinder
                        is android.widget.CheckBox -> {
                            formControlBinder.bindCheckBox(view, meta, header)
                        }
                        is android.widget.RadioButton -> {
                            formControlBinder.bindRadioButton(view, meta, header)
                        }
                        is androidx.appcompat.widget.SwitchCompat -> {
                            formControlBinder.bindSwitch(view, meta, header)
                        }
                        is android.widget.SeekBar -> {
                            formControlBinder.bindSeekBar(view, meta, header)
                        }
                        // Spinner (dropdown/select) - Parse children as options
                        is android.widget.Spinner -> {
                            val options = TitanMetaLoader.collectSelectOptions(layoutBytes, compCount, metaList, i, header.childCount)
                            if (options.isNotEmpty()) formControlBinder.bindSpinner(view, options, meta, header)
                        }
                        // Embedded WebView (OAuth / Payment / Web Page - opcode 0x3A)
                        is android.webkit.WebView -> {
                            org.danphe.nativepro.ui.WebViewBinder.bind(view, meta, header)
                        }
                        // Universal OpenGL ES 3.0 GPU Canvas (LiDAR / Gaming / Shaders - opcode 0x3B)
                        is org.danphe.nativepro.gl.TitanGlSurfaceView -> {
                            view.configure(header.regAddress, meta.targetSlot)
                        }
                        // EditText (includes date, time pickers)
                        is EditText -> {
                            formControlBinder.bindEditText(view, meta, header)
                        }
                        // Color Picker Button
                        is android.widget.Button -> {
                            if (header.opcode == 0x48) {
                                formControlBinder.bindColorPicker(view, meta, header)
                            }
                        }
                        is TextView -> {
                            val tTrim = meta.text.trim()
                            val looksLikeSvgPath = tTrim.length > 2 &&
                                (tTrim[0] == 'M' || tTrim[0] == 'm') &&
                                (tTrim[1] == ' ' || tTrim[1] == '-' || tTrim[1] in '0'..'9')
                            val isIconCandidate = header.opcode == 0x23 || looksLikeSvgPath
                            if (isIconCandidate) {
                                val tint = if (meta.textColorId > 0) viewFactory.resolvePaletteColor(meta.textColorId, meta.textShade) else Color.WHITE
                                val sizePx = if (header.width in 1..0xFFEF && header.height in 1..0xFFEF) Math.min(viewFactory.dp(header.width), viewFactory.dp(header.height)) else if (meta.fontSizeSp > 0) viewFactory.dp(meta.fontSizeSp + 6) else viewFactory.dp(24)
                                val iconDrawable = DanpheIconEngine.getIconDrawable(this, meta.text, tint, sizePx)
                                if (iconDrawable != null) {
                                    view.text = ""
                                    view.setCompoundDrawablesWithIntrinsicBounds(iconDrawable, null, null, null)
                                    view.gravity = Gravity.CENTER
                                    org.danphe.nativepro.layout.DolphinThemeEngine.registerReadableText(view)
                                } else {
                                    view.text = org.danphe.nativepro.layout.HtmlTagMatcher.resolveIconOrText(meta.text)
                                }
                            } else {
                                view.text = meta.text
                            }
                            typographyBinder.apply(view, meta, stack.peek()?.view)
                            if (parentIsButton && meta.textAlign == 0) {
                                view.gravity = Gravity.CENTER
                            }
                            // Dynamic Live Register Subscriptions (Integer & String Highway)
                            // Never subscribe route-only ("page:") static text nodes to the route register (e.g. reg=10),
                            // otherwise switching pages overwrites every static label with "1" / "0".
                            val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
                            val rxSlot = meta.targetSlot
                            val isRouteOnlyText = meta.action.startsWith("page:")
                            if (rxReg > 0 && !isRouteOnlyText) {
                                if (meta.targetReg > 0) { view.setTag(0x7F000045, (rxReg shl 8) or rxSlot); if (rxSlot > 0) formSlotsByReg.getOrPut(rxReg) { mutableSetOf() }.add(rxSlot) }
                                TitanBus.rxSticky(rxReg, rxSlot) { value ->
                                    view.post {
                                        view.text = TitanMetaLoader.formatRegisterValue(rxReg, rxSlot, value)
                                    }
                                }
                                TitanBus.rxStringSticky(rxReg, rxSlot) { str ->
                                    view.post {
                                        view.text = str
                                    }
                                }
                            }
                        }
                        is ViewGroup -> {
                            if (header.childCount == 0) {
                                val tint = if (meta.textColorId > 0) viewFactory.resolvePaletteColor(meta.textColorId, meta.textShade) else Color.WHITE
                                val sizePx = if (header.width in 1..0xFFEF && header.height in 1..0xFFEF) Math.min(viewFactory.dp(header.width), viewFactory.dp(header.height)) else if (meta.fontSizeSp > 0) viewFactory.dp(meta.fontSizeSp + 6) else viewFactory.dp(24)
                                val iconDrawable = DanpheIconEngine.getIconDrawable(this, meta.text, tint, sizePx)
                                if (iconDrawable != null) {
                                    val iv = ImageView(this).apply {
                                        setImageDrawable(iconDrawable)
                                    }
                                    org.danphe.nativepro.layout.DolphinThemeEngine.registerReadableIcon(iv)
                                    view.addView(iv)
                                } else {
                                    val isInButton = header.opcode == 0x20 || parentIsButton
                                    if (isInButton && view is LinearLayout) {
                                        view.gravity = android.view.Gravity.CENTER
                                    }
                                    val tv = TextView(this).apply {
                                        text = meta.text
                                        typographyBinder.apply(this, meta, view)
                                        if (isInButton && meta.textAlign == 0) {
                                            gravity = android.view.Gravity.CENTER
                                        }
                                        if (isInButton && !meta.text.contains('\n') && header.height == ComponentHeader24.WRAP_CONTENT) {
                                            maxLines = 1
                                            ellipsize = android.text.TextUtils.TruncateAt.END
                                        }
                                        layoutParams = LinearLayout.LayoutParams(
                                            ViewGroup.LayoutParams.WRAP_CONTENT,
                                            ViewGroup.LayoutParams.WRAP_CONTENT
                                        ).apply {
                                            if (isInButton) gravity = android.view.Gravity.CENTER
                                        }
                                    }
                                    view.addView(tv)
                                }
                            } else if (isInlineTextContainer && meta.text.isNotBlank()) {
                                val tv = TextView(this).apply {
                                    text = meta.text
                                    typographyBinder.apply(this, meta, view)
                                    layoutParams = LinearLayout.LayoutParams(
                                        ViewGroup.LayoutParams.WRAP_CONTENT,
                                        ViewGroup.LayoutParams.WRAP_CONTENT
                                    ).apply { rightMargin = viewFactory.dp(4) }
                                }
                                view.addView(tv)
                            }
                        }
                    }
                } else if (view is TextView && meta != null) {
                    typographyBinder.apply(view, meta, stack.peek()?.view)
                    val rxReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
                    val rxSlot = meta.targetSlot
                    if (rxReg > 0 && !meta.action.startsWith("page:")) {
                        TitanBus.rxStringSticky(rxReg, rxSlot) { str ->
                            view.post { view.text = str }
                        }
                    }
                }
                if (view is TextView && view !is EditText && meta != null && meta.action.startsWith("key:")) {
                    val keyReg = if (meta.targetReg > 0) meta.targetReg else header.regAddress
                    val keyName = meta.action.substring(4).trim()
                    if (keyName.isNotEmpty()) {
                        if (keyReg > 0) {
                            TitanBus.rxKeySticky(keyReg, keyName) { str -> view.post { view.text = str } }
                        }
                        TitanBus.rxKeySticky(0, keyName) { str -> view.post { view.text = str } }
                    }
                }
                // 6. Button & Click Wire Transmitter (never make page containers or key-bound display nodes clickable!)
                val isPageContainer = meta != null && meta.action.startsWith("page:")
                val isKeyDisplay = meta != null && meta.action.startsWith("key:")
                val isGestureOnly = meta != null && meta.action.startsWith("gesture:")
                val isVdiskTail = meta != null && meta.action.startsWith("vdisk:tail:")
                if (meta != null && (meta.action.contains("can:") || meta.action.contains("roles:"))) org.danphe.nativepro.ui.CapabilityGateHelper.register(view, meta.action, meta.isHidden != 0)
                val isCapOnly = meta != null && (meta.action.startsWith("can:") || meta.action.startsWith("roles:")) && meta.targetReg == 0 && !meta.action.contains("tx:") && !meta.action.startsWith("post:") && !meta.action.startsWith("fetch:")
                // Pure RX mirror (`<span rx={u.name}>`, no action/val) is read-only: clicking it fired tx(reg,slot,1) → text "1"
                val isRxDisplayOnly = meta != null && meta.action.isEmpty() && meta.targetVal == -1 && header.opcode != 0x20 && header.opcode != 0x27 && view !is android.widget.Button
                if (meta != null && view !is EditText && view !is android.widget.CompoundButton && !isPageContainer && !isKeyDisplay && !isVdiskTail && !isCapOnly && !isRxDisplayOnly && header.opcode != 0x32 && header.opcode != 0x36 && stack.peek()?.header?.opcode != 0x20 && (meta.targetReg > 0 || meta.action.isNotEmpty())) {
                    if (!isGestureOnly && header.opcode != 0x37) {
                        view.isClickable = true
                        view.isFocusable = true
                        if (view is ViewGroup && header.opcode == 0x20) {
                            view.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                        }
                    }
                    val isRouteCtrl = meta.targetReg == RegSymbols.REG_TAB_CTRL || meta.targetReg == 10 || meta.targetReg in RegSymbols.REG_SUB_TAB_BASE..0x055F
                    if (isRouteCtrl && meta.targetVal != -1) {
                        val capReg = if (meta.targetReg == RegSymbols.REG_TAB_CTRL) 10 else meta.targetReg
                        org.danphe.nativepro.ui.NavHighlight.capture(view, meta.targetVal, capReg)
                    }
                    if (meta.action.startsWith("card:flip:")) {
                        val cReg = meta.action.substringAfterLast(':').toIntOrNull() ?: 0
                        view.post {
                            val card = cardViewsByReg[cReg]
                            if (card != null && card.childCount >= 2) {
                                card.getChildAt(0).visibility = View.VISIBLE
                                card.getChildAt(1).visibility = View.GONE
                            }
                        }
                    }
                    // Delegate all click & gesture actions to unified ActionHandler SSOT
                    val actionHandler = org.danphe.nativepro.ui.ActionHandler(this)
                    val executeAction: () -> Unit = {
                        actionHandler.handleClickAction(view, meta, httpDriver, cardViewsByReg, formSlotsByReg)
                    }
                    val isPassiveMeta = isGestureOnly || header.opcode == 0x37 || meta.action.startsWith("anim:") || meta.action.startsWith("logic:")
                    if (!isPassiveMeta) {
                        viewFactory.applyTouchFeedback(view, header.radius)
                        view.setOnClickListener { executeAction() }
                    }
                    GestureBinder.attach(view, meta, executeAction)
                }
                if (meta != null && meta.isHidden != 0) view.visibility = View.GONE
                if (meta != null && meta.action.startsWith("logic:")) { view.visibility = View.GONE; org.danphe.nativepro.bus.TitanLogicVM.registerReactive(meta.action) }
                else if (meta != null && meta.action.startsWith("anim:")) org.danphe.nativepro.ui.TitanAnimator.bind(view, meta, header)
                // 7. Nested Page Block Registration (supports root + slot-keyed drawers/banners + nested routes)
                if (meta != null && meta.pageNum >= 0) {
                    val rawRouteReg = if (meta.targetReg > 0) meta.targetReg else 10
                    val canonicalReg = if (rawRouteReg == RegSymbols.REG_TAB_CTRL) 10 else rawRouteReg
                    if (canonicalReg == 10) {
                        if (meta.action.contains("rightrail:off")) rightRailByPage[meta.pageNum] = false
                        else if (meta.action.contains("rightrail:on")) rightRailByPage[meta.pageNum] = true
                    }
                    val rxSlot = if (canonicalReg == 10) 0 else meta.targetSlot
                    val routeKey = if (canonicalReg != 10 && rxSlot > 0) (canonicalReg shl 8) or (rxSlot and 0xFF) else canonicalReg
                    routePageViews
                        .getOrPut(routeKey) { mutableMapOf() }
                        .getOrPut(meta.pageNum) { mutableListOf() }
                        .add(view)
                    val curActive = activeRoutePage[routeKey] ?: 0
                    org.danphe.nativepro.ui.RouteLifecycleHelper.register(
                        routeKey, view, meta.action, meta.pageNum, curActive
                    )
                    if (canonicalReg == 0x0560 && (rxSlot == 0 || rxSlot == 1) && meta.pageNum == 1) {
                        view.post { org.danphe.nativepro.ui.NativeRightRail.bindContentView(view, 0x0560, rxSlot) }
                    }
                    if (registeredRouteRegs.add(routeKey)) {
                        TitanBus.rx(canonicalReg, rxSlot) { targetPage ->
                            switchRoutePage(routeKey, targetPage, pushHistory = (canonicalReg == 10))
                        }
                    }
                }
                // 8. Hierarchical Parent-Child Tree Assembly with Pinned AppBar/TabBar & NativeLeftDrawer (<aside> 0x1E)
                val isPinnedAppBar = header.opcode == 0x25
                val isPinnedTabBar = header.opcode == 0x26
                val isAsideDrawer = header.opcode == 0x1E
                if (isPinnedAppBar || isPinnedTabBar || isAsideDrawer) {
                    val slotLp = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                    view.layoutParams = slotLp
                    if (isAsideDrawer) {
                        org.danphe.nativepro.ui.NativeLeftDrawer.bindContentView(view, header.regAddress, 0)
                    } else if (isPinnedAppBar) {
                        appBarContainer.addView(view)
                        appBarContainer.visibility = View.VISIBLE
                        if (meta == null || meta.pageNum < 0) defaultAppBars.add(view)
                    } else if (header.dir == 0) {
                        // Flippable vertical TabBar (Front + Back faces): full MATCH_PARENT so flex-1 buttons never squish
                        tabBarContainer.addView(view, slotLp)
                        tabBarContainer.visibility = View.VISIBLE
                        if (meta == null || meta.pageNum < 0) defaultTabBars.add(view)
                    } else {
                        val hsv = org.danphe.nativepro.ui.ShellChromeHelper.wrapScrollableTabBar(this, view, slotLp)
                        tabBarContainer.addView(hsv)
                        tabBarContainer.visibility = View.VISIBLE
                        if (meta == null || meta.pageNum < 0) defaultTabBars.add(hsv)
                    }
                    if (stack.isNotEmpty()) {
                        val parentNode = stack.peek()
                        if (parentNode != null) {
                            parentNode.remainingChildren--
                            while (stack.isNotEmpty() && stack.peek()?.remainingChildren == 0) {
                                stack.pop()
                            }
                        }
                    }
                } else if (stack.isNotEmpty()) {
                    val parentNode = stack.peek()
                    val parentView = parentNode?.view
                    val parentHeader = parentNode?.header
                    if (parentView is ViewGroup) {
                        if (parentView is android.widget.ScrollView || parentView is androidx.core.widget.NestedScrollView) {
                            // Scroll parents wrap children in a vertical inner LinearLayout
                            // (ProViewFactory.addChildToParent); apply the same block-stretch
                            // semantics as LinearLayout parents so WRAP divs fill the width
                            // instead of collapsing to their widest intrinsic child.
                            val lp = (view.layoutParams as? LinearLayout.LayoutParams)
                                ?: LinearLayout.LayoutParams(view.layoutParams)
                            val parentG = parentHeader?.gravity ?: 0
                            val parentStretches = parentG != 1 && parentG != 3 && parentG != 4
                            val isBlockStretchOp = header.opcode in listOf(0x10, 0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1E, 0x1F, 0x24, 0x36, 0x58, 0x59, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E) ||
                                (header.opcode == 0x37 && header.dir == 1)
                            if (isBlockStretchOp && header.width == ComponentHeader24.WRAP_CONTENT && parentStretches) {
                                lp.width = ViewGroup.LayoutParams.MATCH_PARENT
                            }
                            view.layoutParams = lp
                        } else if (parentView is FrameLayout) {
                            val flp = (view.layoutParams as? FrameLayout.LayoutParams)
                                ?: FrameLayout.LayoutParams(view.layoutParams)
                            var g = 0
                            var ml = 0
                            var mt = 0
                            var mr = 0
                            var mb = 0
                            if (meta != null) {
                                if (meta.left != -9999) {
                                    g = g or Gravity.START
                                    ml = viewFactory.dp(meta.left)
                                }
                                if (meta.right != -9999) {
                                    g = g or Gravity.END
                                    mr = viewFactory.dp(meta.right)
                                }
                                if (meta.top != -9999) {
                                    g = g or Gravity.TOP
                                    mt = viewFactory.dp(meta.top)
                                }
                                if (meta.bottom != -9999) {
                                    g = g or Gravity.BOTTOM
                                    mb = viewFactory.dp(meta.bottom)
                                }
                            }
                            if (g == 0) g = Gravity.TOP or Gravity.START
                            flp.gravity = g
                            flp.setMargins(ml, mt, mr, mb)
                            view.layoutParams = flp
                        } else if (parentView is org.danphe.nativepro.layout.FlexWrapLayout) {
                            val mlp = (view.layoutParams as? ViewGroup.MarginLayoutParams)
                                ?: ViewGroup.MarginLayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                            if (header.width == ComponentHeader24.MATCH_PARENT) mlp.width = ViewGroup.LayoutParams.MATCH_PARENT
                            view.layoutParams = mlp
                        } else if (parentView is LinearLayout) {
                            val lp = (view.layoutParams as? LinearLayout.LayoutParams)
                                ?: LinearLayout.LayoutParams(view.layoutParams)
                            if (parentView.orientation == LinearLayout.HORIZONTAL) {
                                val parentBoundedW = (parentHeader != null && parentHeader.width != ComponentHeader24.WRAP_CONTENT) ||
                                    parentView.layoutParams?.width == ViewGroup.LayoutParams.MATCH_PARENT ||
                                    (parentView.layoutParams?.width ?: 0) > 0
                                if (header.flex > 0 && header.width == ComponentHeader24.WRAP_CONTENT && parentBoundedW) {
                                    lp.width = 0
                                    lp.weight = header.flex.toFloat()
                                } else if (header.flex > 0) {
                                    lp.weight = 0f
                                }
                            } else { // VERTICAL
                                val parentG = parentHeader?.gravity ?: 0
                                val parentStretches = parentG != 1 && parentG != 3 && parentG != 4
                                val isBlockStretchOp = (header.opcode in listOf(0x10, 0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1F, 0x24, 0x36, 0x58, 0x59, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E) ||
                                    (header.opcode == 0x37 && header.dir == 1)) &&
                                    !(view is org.danphe.nativepro.layout.FlexWrapLayout && header.gravity in listOf(1, 3))
                                val isNavButton = parentHeader?.opcode == 0x1D && header.opcode == 0x20
                                if (header.width == ComponentHeader24.MATCH_PARENT || header.flex > 0 || ((isBlockStretchOp || isNavButton) && header.width == ComponentHeader24.WRAP_CONTENT && parentStretches)) {
                                    lp.width = ViewGroup.LayoutParams.MATCH_PARENT
                                }
                                if (isNavButton && header.gravity == 0 && view is LinearLayout) {
                                    view.gravity = Gravity.CENTER_VERTICAL or Gravity.START
                                }
                                val parentBoundedH = parentHeader != null &&
                                    parentHeader.height != ComponentHeader24.WRAP_CONTENT &&
                                    parentView.layoutParams?.height != ViewGroup.LayoutParams.WRAP_CONTENT
                                if (header.flex > 0 && header.height == ComponentHeader24.WRAP_CONTENT && parentBoundedH) {
                                    lp.height = 0
                                    lp.weight = header.flex.toFloat()
                                } else if (header.flex > 0) {
                                    lp.weight = 0f
                                }
                            }
                            // Responsive Width Override for Wide Screens / Tablets / EV Dash
                            if (isWide && meta != null && meta.mdWidth > 0) {
                                lp.width = viewFactory.resolveWidthPx(meta.mdWidth)
                            }
                            if (parentHeader != null && parentHeader.gap > 0 && parentView.childCount > 0) {
                                if (parentView.orientation == LinearLayout.HORIZONTAL) {
                                    lp.leftMargin = Math.max(lp.leftMargin, viewFactory.dp(parentHeader.gap))
                                } else {
                                    lp.topMargin = Math.max(lp.topMargin, viewFactory.dp(parentHeader.gap))
                                }
                            }
                            view.layoutParams = lp
                        } else if (parentView is android.widget.GridLayout) {
                            viewFactory.applyGridChildLayout(view, parentView, meta, header, parentHeader)
                        }
                        // If parent is clickable button, prevent non-interactive child from stealing touches
                        if (parentView.isClickable && view !is EditText && (parentHeader?.opcode == 0x20 || meta == null || (meta.targetReg == 0 && meta.action.isEmpty()))) {
                            view.isClickable = false
                            view.isLongClickable = false
                            view.isFocusable = false
                            view.setOnClickListener(null)
                            view.setOnLongClickListener(null)
                        }
                        viewFactory.addChildToParent(parentView, view, parentHeader)
                        if (view.tag == "danphe_flip_back" && !parentView.isLongClickable) {
                            val sReg = if (parentHeader != null && parentHeader.regAddress > 0) parentHeader.regAddress else 0
                            org.danphe.nativepro.ui.BulkSelectionManager.registerSelectableView(parentView, sReg, "")
                            val longPressAction = View.OnLongClickListener {
                                org.danphe.nativepro.ui.BulkSelectionManager.onViewLongPressed(parentView, sReg, "")
                                true
                            }
                            parentView.isLongClickable = true
                            parentView.setOnLongClickListener(longPressAction)
                            fun attachFaceLongPress(v: View) {
                                if (v.tag == "danphe_flip_back") return
                                if (v is EditText || v is android.widget.Button || (v is ViewGroup && v.hasOnClickListeners() && v != parentView && v.childCount == 1 && v.getChildAt(0) is TextView)) return
                                v.isLongClickable = true
                                v.setOnLongClickListener(longPressAction)
                                if (v is ViewGroup) {
                                    for (ci in 0 until v.childCount) attachFaceLongPress(v.getChildAt(ci))
                                }
                            }
                            for (ci in 0 until parentView.childCount) {
                                attachFaceLongPress(parentView.getChildAt(ci))
                            }
                        }
                    }
                    if (parentNode != null) {
                        parentNode.remainingChildren--
                        while (stack.isNotEmpty() && stack.peek()?.remainingChildren == 0) {
                            val finished = stack.pop()
                            val fv = finished.view
                            val fh = finished.header
                            if (fv is LinearLayout && fv.orientation == LinearLayout.HORIZONTAL && fh.gravity in listOf(6, 7, 8, 9, 10, 11)) {
                                val flp = fv.layoutParams
                                val inHorizontalParent = (fv.parent as? LinearLayout)?.orientation == LinearLayout.HORIZONTAL ||
                                    fv.parent is android.widget.HorizontalScrollView
                                if (!inHorizontalParent && flp != null && flp.width == ViewGroup.LayoutParams.WRAP_CONTENT) {
                                    flp.width = ViewGroup.LayoutParams.MATCH_PARENT
                                    fv.layoutParams = flp
                                }
                                org.danphe.nativepro.ui.ShellChromeHelper.balanceJustifyBetweenRow(fv, fh.gravity, resources.displayMetrics.widthPixels)
                            }
                        }
                    }
                } else {
                    topRoots.add(view)
                }
                if ((header.opcode == 0x36 || header.opcode == 0x25 || header.opcode == 0x26 || header.opcode == 0x3C) && view is ViewGroup) {
                    val cReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
                    if (cReg > 0) {
                        cardViewsByReg[cReg] = view
                        view.post {
                            if (header.opcode == 0x25) {
                                org.danphe.nativepro.ui.BulkSelectionManager.registerAppBar(cReg, view)
                            } else if (header.opcode == 0x26) {
                                org.danphe.nativepro.ui.BulkSelectionManager.registerTabBar(cReg, view)
                            } else if (header.opcode == 0x3C) {
                                org.danphe.nativepro.ui.ModalManager.registerModalView(view, cReg, header.regAddress)
                            } else if (view.childCount == 2 && view.tag != "flipped") {
                                view.getChildAt(0).visibility = View.VISIBLE
                                view.getChildAt(1).visibility = View.GONE
                            }
                        }
                        TitanBus.bindOnce("flip:$cReg", cReg, 44) { op ->
                            if (op != RegSymbols.TARGET_FLIP) return@bindOnce
                            val doFlip = { TitanListAdapter.flipCard(view, autoEditableBack = header.opcode == 0x36) }
                            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) doFlip() else view.post(doFlip)
                        }
                    }
                }
                // Global Framework Rule: Long-press on any standalone <card> (0x36) or DB-bound <div> (0x10)
                // flips <appbar> (0x25) into Bulk Selection Mode and enables DB-level Delete.
                val isStandaloneSelectable = view is ViewGroup &&
                    (header.opcode == 0x36 || (!isPageContainer && header.opcode == 0x10 && meta != null && meta.targetReg > 0 && meta.pageNum < 0))
                if (isStandaloneSelectable) {
                    val sReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
                    val dbKey = if (meta != null && meta.action.startsWith("key:")) meta.action.substring(4).trim() else ""
                    org.danphe.nativepro.ui.BulkSelectionManager.registerSelectableView(view, sReg, dbKey)
                    view.isLongClickable = true
                    view.setOnLongClickListener {
                        org.danphe.nativepro.ui.BulkSelectionManager.onViewLongPressed(view, sReg, dbKey)
                        true
                    }
                }
                if (header.opcode == 0x32 && view is androidx.recyclerview.widget.RecyclerView) {
                    val listReg = if (meta != null && meta.targetReg > 0) meta.targetReg else header.regAddress
                    val (subHeaders, subMetas, endIdx) = TitanMetaLoader.buildListTemplates(layoutBytes, compCount, metaList, i, header.childCount)
                    skipUntilIndex = endIdx
                    if (view.layoutParams == null || view.layoutParams.height == ViewGroup.LayoutParams.WRAP_CONTENT) {
                        val lp = view.layoutParams ?: ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, viewFactory.dp(520))
                        lp.height = viewFactory.dp(520)
                        view.layoutParams = lp
                    }
                    val adapter = TitanListAdapter(this, viewFactory, listReg, subHeaders, subMetas)
                    view.adapter = adapter
                    if (meta != null && meta.action.startsWith("collection:")) {
                        val colName = meta.action.substring("collection:".length).substringBefore("|").substringBefore(":").trim()
                        if (colName.isNotEmpty()) TitanListAdapter.registerCollection(colName, adapter)
                    }
                    val gridN = viewFactory.resolveGridCols(meta)
                    if (gridN in 2..12) view.layoutManager = androidx.recyclerview.widget.GridLayoutManager(this, gridN)
                    if (listReg > 0) {
                        TitanBus.rx(listReg, 0) { _ ->
                            runOnUiThread { adapter.refreshFromDisk() }
                        }
                    }
                    if (meta != null && meta.action.startsWith("fetchlist:")) httpDriver?.executeAction(meta.action)
                    org.danphe.nativepro.ui.ListExtrasBinder.attach(view, meta)
                } else if (header.childCount > 0) {
                    if (view is ViewGroup) {
                        stack.push(HierarchyNode(view, header, header.childCount))
                    } else {
                        skipUntilIndex = TitanMetaLoader.subtreeEnd(layoutBytes, compCount, i) - 1
                    }
                }
            }
            for (root in topRoots) {
                rootContainer.addView(root)
            }
            org.danphe.nativepro.layout.DolphinThemeEngine.attachShellBackdrops(topRoots, layoutBytes, metaList)
            org.danphe.nativepro.ui.RouteLifecycleHelper.triggerInitialFetches(activeRoutePage, httpDriver)
            org.danphe.nativepro.ui.NativeRightRail.setEnabled(rightRailByPage[activeRoutePage[10] ?: 0] ?: appRightRailDefault)
            val routes10 = routePageViews[10]?.entries?.sortedBy { it.key }?.joinToString(",") { "${it.key}:${it.value.size}" } ?: "none"
            postDevLog("LAYOUT_OK custom=${customLayoutBytes != null} comps=$compCount meta=${metaList.size} roots=${topRoots.size} pages10=[$routes10] active=${activeRoutePage[10] ?: 0}")
            Log.i("DanphePro", "Rendered $compCount native components in hierarchical tree at 120 FPS!")
        } catch (e: Exception) {
            postDevLog("LAYOUT_ERR: ${e.javaClass.simpleName}: ${e.message} @ ${e.stackTrace.firstOrNull()}")
            Log.e("DanphePro", "Error rendering layout: ${e.message}", e)
        }
    }
    private fun switchRoutePage(routeReg: Int, targetPage: Int, pushHistory: Boolean = true) {
        val canonicalReg = if (routeReg == RegSymbols.REG_TAB_CTRL) 10 else routeReg
        runOnUiThread {
            if (canonicalReg == 10) {
                org.danphe.nativepro.ui.NativeLeftDrawer.close(notifyBus = false)
            }
            val prevPage = activeRoutePage[canonicalReg] ?: 0
            if (canonicalReg == 10 && prevPage == targetPage) {
                return@runOnUiThread
            }
            if (pushHistory && prevPage != targetPage) {
                navHistory.addLast(canonicalReg to prevPage)
                if (navHistory.size > 32) navHistory.removeFirst()
            }
            activeRoutePage[canonicalReg] = targetPage
            org.danphe.nativepro.ui.NavHighlight.apply(targetPage, canonicalReg)
            if (canonicalReg == 10) {
                postDevLog("ROUTE_SWITCH reg=10 from=$prevPage to=$targetPage")
                mainScrollView.scrollTo(0, 0)
            }
            val pages = routePageViews[canonicalReg]
            if (pages != null) {
                val regId = if (canonicalReg > 0xFFFF) (canonicalReg ushr 8) else canonicalReg
                val slotId = if (canonicalReg > 0xFFFF) (canonicalReg and 0xFF) else 0
                val isNativeDrawer = (regId == 0x0560 || regId == 0x0561 || regId == 0x0562) && pages.containsKey(1)
                if (isNativeDrawer) {
                    val sheetView = pages[1]?.lastOrNull()
                    pages[0]?.forEach { it.visibility = if (targetPage == 0) View.VISIBLE else View.GONE }
                    if (sheetView != null) {
                        val isTop = (regId == 0x0562) || (regId == 0x0560 && slotId == 3)
                        val isBottom = (regId == 0x0561) || (regId == 0x0560 && slotId == 2)
                        postDevLog("DRAWER_ROUTE regId=0x${regId.toString(16)} slot=$slotId page=$targetPage top=$isTop bottom=$isBottom")
                        when {
                            isTop -> if (targetPage == 1) org.danphe.nativepro.ui.NativeTopRail.showBoundView(sheetView, regId, slotId) else org.danphe.nativepro.ui.NativeTopRail.close(notifyBus = false)
                            isBottom -> if (targetPage == 1) org.danphe.nativepro.ui.NativeBottomSheet.showBoundView(sheetView, regId, slotId) else org.danphe.nativepro.ui.NativeBottomSheet.close(notifyBus = false)
                            else -> if (targetPage == 1) org.danphe.nativepro.ui.NativeRightRail.showBoundView(sheetView, regId, slotId) else org.danphe.nativepro.ui.NativeRightRail.close(notifyBus = false)
                        }
                    }
                } else {
                    if (regId in 0x0560..0x0562) postDevLog("DRAWER_ROUTE non-native page=$targetPage keys=${pages.keys}")
                    org.danphe.nativepro.ui.RouteLifecycleHelper.applySwitch(canonicalReg, targetPage, httpDriver)
                }
                if (canonicalReg == 10) {
                    val hasCustomAppBar = org.danphe.nativepro.ui.RouteLifecycleHelper.hasVisibleInParent(canonicalReg, targetPage, appBarContainer)
                    val hasCustomTabBar = org.danphe.nativepro.ui.RouteLifecycleHelper.hasVisibleInParent(canonicalReg, targetPage, tabBarContainer)
                    defaultAppBars.forEach { it.visibility = if (hasCustomAppBar) View.GONE else View.VISIBLE }
                    defaultTabBars.forEach { it.visibility = if (hasCustomTabBar) View.GONE else View.VISIBLE }
                    org.danphe.nativepro.ui.NativeRightRail.setEnabled(rightRailByPage[targetPage] ?: appRightRailDefault)
                }
            }
            TitanBus.tx(RegSymbols.REG_NAV_STATUS, 0, targetPage)
            TitanBus.tx(RegSymbols.REG_NAV_STATUS, 1, navHistory.size)
            TitanBus.tx(RegSymbols.REG_NAV_STATUS, 2, if (navHistory.isNotEmpty()) 1 else 0)
        }
    }
    private fun popRouteHistory(): Boolean {
        if (org.danphe.nativepro.ui.ShellChromeHelper.closeTopOverlayIfOpen()) return true
        val openDrawer = activeRoutePage.entries.firstOrNull { it.key != 10 && it.value == 1 }?.key
        if (openDrawer != null) {
            switchRoutePage(openDrawer, 0, pushHistory = false)
            return true
        }
        if (navHistory.isEmpty()) return false
        val (prevReg, prevPage) = navHistory.removeLast()
        switchRoutePage(prevReg, prevPage, pushHistory = false)
        return true
    }
    private fun setupOptocouplerNavigation() {
        TitanBus.rx(RegSymbols.REG_TAB_CTRL, 0) { targetPage ->
            switchRoutePage(10, targetPage, pushHistory = true)
        }
        if (registeredRouteRegs.add(10)) {
            TitanBus.rx(10, 0) { targetPage ->
                switchRoutePage(10, targetPage, pushHistory = true)
            }
        }
        TitanBus.rx(RegSymbols.REG_NAV_CTRL, 0) { cmd ->
            when (cmd) {
                2 -> popRouteHistory() // POP
                5 -> { // POP_TO_ROOT
                    navHistory.clear()
                    switchRoutePage(10, 0, pushHistory = false)
                }
            }
        }
    }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!popRouteHistory()) {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }
    private val HARDWARE_PERMS_REQUEST_CODE = HardwarePermissionGate.REQUEST_CODE
    private fun requestHardwarePermissions() = HardwarePermissionGate.request(this)
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == HARDWARE_PERMS_REQUEST_CODE) {
            try { locationDriver?.forceRestart() } catch (_: Throwable) {}
            try { connectivityDriver?.initialize() } catch (_: Throwable) {}
            try { sensorDriver?.initialize() } catch (_: Throwable) {}
        }
    }
    fun handleCardCrudAction(action: String) =
        org.danphe.nativepro.ui.ShellChromeHelper.handleCardCrudAction(this, action, cardViewsByReg, formSlotsByReg)
    private fun setupScrollTelemetry(scrollView: ScrollView) =
        org.danphe.nativepro.ui.ShellChromeHelper.setupScrollTelemetry(scrollView, rootContainer)
    override fun onNewIntent(intent: android.content.Intent?) {
        super.onNewIntent(intent)
        org.danphe.nativepro.drivers.NotificationDriver.applyLaunchRoute(intent)
        intent?.data?.let { uri -> org.danphe.nativepro.ui.DolpPasteLoader.handleIncomingUri(this, uri) }
    }
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (org.danphe.nativepro.ui.DolpPasteLoader.onActivityResult(this, requestCode, resultCode, data)) return
        if (org.danphe.nativepro.drivers.TitanVdiskManager.onActivityResult(this, requestCode, resultCode, data)) return
        org.danphe.nativepro.ui.ShellChromeHelper.handlePickedMedia(this, requestCode, resultCode, data)
    }
}