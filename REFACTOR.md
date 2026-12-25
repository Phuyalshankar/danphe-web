# 🦚 Danphe Framework Official Register Refactoring Plan (`danphe-web` + `danphe-native-pro`)

> **Status:** Verified Against Existing Register Map (Zero New Registers Invented)  
> **Goal:** Remove redundant string-based `action="..."` / `target="..."` / pipe (`|`) runtime parsing across `danphe-web` and `danphe-native-pro` by wiring every driver and compiler pass directly to the **already-existing Official 16-Bit Registers**, **without breaking existing JSX syntax**.

---

## 1. Core Design Principles (Non-Negotiable)

0. **Supreme SSOT — `D:\titan-bus` (`include/titan_registers.h` & `ai.md`):**
   - *"DATA IS ALWAYS AND EXCLUSIVELY HANDLED BY TITAN-BUS."*
   - **Zero Magic Numbers:** All JS/Kotlin files must import symbols from `TitanRegisters.js` / `RegSymbols.kt` (1:1 with `D:\titan-bus\include\titan_registers.h`).
   - **Analog Byte Channels (`0x4000–0x44FF`, `UINT8 0..255`):** Sliders, volume, opacity, color grading, PWM dimmers, and gauges MUST use the `0x4000–0x44FF` Analog Bank (`bus:analog:<reg>:<0..255>` with strict `0..255` clamping).
   - **Animation Registers (`0x4700–0x4704`, `REG_ANIM_*`):** Lower motion/animation attributes into `REG_ANIM_STAGE/OPCODE/DURATION/EASING/TARGET` instead of string `anim:` payloads.
   - **Keypad Registers (`1000–1002`, `REG_KEYPAD_*`):** Dial buffer & key events map to `REG_KEYPAD_DIAL_BUFFER (1000)` / `REG_KEYPAD_LAST_KEY (1001)`.
   - **No Massive Monolithic JS Files (`ai.md` Rule 4):** Split oversized JS files (`DolphinWebEngine.js` 2,991L, `DevServer.js` 2,584L, `AndroidBuilder.js` 1,624L) into clean modular controllers.
1. **Zero New Registers Needed:**
   - Full audit of `TitanRegisters.js`, `RegisterDomainBinder.js`, `RegSymbols.kt`, and `core-android/` proved that **every panel, modal, theme, nav, QR, device, bulk, and auth register ALREADY EXISTS** in the official Master Register Map.
   - We do **not** invent new addresses; we remove the redundant `action.startsWith(...)` layer that was mistakenly added on top of existing registers.
2. **Same JSX Syntax (Zero Breaking Changes):**
   - Pure register syntax (`rx={drawer.right}`, `tx={drawer.right}`, `rx={drawer.bottom}`, `rx={drawer.top}`, `rx={drawer.left}`, `tx={modal.state}`, `tx={nav.current}`) is the **primary official syntax** and already works.
   - Legacy string syntax (`action="rail:open"`, `action="sheet:open"`, `action="modal:open"`, `action="nav:back"`, `action="theme:dark"`, `action="qr:scan"`, `action="device:find"`, `action="bulk:delete"`) is lowered **at compile-time** inside `danphe-web` into the exact same `(reg, slot, val)` binary wire instructions.
3. **Zero-Allocation Runtime (Android, Web, TV Box, ESP32/LVGL):**
   - No runtime `startsWith()`, no `split('|')`, no Regex, no JSON in hot click/list paths.
4. **Strict CI & Modularity Limits:**
   - Every source file `<= 1000` lines (`MainActivity.kt` stays untouched at `<= 997` lines).
   - `types/*.d.ts <= 300` lines.
   - `-Prtc=false` must always compile cleanly with 0 bytes of `packs/titan-rtc`.
   - Every phase must pass:
     - `danphe-web`: `npm test`
     - `danphe-native-pro`: `node test/run_all_tests.js` + `compileDebugKotlin -Prtc=false` + `assembleDebug`

