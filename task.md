# 🦚 Danphe Universal Panel OS & `.dolp` Business Architecture Plan (`task.md`)

## 🎯 Product Vision & Commercial Model
- **Hardware Target (`>= 5 kVA` Panels & Industrial HMI):** Standard **2-DIN (`178×100 mm`) Android Car Stereo Head Units** (`armeabi-v7a` / `arm64-v8a`, `minSdk 26`, 12V DC, IPS Touch, Built-in Speaker + USB Host + Wi-Fi) mounted directly in electrical panel doors.
- **Low-Cost Tier (`< 5 kVA` Home UPS / Micro Nodes):** Wi-Fi/BLE ESP8266 `SISO` streaming to customer phone/browser (`danphe-web`) or optional mini touch display via [`TitanLvglCompiler.js`](file:///d:/danphe-web/src/compiler/TitanLvglCompiler.js).
- **Business Model ("Install Runtime Once, Sell `.dolp` Bundles"):**
  - **Stereo Runtime (`Danphe Panel OS` APK):** Pre-installed once with Generic Native Engine + Drivers + Starter Free Demo. Never needs app-specific rebuilds.
  - **Commercial Software Sold = `20–50 KB` `.dolp` App Files (Signed & Device-Locked):**
    - `solar_hybrid.dolp` (Solar + Grid SCADA — Reference Parity Target)
    - `ats_amf.dolp` (Grid ↔ DG Auto Transfer Switch HMI)
    - `apfc_12step.dolp` (Automatic Power Factor Capacitor Bank HMI)
    - `mcc_motor.dolp` (3-Phase Motor Control & Pump Feeder HMI)
    - `ups_dsp_sinewave.dolp` (`5 kVA–100 kVA+` DSP Sinewave UPS Smart HMI, paired over UART/RS-485 from the UPS DSP controller)

---

## 🔒 Non-Negotiable Architecture Rules
1. **Strict Zero-Hardcode Boundary:** `D:\danphe-native-pro` and `D:\danphe-web` MUST NEVER contain domain names or hardware constants (`solar`, `inverter`, `ats`, `ups`, `huawei`, `sungrow`, fixed IPs, COM ports, or register maps).
2. **Pure Native & Ultra-Small APK (No WebView, No QuickJS, No Heavy Chart SDKs):**
   - Zero Chromium/WebView runtime overhead, zero third-party chart libraries (no MPAndroidChart/ECharts).
   - Pure `android.graphics.Canvas` / `Path` / `Paint` + `RecyclerView` with zero `onDraw` object allocations (`minifyEnabled true`, `shrinkResources true`, C++ `-Os` in [`build.gradle`](file:///d:/danphe-native-pro/android/app/build.gradle#L18-L55)).
   - Android Stereo tuning: `1024x600` / `1280x720` landscape responsive layout, >= `44dp` touch targets, `< 35 MB` runtime RAM target.
3. **100% Web ↔ `.dolp` UI & Logic Parity:** Every screen, chart, table, flow schematic, dynamic setup form, and KPI/alarm rule compiles from one JSX + JS source to identical Web UI and Pure Native `.dolp`.

---

## 📁 Verified Repository & File Map

### A. Framework Core — `D:\danphe-web` (Compiler + JS→Opcode + Web Engine + Runtime)
- **Protocol & Compilation:**
  - [`DolphinBinaryProtocol.js`](file:///d:/danphe-web/src/protocol/DolphinBinaryProtocol.js) — `.dolp` v2.0 header, screen table, 24-byte component blocks, hotpatch commands, signature extension
  - [`BinaryEmitter.js`](file:///d:/danphe-web/src/compiler/BinaryEmitter.js) — 24-byte component binary encoder (`opcode` range `0x10..0x74`)
  - [`TitanCompiler.js`](file:///d:/danphe-web/src/compiler/TitanCompiler.js) — JSX AST → 24-byte binary + metadata table compiler
  - [`DolphinCompiler.js`](file:///d:/danphe-web/src/compiler/DolphinCompiler.js) — UI compiler & alignment pipeline
  - [`buildBundle.js`](file:///d:/danphe-web/src/cli/helpers/buildBundle.js) — `.dolp` bundler & register table emitter
  - `D:\danphe-web\src\compiler\TitanLogicCompiler.js` *(new)* — Full JS → `TitanLogicVM` & `DrawVM` opcode compiler
- **Web SSR + Live SSE Engine:**
  - [`DolphinWebEngine.js`](file:///d:/danphe-web/src/web/DolphinWebEngine.js) & [`WebCSS.js`](file:///d:/danphe-web/src/web/WebCSS.js)
- **Hardware & Server Runtime:**
  - [`ModbusBridge.js`](file:///d:/danphe-web/src/protocol/ModbusBridge.js), [`DolphinRuntime.js`](file:///d:/danphe-web/src/runtime/DolphinRuntime.js), [`DevServer.js`](file:///d:/danphe-web/src/runtime/DevServer.js)

### B. Pure Native Android Runtime — `D:\danphe-native-pro` (Stereo HMI OS)
- **Binary Layout, Metadata & Matchers:**
  - [`ComponentHeader24.kt`](file:///d:/danphe-native-pro/core-android/layout/ComponentHeader24.kt)
  - [`HtmlTagMatcher.kt`](file:///d:/danphe-native-pro/core-android/layout/HtmlTagMatcher.kt) — Current `0x10..0x4A`, new generic `0x58..0x5E`
  - [`ProViewFactory.kt`](file:///d:/danphe-native-pro/core-android/layout/ProViewFactory.kt)
  - [`TitanMetaLoader.kt`](file:///d:/danphe-native-pro/core-android/layout/TitanMetaLoader.kt)
  - [`TitanListAdapter.kt`](file:///d:/danphe-native-pro/core-android/layout/TitanListAdapter.kt)
- **Register Bytecode VM, Hotpatch & Native Hardware Drivers:**
  - [`TitanLogicVM.kt`](file:///d:/danphe-native-pro/core-android/bus/TitanLogicVM.kt) — Existing opcodes `1..19`, extend `20..29`
  - [`TitanHotpatchReceiver.kt`](file:///d:/danphe-native-pro/core-android/bus/TitanHotpatchReceiver.kt)
  - [`Dolphin64Codec.kt`](file:///d:/danphe-native-pro/core-android/bus/Dolphin64Codec.kt) & [`Dolphin64Client.kt`](file:///d:/danphe-native-pro/core-android/bus/Dolphin64Client.kt)
  - [`UsbSerialDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/UsbSerialDriver.kt) — USB OTG CH340/FT232/CP2102 RS-485/UART bridge
  - [`AudioDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/AudioDriver.kt) — Stereo speaker voice/alarm audio alerts
  - [`KeystoreDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/KeystoreDriver.kt) — Hardware-bound `.dolp` license verification
  - [`DanpheThorVGBridge.kt`](file:///d:/danphe-native-pro/core-android/vector/DanpheThorVGBridge.kt) & [`ThorVGCanvasView.kt`](file:///d:/danphe-native-pro/core-android/vector/ThorVGCanvasView.kt)
  - [`FormControlBinder.kt`](file:///d:/danphe-native-pro/core-android/ui/FormControlBinder.kt) & [`ActionHandler.kt`](file:///d:/danphe-native-pro/core-android/ui/ActionHandler.kt)
  - [`MainActivity.kt`](file:///d:/danphe-native-pro/android/app/src/main/java/org/danphe/nativepro/app/MainActivity.kt) & [`build.gradle`](file:///d:/danphe-native-pro/android/app/build.gradle)

### C. Consumer Domain App #1 — `D:\danphe-solar-app` (Proof-of-Parity Reference)
- JSX Pages: [`app.jsx`](file:///d:/danphe-solar-app/app.jsx), [`DashboardPage.jsx`](file:///d:/danphe-solar-app/pages/DashboardPage.jsx), [`GridComparePage.jsx`](file:///d:/danphe-solar-app/pages/GridComparePage.jsx), [`DeviceExplorerPage.jsx`](file:///d:/danphe-solar-app/pages/DeviceExplorerPage.jsx), [`AlarmTicketPage.jsx`](file:///d:/danphe-solar-app/pages/AlarmTicketPage.jsx), [`PlantDetailPage.jsx`](file:///d:/danphe-solar-app/pages/PlantDetailPage.jsx), [`AnalyticsPage.jsx`](file:///d:/danphe-solar-app/pages/AnalyticsPage.jsx), [`CommissioningPage.jsx`](file:///d:/danphe-solar-app/pages/CommissioningPage.jsx)
- Runtime & Templates: [`server.js`](file:///d:/danphe-solar-app/server.js), [`solar_dolphin.js`](file:///d:/danphe-solar-app/solar_dolphin.js), [`solar_presets.js`](file:///d:/danphe-solar-app/solar_presets.js), [`app.logic.js`](file:///d:/danphe-solar-app/app.logic.js)
- Temporary Web DOM Scripts (to retire once Phase 4 completes): [`iot-svg.js`](file:///d:/danphe-solar-app/assets/iot-svg/iot-svg.js), [`solar-svg.js`](file:///d:/danphe-solar-app/assets/iot-svg/solar-svg.js), [`solar-live-mount.js`](file:///d:/danphe-solar-app/assets/iot-svg/solar-live-mount.js), [`solar-data-tables.js`](file:///d:/danphe-solar-app/assets/iot-svg/solar-data-tables.js), [`solar-modbus-studio.js`](file:///d:/danphe-solar-app/assets/iot-svg/solar-modbus-studio.js)

---

## 🔧 Generic Binary Opcode Allocation (`0x58..0x5E`) & Full JS → Opcode Contract

### Part 1: Generic UI & Draw Opcodes

| Opcode | JSX Tag | Generic Data Props | Web Renderer (`danphe-web`) | Native Renderer (`danphe-native-pro`) |
| :--- | :--- | :--- | :--- | :--- |
| `0x58` | `<gauge>` | `rx`, `min`, `max`, `target`, `unit`, `variant` (`semi \| ring \| needle`), `thresholds`, `tx` | Offline SVG Gauge | `NativeGaugeView` (`Canvas` Arc/Needle + Register Sync) |
| `0x59` | `<chart>` | `type` (`line \| area \| bar \| stacked \| donut \| band \| heatmap \| xy`), `rx`, `channels`, `limits`, `unit`, `tx` | Interactive SVG Chart + SVG Export | `NativeChartView` (`Canvas` 60fps + Touch Inspect) |
| `0x5A` | `<data-table>` | `columns`, `rx`, `searchable`, `filters`, `defaultSort`, `tx` | `.solar-table` + Search + Sort + CSV | `NativeDataTableView` (`EditText` Search + Chips + Sort + `RecyclerView`) |
| `0x5B` | `<flow-graph>` | `nodes`, `edges`, `rx`, `tx` | Animated SVG Schematic | `NativeFlowGraphView` (`Canvas` Bidirectional Animated Flow) |
| `0x5C` | `<metric-matrix>` | `items` / `rx`, `thresholds`, `tx` | Status Bar Grid | `NativeMetricMatrixView` (Capacitor/String/Motor Health Bars) |
| `0x5D` | `<schema-form>` | `fields` / `rx`, `action`, `valuesRx` | HTML Schema Form | `NativeSchemaFormView` (`FormControlBinder` + Repeatable Rows) |
| `0x5E` | `<draw-vm>` | `ops` (draw bytecode), `rx`, `viewBox`, `tx` | SVG Draw Stream | `NativeDrawBytecodeView` (`Canvas` Draw Micro-VM — new graphics with 0 APK rebuild) |

### Part 2: Full JS → Bytecode Opcodes (`TitanLogicVM.kt`)
- **Existing (`1..19`):** `OP_PUSH_INT` .. `OP_JMP`.
- **New Generic Extensions (`20..29`):**
  - `20: OP_PUSH_FIXED` (scaled `x1000` decimal math: PR %, PF `0.99`, kWh, Volts)
  - `21: OP_LOAD_STR` / `22: OP_STORE_STR` (string slot read/write)
  - `23: OP_ARR_LEN` / `24: OP_ARR_GET` (timeseries/array lookup)
  - `25: OP_CLAMP` / `26: OP_SCALE` (`min/max/linear scale`)
  - `27: OP_TRIG_SIN` (fixed-point LUT `sin` for sinewave/needle/sun-arc math)
  - `28: OP_FMT_NUM` (format scaled number + unit directly to text slot)
  - `29: OP_EMIT_TX` (trigger generic action / audio voice alert / navigation / coil write)
- **Canvas Draw Micro-VM Opcodes (inside `0x5E <draw-vm>`):**
  - `DRAW_COLOR`, `DRAW_STROKE`, `DRAW_LINE`, `DRAW_RECT`, `DRAW_CIRCLE`, `DRAW_ARC`, `DRAW_PATH_BEGIN/PT/END`, `DRAW_TEXT`, `DRAW_BIND_REG` (zero-GC `onDraw` register interpolation).

---

## ✅ Work Plan & Execution Checklist

### Phase 1: Binary Spec & Full JS → Opcode Compiler (`danphe-web` ↔ `danphe-native-pro`)
- [x] **1.1 Binary Spec:** Define compact v2.x/v3.x meta payloads for `0x58..0x5E` in [`DolphinBinaryProtocol.js`](file:///d:/danphe-web/src/protocol/DolphinBinaryProtocol.js) and [`ComponentHeader24.kt`](file:///d:/danphe-native-pro/core-android/layout/ComponentHeader24.kt).
- [x] **1.2 `TitanLogicCompiler.js`:** Build JS AST → `TitanLogicVM` (`1..29`) + `DrawVM` (`DRAW_*`) bytecode compiler for KPIs, fault interlocks (ATS delay, overload trip), waveform math, and `onClick` logic.
- [x] **1.3 Emit Opcodes in Compiler:** Update [`TitanCompiler.js`](file:///d:/danphe-web/src/compiler/TitanCompiler.js), [`DolphinCompiler.js`](file:///d:/danphe-web/src/compiler/DolphinCompiler.js), [`BinaryEmitter.js`](file:///d:/danphe-web/src/compiler/BinaryEmitter.js).
- [x] **1.4 Upgrade [`TitanLogicVM.kt`](file:///d:/danphe-native-pro/core-android/bus/TitanLogicVM.kt) (`20..29`) & Binary Stream Sync:** Extend stack VM + ensure `Dolphin64Client.kt` and `DolphinWebEngine.js` stream numeric + timeseries array registers uniformly.

### Phase 2: Pure Native Views & Android Stereo HMI Shell (`D:\danphe-native-pro`)
- [x] **2.1 Factory Wiring:** Register `0x58..0x5E` in [`HtmlTagMatcher.kt`](file:///d:/danphe-native-pro/core-android/layout/HtmlTagMatcher.kt) & [`ProViewFactory.kt`](file:///d:/danphe-native-pro/core-android/layout/ProViewFactory.kt) with clean hot-patch teardown.
- [x] **2.2 `NativeDrawBytecodeView.kt` (`0x5E`):** Zero-allocation `Canvas` draw micro-VM (`DRAW_*` + live `DRAW_BIND_REG`).
- [x] **2.3 `NativeGaugeView.kt` (`0x58`):** Semi, Ring, and Needle dial with color thresholds, target tick, tap toggle.
- [x] **2.4 `NativeChartView.kt` (`0x59`):** `line` (incl. DSP Sinewave oscillogram), `area`, `bar`, `stacked`, `donut`, `band`, `heatmap`, `xy` with touch scrub tooltip & legend toggles.
- [x] **2.5 `NativeDataTableView.kt` (`0x5A`):** Header sort (`▲/▼`), live search, filter chips, status pills, `RecyclerView` via [`TitanListAdapter.kt`](file:///d:/danphe-native-pro/core-android/layout/TitanListAdapter.kt).
- [x] **2.6 `NativeFlowGraphView.kt` (`0x5B`), `NativeMetricMatrixView.kt` (`0x5C`) & `NativeSchemaFormView.kt` (`0x5D`):** Generic flow diagrams (Solar/ATS/Pump), matrix health bars (Strings/APFC Steps/Motors), and schema-driven setup forms.
- [x] **2.7 Stereo Kiosk, Voice Alert & USB-RS485 Runtime:**
  - `BOOT_COMPLETED` auto-launch + PIN-locked Kiosk mode + idle screen dim schedule in [`MainActivity.kt`](file:///d:/danphe-native-pro/android/app/src/main/java/org/danphe/nativepro/app/MainActivity.kt).
  - Spoken alarm/fault notifications via [`AudioDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/AudioDriver.kt).
  - Local `Modbus RTU` / UART (`CH340/FT232`) direct panel bridge over [`UsbSerialDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/UsbSerialDriver.kt).

### Phase 3: `.dolp` Commercial Licensing & Delivery Security
- [x] **3.1 Signed & Device-Locked `.dolp`:** Add signature/HMAC block support in [`DolphinBinaryProtocol.js`](file:///d:/danphe-web/src/protocol/DolphinBinaryProtocol.js) + verify against hardware device ID / keystore in [`KeystoreDriver.kt`](file:///d:/danphe-native-pro/core-android/drivers/KeystoreDriver.kt).
- [x] **3.2 License Tiers inside Runtime APK:** Built-in Free Starter Demo mode vs unlocked commercial `.dolp` loader (via USB OTG stick, LAN push, or Cloud).

### Phase 4: Web Engine Parity (`D:\danphe-web`)
- [x] **4.1 Promote `0x58..0x5E` in [`DolphinWebEngine.js`](file:///d:/danphe-web/src/web/DolphinWebEngine.js):** Render identical interactive SVG/Table/Form views + SSE auto-binding on Web without needing external DOM scripts.
- [x] **4.2 Layout Token Parity in [`WebCSS.js`](file:///d:/danphe-web/src/web/WebCSS.js):** Align dark/light theme colors, spacing, and `1024x600` landscape grid density with Android `ProViewFactory.kt`.

### Phase 5: Reference Parity Migration & Multi-Panel `.dolp` Catalog
- [x] **5.1 Migrate `D:\danphe-solar-app`:** Convert [`DashboardPage.jsx`](file:///d:/danphe-solar-app/pages/DashboardPage.jsx), [`GridComparePage.jsx`](file:///d:/danphe-solar-app/pages/GridComparePage.jsx), [`DeviceExplorerPage.jsx`](file:///d:/danphe-solar-app/pages/DeviceExplorerPage.jsx), [`AlarmTicketPage.jsx`](file:///d:/danphe-solar-app/pages/AlarmTicketPage.jsx), [`PlantDetailPage.jsx`](file:///d:/danphe-solar-app/pages/PlantDetailPage.jsx), [`AnalyticsPage.jsx`](file:///d:/danphe-solar-app/pages/AnalyticsPage.jsx), [`CommissioningPage.jsx`](file:///d:/danphe-solar-app/pages/CommissioningPage.jsx) to pure `0x58..0x5E` JSX primitives; retire `solar-live-mount.js` DOM hacks.
- [x] **5.2 Zero-Hardcode CI Audit:** Automated check asserting `D:\danphe-native-pro` and `D:\danphe-web` contain zero domain strings (`solar`, `huawei`, `sungrow`, `ats`, `ups`, etc.).
- [x] **5.3 Expand `.dolp` Product Line (Optional Templates after Solar Parity):**
  - `ats_amf.dolp` (Grid ↔ DG ATS), `apfc_12step.dolp` (12-Step PF Panel), `mcc_motor.dolp`, `ups_dsp_sinewave.dolp` (`>= 5 kVA` UART/Modbus HMI).

### Phase 6: Verification, Release APK Size Gate & Stereo Bench Tests
- [x] **6.1 `danphe-web` Test Suite:** Unit tests for `TitanLogicCompiler`, `0x58..0x5E` `.dolp` roundtrip, Web parity, plus existing runtime/Modbus/hardening suites.
- [x] **6.2 `danphe-native-pro` Build & Size Gate:** `./gradlew test` + `./gradlew assembleRelease` checking `armeabi-v7a` / `arm64-v8a` APK size stays minimal and RAM stays `< 35 MB`.
- [x] **6.3 Side-by-Side Web vs Landscape `1024x600` Android Stereo Visual + Live Hardware Test (`COM4` / USB-RS485):** Verify identical UI, voice alerts, Modbus Studio probe, and signed `.dolp` loading.

---

## 🔄 Phase 7: Real-Phone Framework Parity & Handoff (Active Next Step)
> **Rule:** Never modify `D:\danphe-solar-app` for layout/UI workarounds — fix all Web ↔ Android differences cleanly inside `D:\danphe-native-pro` and `D:\danphe-web` frameworks.

- [x] **7.1 Touch, Ripple, Drawer, AppBar & Gauge Framework Fixes (`v721`, `2.50.0`):**
  - Restored `D:\danphe-solar-app\app.jsx` cleanly; moved `<button>` row default (`dir=1, gap=6`), `lg:flex-row`, and `target="web"`/`target="native"` filtering into `Titan24ByteEncoder.js`, `TitanJSXCompiler.js`, and `DolphinWebEngine.js`.
  - Fixed Android touch interception on text children (`0x20` `onInterceptTouchEvent = true`), `RippleDrawable` + `StateListAnimator` press feedback, `<nav>` button width stretch (`MainActivity.kt`), `HandlerThread` `SensorDriver`, `NativeGaugeView` card bg/border, and `NativeFlowGraphView` visibility-gated animator.
- [x] **7.2 Remaining Real-Phone Visual Parity vs Web (`http://localhost:7080`):**
  - Restart Solar servers when resuming (`cd D:\danphe-solar-app; node server.js 7080 7081` and stop `danphe-telecom` `:9090` before starting `cd D:\danphe-native-pro; node bin/danphe-pro.js dev D:\danphe-solar-app\app.jsx`).
  - Walk through remaining real-phone UI/layout parity feedback with the user (Overview SVG gauges, charts, drawer sizing/routing, cards, dark/light styling) and fix purely in framework Kotlin/JS (`D:\danphe-native-pro` / `D:\danphe-web`).
  - ✅ **Walkthrough verified 2026-12-17 (emulator-5554, `danphe_pixel`, APK v9999 + native dev 9090/9091):** Login layout, tab-strip scroll + active highlight, Overview KPI live values (P/GHI/PR updating via TelemetryBridge), 0x58 gauges (ring/semi/needle + target ticks), 0x59 area chart (AREA/LINE/BAR), 0x5E draw-vm sun arc, 0x5B flow-graph nodes inside cards, Devices 0x59 I-V chart + 0x5C string matrix (S7 zero-current highlighted), drawer sizing/routing (brand/plant/nav/operator), Settings page reachability. No framework code changes needed; dark glass theme parity intact (light-theme engine previously verified Session 26).
- [ ] **7.3 Final Release Verification:** Re-run `D:\danphe-native-pro\android\gradlew.bat testDebugUnitTest assembleDebug assembleRelease` and JS parity/Zero-Hardcode tests before shipping.
