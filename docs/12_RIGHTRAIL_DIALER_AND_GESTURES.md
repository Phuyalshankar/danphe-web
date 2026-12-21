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