---

## 2. Verified Audit Table — Existing Official Registers vs Redundant String Actions

| Legacy String Action | Already-Existing Official Register | Hex | Verified Source | Current Gap |
|---|---|---|---|---|
| `rail:` / `sheet:` / `toprail:` / `drawer:` / `aside:` | `drawer.*` (`drawer.right`, `drawer.bottom`, `drawer.top=0x0562`, `drawer.left=0x0563`) | `0x0560–0x0563` | `TitanRegisters.js:L472`, `RegisterDomainBinder.js:L265`, `NativeRightRail.kt`, `NativeBottomSheet.kt`, `NativeTopRail.kt`, `NativeLeftDrawer.kt` | Panels already bind `boundReg`, but redundant `handleAction(String)` + `ActionHandler.kt` string branches still exist |
| `modal:` | `REG_MODAL_CTRL` / `REG_MODAL_TEXT` | `0x0520` / `0x0521` | `ModalManager.kt:L20-L108`, `RegisterDomainBinder.js:L240` | `ModalManager` already subscribes to `0x0520`; string `modal:*` branch in `ActionHandler.kt` is redundant |
| `nav:back` | `REG_NAV_CTRL` (`slot=0, val=2` = POP) | `0x0500` | `RegSymbols.kt:L145`, `ActionHandler.kt:L168` | Can lower directly at compile-time to `(0x0500, 0, 2)` |
| `theme:` / `theme::` | `SYS_THEME_MODE` | `0x000C` | `TitanRegisters.js:L22` | `DolphinThemeEngine.kt` needs `TitanBus.rx(0x000C, 0)` subscription |
| `bulk:` | `TARGET_FLIP` / `TARGET_DELETE` / `TARGET_BATCH` | `0x00E1` / `0x00E3` / `0x00EF` | `TitanRegisters.js:L43-L57`, `BulkSelectionManager.kt:L34-L35` | `BulkSelectionManager` should subscribe to `0x00EF` (`TARGET_BATCH`) command slots |
| `qr:scan / pair / generate` | `BARCODE_SCANNER` | `0x0179` | `RegSymbols.kt:L66`, `TitanQrEngine.kt:L27-L129` | `TitanQrEngine` publishes to `0x0179` slots `0/1`; needs `rx(0x0179, 2)` command trigger |
| `device:info` | `REG_DEVICE_INFO` | `0x00A0` | `RegSymbols.kt:L93`, `TitanDeviceManager.kt:L17` | `TitanDeviceManager` publishes to `0x00A0`; needs `rx(0x00A0, 0)` refresh trigger |
| `device:find` | `REG_DEV_DEVICES` | `0x00A2` | `RegSymbols.kt:L94`, `TitanDeviceFinder.kt:L110` | `TitanDeviceFinder` publishes to `0x00A2`; needs `rx(0x00A2, 0)` scan trigger |
| `auth:logout` | `SYS_AUTH_TOKEN` / `REG_AUTH_ROLE` | `0x0003` / `0x0005` | `TitanRegisters.js:L16-L18`, `RegSymbols.kt:L90` | Wire session clear on `rx(0x0005, 0) == 0` |
| `card:flip / save / del / add / mirror / editable` | `TARGET_*` Directives | `0x00E1–0x00EB` | `TitanRegisters.js:L43-L57` | Lower at compile-time instead of `startsWith("card:")` in `TitanListAdapter.kt` |

### Dynamic String / Dev-Tool Payloads (Intentionally Kept Separate)
- `fetch:` / `post:` / `stream:` — external dynamic URLs (`0x0401 GATEWAY_CMD` / `HttpDriver`)
- `db:` / `vdisk:` — collection/file paths (backed by `0x03A0–0x03A2 REG_VDISK_*` and `TitanDataIO`)
- `dolp:paste` / `dolp:reset` & `calc:` — dev/utility helpers (can stay isolated or move to `0x0401` / `0x00EF` later)

