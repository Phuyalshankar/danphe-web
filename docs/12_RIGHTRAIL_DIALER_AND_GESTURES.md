# 12 — Generic Collection Sync, RightRail Devices, Collapsible Dialer & Gestures

> **Date:** 2026-12-21  
> **Scope:** `D:\danphe-web`, `D:\danphe-native-pro`, `D:\telecom-test`  
> **Rules:** Official `titan-bus` (`D:\titan-bus` & `D:\titan-bus-udp`) only. Keep `DevServer.js` stateless. Ask before touching any `.kt` file.

---

## 1. Generic Framework-Level `'TB' + 0x2A / 0x2C / 0x2D` Collection Sync (Native)

Replaces any app-specific hardcoding — works for **any** `<list collection="...">` app:

- **[TitanListAdapter.kt](file:///D:/danphe-native-pro/core-android/layout/TitanListAdapter.kt):**
  - Added `registerCollection(collectionName, adapter)` and `onTitanCrudFrame(cmd, payloadUtf8)` (zero-regex flat JSON parser).
  - Upserts/merges rows in `TitanCppDiskBridge` by `_id` / `id` / `deviceId` (no duplicates) and posts `refreshFromDisk()`.
  - **Bug fixed (line 224):** Changed `CardVH(finalRoot, bindings, firstCard ?: (finalRoot as? ViewGroup))` → `CardVH(finalRoot, bindings, firstCard)`. Previously, `resetToFront()` treated normal `<div>` list cards as `<flip-card>` and hid their 2nd child (`key:name`) with `View.GONE`.
- **[MainActivity.kt](file:///D:/danphe-native-pro/android/app/src/main/java/org/danphe/nativepro/app/MainActivity.kt#L871-L876):**
  - Reads `collection:<name>` from `.dolp` metadata and calls `TitanListAdapter.registerCollection(colName, adapter)`.
- **[TitanHotpatchReceiver.kt](file:///D:/danphe-native-pro/core-android/bus/TitanHotpatchReceiver.kt):**
  - Added 24-byte `'TB'` (`0x5442`) RX decoder for `0x2A` / `0x2C` / `0x2D` and local loopback in `sendTitanCrud()`.
  - Calls `TitanDeviceManager.getDeviceInfo(context)` on TCP connect (zero `Info` / `Scan` buttons needed).
  - Latest rebuilt APK: `D:\telecom-test\dist\DanpheNativePro-debug.apk` (`5,548,785 bytes`).

---

## 2. `D:\telecom-test` Clean Workspace State

- **[App.jsx](file:///D:/telecom-test/App.jsx):** Clean shell with `<AppBar />`, empty `flex-1` center slot, `<KeypadBottomDrawer />`, and `<RightRail />`.
- **[RightRail.jsx](file:///D:/telecom-test/components/RightRail.jsx):** Bound to `<list collection="devices">` showing `key:source`, `key:name`, and `key:ip`.
  - Verified on `emulator-5554` (`uiautomator dump`): `SISO | Google sdk_gphone64_x86_64 | 10.0.2.15`, `SISO | HONOR ABR-NX1 | 192.168.1.8`, plus saved `TCP`/`HTTP` entries.
- **[deviceAlias.js](file:///D:/telecom-test/appLogic/deviceAlias.js):** Pure app-level naming & field-lock helper (no `DevServer` coupling).
  - Auto-assigns `"Device 1"`, `"Device 2"`, ... once per device; never overwrites user `alias` on reconnect.
  - Own device displays `"Me"` (unless renamed); `deviceId`, `model`, `ip`, `ispIp`, `location`, `status`, `source` are read-only.
  - Verified with Node unit test (`ALL_CHECKS_PASSED`).

---

## 3. Collapsible `KeypadBottomDrawer` & Permanent `TitanBundler` Fix

- **[TitanBundler.js](file:///D:/danphe-web/src/dolp/bundle/TitanBundler.js#L53-L61):**
  - **Bug fixed:** Previously, only `0x0560..0x0562` drawer nodes passed `childPageNum = null` to children. Any scoped `rx={nonRouteReg} page={N}` container stamped `page:10:N` (`reg 10`) onto all its children, leaving them hidden when toggled.
  - **Fix:** `isScopedRxPage = rxRegNum !== null && rxRegNum !== 10` passes `childPageNum = null`.
- **[KeypadBottomDrawer.jsx](file:///D:/telecom-test/components/KeypadBottomDrawer.jsx):**
  - Uses dedicated register `const dialDrawer = reg('dialDrawer { open }');` (avoids collision with `drawer { right }` at `0x0560`).
  - Collapsed slim bar (`DIALER 101 IDLE | [Keypad]`): tap `Keypad` (`val="9"`) or **swipe up** (`gesture:swipe-up` → `9`) to open.
  - Expanded keypad (`page={9}`): tap `Hide` (`val="10"`) or **swipe down** (`gesture:swipe-down` → `10`) on the handle pill / `KEYPAD` header bar to close.
  - Verified on `emulator-5554`:
    - Boot: `has_KEYPAD=False`, `has_KeypadBtn=True`
    - Swipe UP: `has_KEYPAD=True`
    - Swipe DOWN on handle (`540,1390 → 540,2200`): `has_KEYPAD=False`
    - Tap `Hide`: `has_KEYPAD=False`

---

## 4. Animation Registry Update

- **[DolphinCssRegistry.js](file:///D:/danphe-web/src/dolp/core-js/tailwind/DolphinCssRegistry.js#L159-L166):**
  - Added aliases: `animate-fade-in` (`11`), `animate-slide-up` (`8`), `slide-down` / `animate-slide-down` (`9`), `animate-zoom-in` (`14`).
  - Verified in `D:\telecom-test\dist\app.dolp`: `KeypadBottomDrawer` (`page:16407:9`) compiled with **`animType: 8`**.

---

## 5. Open / Next Session Items

1. **Keypad open/close animation on Native:** `animType: 8` is compiled into `app.dolp`, but toggling `View.GONE ↔ View.VISIBLE` via `RouteLifecycleHelper` / `switchRoutePage` did not visibly play the slide-up animation on reopen yet (check `AnimationBinder.apply(...)` trigger on page reveal).
2. **Full-drawer swipe-down over digit buttons:** Currently `GestureBinder.kt` uses `setOnTouchListener { ... false }`, so swipe-down works on the expanded handle pill / `KEYPAD` header bar (`py-3.5` + `py-2`) rather than starting over clickable digit buttons (`1–9`).
3. **ONLINE-only presence sync across late-joining phones:** `DevServer.js` remains stateless (reverted as requested). When a new device joins, existing `ONLINE` peers are not replayed unless handled by a dedicated signaling server (like `D:\danphe-telecom\server\wan_signal_server.js` on port `9096`) or P2P peer-announce + `titan-bus` rolling heartbeat token (`REG_BUS_HEARTBEAT = 2` in RAM, disk write only on state change).
4. **`SisoBinaryProtocol.js` rolling token mismatch:** `D:\danphe-web\src\siso\SisoBinaryProtocol.js` uses `(t1 ^ t2) ^ 0x5A`, whereas `D:\titan-bus-udp\index.js` and `D:\danphe-web\src\database\TitanDB.js` use `((seed ^ (epochSec & 0xFFFF)) * 109 + 89) & 0xFF`.

---

## 6. Session Continuation (2026-12-22) — Verified Additions

### 6.1 Shared Named `reg()` Across Components
- **[TitanRegisters.js](file:///D:/danphe-web/src/registers/TitanRegisters.js):** Added `_namedFormRegs` (`Map`) so `reg('dialDrawer { open }')` and `reg('call { state, calleeExt, action }')` resolve to the **exact same 16-bit register** across separate `.jsx` files (e.g. `dialDrawer.open = 16385:1`, `call.calleeExt = 16386:2`). Cleared in reset alongside `_nextDynamicAddress = 0x4000`.

### 6.2 Framework-Level `MOV` / Slot Modulation (`0x00EB` concept)
- **[TitanJSXCompiler.js](file:///D:/danphe-web/src/dolp/core-js/jsx/TitanJSXCompiler.js):** Compiles `mov={{ src: 'ext|alias|name', dest: call.calleeExt }}` (or array / string with `->`) into `|mov:<srcCsv>-><destReg>:<destSlot>`.
- **[TitanListAdapter.kt](file:///D:/danphe-native-pro/core-android/layout/TitanListAdapter.kt):** Handles generic `bus:<reg>:<val>` and `|mov:` inside `<list>` templates (`TitanBus.txString(dReg, dSlot, picked)` for first non-empty fallback field, then `TitanBus.tx(busReg, b.slotNum, busVal)`). Verified live on device!
- **[RightRail.jsx](file:///D:/telecom-test/components/RightRail.jsx):** Updated to `w-28`, `key:source`, `key:name`, `key:status` (`ONLINE`), and `tx={dialDrawer.open} val="9" mov={{ src: 'ext|alias|name', dest: call.calleeExt }}`.

### 6.3 Unified `TitanBus` Input Pipeline (Telecom / Queue / POS / Hotel)
All input sources write to the **exact same `targetReg:targetSlot` (`TitanBus.txString`)** with zero app-specific `.kt`:
- **On-screen keypad (`ActionHandler.kt`):** Generic `dial:<key>` (append), `dial:del` (backspace), `dial:clear` (reset) targeting `meta.targetReg:targetSlot`. Verified in `app.dolp`: `dial:1` / `dial:del` → `targetReg: 16386, targetSlot: 2`.
- **Manual keyboard / `EditText` (`FormControlBinder.kt`):** `afterTextChanged` already calls `TitanBus.txString(rxReg, rxSlot, ...)`.
- **List/card click (`TitanListAdapter.kt`):** `mov={{ src, dest }}` calls `TitanBus.txString(dReg, dSlot, picked)`.
- **External hardware / USB / ESP8266 / peer:** Official `titan-bus` (`'SI'` / `'TB'`).

### 6.4 Web Parity & `/api/*` Cleanup
- **[DolphinWebEngine.js](file:///D:/danphe-web/src/web/DolphinWebEngine.js):** Added generic `[data-action^="key:"], [action^="key:"]` binding inside `<list collection="...">` hydration (`syntaxErrors: 0`). Dev server runs with `DANPHE_FLIP_DB_COLLECTIONS=devices` so Web RightRail shows live `devices` instead of old `items`.
- Removed redundant `/api/status` and `/api/upload` aliases from `DevServer.js` (`/dolphin/server`, `/upload`, `/db`, and `/api/mcu/*` remain for browser dev tools).

### 6.5 `KeypadBottomDrawer.jsx` Final Layout
- Floating round `Dial` button (`w-14 h-14 rounded-full`) opens the drawer (`val="9"`).
- Swipe-down handle pill (`gesture:swipe-down`), no cluttered `KEYPAD` header.
- Display row: `Hide` | `[ <input rx={call.calleeExt} tx={call.calleeExt} /> ]` | `DEL` (buttons outside input box).
- Classic **5 rows × 3 columns** smartphone layout: `1 2 3` / `4 5 6` / `7 8 9` / `* 0 #` / **`Video | Call | Chat | Profile`**.
- Latest APK: `D:\telecom-test\dist\DanpheNativePro-debug.apk` (`5,550,905 bytes`).

---

## 7. Official Register Alignment & Cleanup (2026-12-22)

- **Removed all out-of-plan code:** deleted temporary `server/app_sync_server.js`, duplicate `register-plan/24_OWNER_PROFILE_AND_SYNC_PLAN.md`, custom UDP `9097` socket, `__sync__` relay logic, `exportCollectionJsonDocs`/`getKnownCollections`, and ad-hoc `isOwnDeviceCard` / standalone `card:save:`.
- **Official constants added to `RegSymbols.kt`:** `0x0390..0x039B` (`REG_DISK_SAVE`, `REG_PROF_SYNC`, `REG_ROLE_IS_SELF`, etc.) directly matching `register-plan/18_TITAN_DATAIO_DB_PLAN.md`.
- **Plan-aligned runtime wiring:**
  - `TitanHotpatchReceiver.kt`: official `nativeUnifiedBusInit(null, 0, 9093)` (`'TU'` UDP media) + `TCP 9091` `'TB'`/`'SI'`.
  - `TitanDeviceManager.kt`: single `0x2A` frame per connect; never overwrites user-saved `username`.
  - `TitanListAdapter.kt`: `mov:`, `siso_strings` RX, `0x2C`/`0x2D` TX, multi-adapter fan-out, `_id` PK fix, `REG_ROLE_IS_SELF` (`0x039B`) emission, and `RELAY_JSON_TO_SISO` (`0x0407`) cold-start HTTP bootstrap helper.
  - `AnimationBinder.kt` + `RouteLifecycleHelper.kt`: `replay()` on `GONE -> VISIBLE` (`slideOffset = 48dp`).
- **UI & Assets (`D:\telecom-test`):** `danphe_icons.bin` (`74,315 bytes`), icon-only buttons, reusable `TabBar.jsx`, `RightRail.jsx` 9-field `mov` array -> single compact `ProfilePage.jsx` (`target="editable"`).