---

## 3. Step-by-Step Execution Phases

### Phase 1: Compile-Time Lowering in `danphe-web` (`ActionLowerer.js`)
- **Scope:** Create one unified compile-time pass `danphe-web/src/compiler/ActionLowerer.js` that maps any legacy string `action`/`target` (`nav:back`, `modal:*`, `rail:*`, `sheet:*`, `toprail:*`, `drawer:*`, `theme:*`, `qr:*`, `device:find/info`, `bulk:*`, `auth:logout`) directly onto the **existing official registers** above (`0x0500`, `0x0520`, `0x0560–0x0563`, `0x000C`, `0x0179`, `0x00A0`, `0x00A2`, `0x00EF`, `0x0005`).
- Emit **compile-time errors** for misspelled prefixes instead of silent dead buttons on device.
- **Verification:** New unit test `danphe-web/test/test_action_lowerer.js` + `npm test`.

### Phase 2: Wire Existing Android Drivers to Their Official Registers (`danphe-native-pro`)
- **Scope:** Add missing `TitanBus.rx(...)` subscriptions on the already-existing registers:
  - `DolphinThemeEngine.kt` → `rx(0x000C, 0)` (`SYS_THEME_MODE`)
  - `BulkSelectionManager.kt` → `rx(0x00EF, 0)` (`TARGET_BATCH`)
  - `TitanQrEngine.kt` → `rx(0x0179, 2)` (`BARCODE_SCANNER` cmd slot)
  - `TitanDeviceManager.kt` → `rx(0x00A0, 0)` (`REG_DEVICE_INFO` refresh)
  - `TitanDeviceFinder.kt` → `rx(0x00A2, 0)` (`REG_DEV_DEVICES` scan)
  - `CapabilityGateHelper.kt` / `HttpDriver.kt` → `rx(0x0005, 0) == 0` (logout)
  - Confirm `NativeRightRail.kt`, `NativeBottomSheet.kt`, `NativeTopRail.kt`, `NativeLeftDrawer.kt` (`0x0560–0x0563`) and `ModalManager.kt` (`0x0520`) react purely to `TitanBus.rx` without needing `handleAction(String)`.
- **Result:** Shrink `ActionHandler.kt` from 238 lines (31 string checks) down to ~75 lines of pure `TitanBus.tx(targetReg, targetSlot, targetVal)`.
- **Verification:** `compileDebugKotlin -Prtc=false`, `assembleDebug`, `node test/run_all_tests.js`, plus real-device smoke test.

### Phase 3: List & Card Directive Cleanup (`TitanListAdapter.kt` + `|tx:` / `|mov:`)
- **Scope:**
  - Lower `card:flip/save/delete/add/mirror/editable` to `0x00E1–0x00EB` directives at compile-time.
  - Lower chained `|tx:reg:slot:val` and `|mov:` into compact wire tuples instead of runtime `split('|')`.
- **Result:** ~200 lines removed from `TitanListAdapter.kt`; zero string-split allocations while scrolling.
- **Verification:** `assembleDebug` + `node test/run_all_tests.js` + live phone list/long-press test.

### Phase 4: Web Engine Parity (`DolphinWebEngine.js` + `PanelWebWidgets.js`)
- **Scope:** Wire Web panel/modal/theme/bulk/device widgets to the exact same existing registers (`0x0560–0x0563`, `0x0520`, `0x000C`, `0x00EF`, `0x00A0`, `0x00A2`) and delete duplicate string-action parsers.
- **Result:** ~600–900 lines removed; identical Android + Web runtime behavior.
- **Verification:** `npm test` + live Web preview check.

### Phase 5: `danphe-web` Compiler Deduplication & Modular Split
- **Scope:**
  - Consolidate duplicated `src/compiler/TitanLogicCompiler.js` vs `src/dolp/core-js/compiler/TitanLogicCompiler.js`.
  - Consolidate duplicated `src/core/TitanJSX.js` vs `src/dolp/core-js/jsx/TitanJSXCompiler.js`.
  - Modularize oversized files (`DolphinWebEngine.js` 2,991L, `DevServer.js` 2,584L, `AndroidBuilder.js` 1,624L).
- **Verification:** Full `npm test` + `danphe build` smoke test.

### Phase 6: Strict CI Guardrails & LVGL/ESP32 Readiness
- **Scope:** Add CI tests in both repos blocking new non-register `action.startsWith(...)` additions in `ActionHandler.kt` and `DolphinWebEngine.js`, and verify `.dolp` binary compactness for `danphe-lvgl` / ESP32.

---

## 4. Progress Tracker

- [x] **Phase 1:** Compile-Time Action Lowering (`danphe-web/src/compiler/ActionLowerer.js`) — verified with `test_action_lowerer.js`
- [x] **Phase 2:** Wire Existing Android Drivers to Official Registers & Shrink `ActionHandler.kt` (`RegisterActionBridge.kt` + 100% `run_all_tests.js` & Kotlin builds PASS)
- [x] **Phase 3:** List & Card Directive Cleanup (`ListBindingSpec.kt` + `TitanListAdapter.kt` zero per-scroll string splitting + 4-part `bus:` support)
- [x] **Phase 4:** Web Engine Parity (`DolphinWebEngine.js` SSR lowering + pure `dispatchRegister`) — verified with `npm test`
- [x] **Phase 5:** `danphe-web` Compiler Deduplication (`src/compiler/TitanLogicCompiler.js` unified to canonical `dolp/core-js/compiler/TitanLogicCompiler.js`, -1,018 duplicate lines removed)
- [x] **Phase 6:** Strict CI Guardrails (`test_action_lowerer.js` in `danphe-web` + `test_register_purity_guard.js` in `danphe-native-pro` blocking legacy string parsers & magic numbers)
- [x] **Phase 7:** Hardware Analog Animation Engine (`0x4100–0x4104` Analog Transform Bank + `0x5001` 60Hz Timer Wave + `0x5101` Counter on Android & Web)
- [x] **Phase 8:** Optional Universal LED/LCD Display Pack (`0x017C REG_EXT_DISPLAY` — Pure C `core-cpp/display/titan_ext_display.c` + `packs/titan-display/` with `-Pdisplay=false` 0-byte isolation)
- [x] **Phase 9:** Zero-Copy LAN Fast File Pipe (`REG_P2P_SYNC 0x03B1` slots `10..13` + `0x4200` Analog `0..255` Per-File Progress + IEEE 802.11z TDLS + Exact-Byte Auto-Resume + Offline LAN UDP Mesh `9094`/`9098` with `MulticastLock` + Horizontal `<list flex-row>`)
- [ ] **Phase 10:** Universal Relational Primitives (Zero App-Specific Kotlin):
  - **`REG_REL_LINK (0x03B2)`** — Generic Many-to-Many `(parentKey, childKey) -> badge` relation register (`slot 1 = parent`, `slot 2 = toggleChild`, `slot 3 = badge`, `slot 4 = count`, `slot 5 = gateReg`, `slot 6 = gateVal`); works for Group Members (`M`), Attendance (`P`), Shifts (`ON`), Checklists (`✓`), Carts, etc.
  - **`TARGET_FILTER (0x00E8)` / `action="rel:badge"`** — Generic `<list>` row badge binding & register-driven filtering (reusing existing `RegSymbols.TARGET_FILTER = 0x00E8` + `TitanBus.rxKeySticky`)
  - Final unified verification (`run_all_tests.js`, `-Prtc=false -Pdisplay=false`, `assembleDebug`) + single clean `commit & push` across `danphe-web` & `danphe-native-pro`
