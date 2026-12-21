# 09 — Native Seeding, RightRail, Long-Press & UI Parity (AI Handoff Guide)

> **Date:** 2026-12-21  
> **Scope:** `D:\danphe-web`, `D:\danphe-native-pro`, `D:\telecom-test`  
> **Core Principle:** Zero `DevServer` state. Seed data lives inside the compiled `.dolp` capsule itself (`SEED...DSED`), works **100% offline**, and automatically yields to real DB rows once `TitanCppDiskBridge.nativeGetRowCount(listReg) > 0`.

---

## 1. Offline-First `reg([...])` → `.dolp` `SEED...DSED` Seeding Pipeline

### Why It Was Added
- Previously, Web (`DolphinWebEngine.js`) rendered `reg([...])` arrays directly, while Native `<list>` (`0x32` / `TitanListAdapter.kt`) only read from the local C++ disk DB (`TitanCppDiskBridge.nativeGetRowCount(listReg)`), resulting in `0` rows on first launch or without a DB.
- Putting seed state inside `DevServer.js` was explicitly rejected: **`DevServer.js` must remain stateless** (only compiles/serves `.dolp` and forwards packets).

### Files Involved
1. **`D:\danphe-web\src\cli\helpers\packSeedBlock.js`** (new)
   - Reads the **actual** `0x32` (`<list>`) `regAddress` values directly from the compiled `DOLP` v0x0301 binary header (Single Source of Truth — never guesses from a separate compiler pass).
   - Scans the entry file plus `components/*.jsx|.js` and `pages/*.jsx|.js` for multi-line `const <varName> = reg([...]);` array literals and `<list collection="..." data={varName}>` bindings.
   - Evaluates pure array literals in an isolated `vm.runInNewContext` (50ms timeout).
   - Appends the binary `SEED...DSED` tail block to the end of the `meta` section and updates `metaLen` at byte offset `18` (`UInt32LE`).
2. **`D:\danphe-web\src\cli\helpers\buildBundle.js`**
   - Calls `packSeedBlockIntoDolp(androidRes.bundleBuffer, appPath)` right after `pipeline.toAndroid(vnode)`.
   - Note: `pipeline.toAndroid(vnode)` returns **`androidRes.bundleBuffer`** (NOT `androidRes.buffer`).
3. **`D:\danphe-web\src\dolp\bundle\TitanBundler.js`**
   - **Text-node collapsing in `normalizeVNode()`:** For `span`, `p`, `h1..h6`, `label` with a single `jsxText: true` child, collapses the child directly into the parent node so `slot`, `typography`, and `textAlign` land directly on the Android `TextView` instead of an extra `LinearLayout` wrapper (cuts bundle size ~25%, e.g. `4,395 B → 3,290 B`).
   - **`targetSlot` fallback:** Reads `props.slot` when `props.targetSlot` and `props.bindSlot` are absent.
4. **`D:\danphe-native-pro\core-android\layout\TitanListAdapter.kt`**
   - `loadSeedBlock(metaBytes: ByteArray?)`: O(1) trailing `"DSED"` check, parses `"SEED"` block into `seedRowsByReg: ConcurrentHashMap<Int, List<Array<String>>>`.
   - `getItemCount()` & `onBindViewHolder()`:
     - If `itemCountCached > 0` (C++ DB has rows) → **DB wins**.
     - Otherwise → falls back seamlessly to `seedRowsByReg[listReg]`.
   - Slot lookup order: `b.keyName` → `map["slot_${b.slotNum}"]` → `ordered[b.slotNum - 2]`.
   - Excludes passive route tags with **`!b.action.startsWith("page:")`** on line 352 so `page:10:0` text nodes bind row data instead of stopping at the click-listener branch (`continue`).
5. **`D:\danphe-native-pro\android\app\src\main\java\org\danphe\nativepro\app\MainActivity.kt`**
   - Calls `TitanListAdapter.loadSeedBlock(resolvedMetaBytes)` right before `TitanMetaLoader.loadComponentMeta(resolvedMetaBytes)`.

### Binary `SEED...DSED` Wire Format (End of `metaBytes`)
```text
"SEED"        (4 bytes ASCII: 0x53 0x45 0x45 0x44)
listCount     (u16LE)
for each list (0..listCount-1):
  listReg     (u16LE)   -- matches 0x32 header.regAddress / meta.targetReg
  rowCount    (u16LE)   -- clamped 0..4096
  for each row (0..rowCount-1):
    fieldCount (u8)     -- 0..255
    for each field (0..fieldCount-1):
      kLen    (u8)
      kBytes  (UTF-8)
      vLen    (u16LE)
      vBytes  (UTF-8)
bodyLen       (u32LE)   -- byte length from "SEED" through last vBytes
"DSED"        (4 bytes ASCII: 0x44 0x53 0x45 0x44)
```

### Usage & Current Boundary
```jsx
const contacts = reg([
  { _id: 'c1', slot_1: 'DR', slot_2: 'Dr. Ram', slot_4: '101' },
  { _id: 'c2', slot_1: 'ST', slot_2: 'Sita',    slot_4: '102' }
]);

<list collection="contacts" data={contacts} className="w-full flex-1 flex-col items-center gap-2">
  <div className="w-full py-2 px-1 bg-slate-900 border border-slate-700 rounded-xl flex-col items-center justify-center gap-1">
    <div className="w-11 h-11 rounded-full bg-blue-700 border border-slate-600 flex-col items-center justify-center">
      <span slot="1" className="text-center text-xs font-bold text-white">DR</span>
    </div>
    <span slot="2" className="w-full text-center text-xs font-bold text-white">Dr. Ram</span>
    <span slot="4" className="w-full text-center text-xs font-bold text-emerald-400">101</span>
  </div>
</list>
```
- **Works anywhere `<list>` (`0x32` / `RecyclerView`) is placed** (`RightRail`, pages, drawers, modals, cards).
- **Does NOT apply** to static `<div collection="...">` (`0x10`) or `<data-table>` (`0x5A`).
- Seed arrays must be pure JS literal arrays inside `reg([...])`.

---

## 2. Native RightRail (`drawer.right` / `0x0560` / `page={1}`)

### Register Contract
- Fixed address: **`drawer = 0x0560` (`1376`)**, **`drawer.right` = slot `1`**.
- **Native binding** (`MainActivity.kt`):
  ```kotlin
  if (canonicalReg == 0x0560 && (rxSlot == 0 || rxSlot == 1) && meta.pageNum == 1) {
      view.post { NativeRightRail.bindContentView(view, 0x0560, rxSlot) }
  }
  ```

### Fixes Applied
1. **`D:\danphe-web\src\registers\TitanRegisters.js`**
   - Added `low === 'drawer' ? 0x0560` in `defineRegisters()` (previously allocated random `0x4000`, so `NativeRightRail` never bound).
2. **`D:\danphe-web\src\web\DolphinWebEngine.js`**
   - `rxBase` now falls back to `rawRx.reg` (not only `rawRx._baseReg`) so `drawer.right` emits `data-route-reg="1376"`.
   - Added `.titan-native-right-rail` CSS (fixed right edge, `z-index: 950`, full height, **collapsed off-screen by default** via `transform: translateX(100%)` so it never overlaps `+ Add` or cards) plus a `.titan-native-rail-handle` floating toggle button (`‹` / `›`) on the right edge that smoothly slides it open/closed.
   - Route visibility loop keeps `data-route-reg="1376"` / `drawer::right` with `page="1"` visible on Web instead of hiding it as an inactive route.
3. **Per-Page Enable/Disable (`rightRail={false}` / `rightRail={true}`):**
   - `RouteActionHelper.js` appends `|rightrail:off` or `|rightrail:on` onto `meta.action`.
   - `MainActivity.kt` records `rightRailByPage[meta.pageNum]` and calls `NativeRightRail.setEnabled(rightRailByPage[targetPage] ?: appRightRailDefault)` on initial launch and on every `switchRoutePage(10, targetPage)`.
   - `DolphinWebEngine.js` emits `data-right-rail="false|true"` and shows/hides `#titan-native-rail-handle` based on the currently visible page.
   - Example: `<div page={0} rightRail={false}>...</div>` disables the right rail on page 0 (e.g. Login) while leaving other pages enabled.
4. **Avoid Duplicate Borders on JSX Root:**
   - `NativeRightRail.kt` (`88dp` wide) **already renders** a dark background (`0xEB0F172A`), `18dp` rounded left corners, and a `1dp` border (`0xFF334155`).
   - Do **NOT** put `bg-slate-800 rounded-l-2xl border-l border-t border-b border-slate-700` on the `<div rx={drawer.right} page={1}>` wrapper in `RightRail.jsx` — use layout/padding classes only (`w-24 h-full py-3 px-2 flex-col items-center gap-2 overflow-y-auto`).

---

## 3. Long-Press Bulk Selection, Button Text Centering & `A11yBinder`

### Root Causes & Permanent Fixes (Commits `63efe04`, `8604749` in `D:\danphe-native-pro`)
1. **Inflated `48dp` boxes & off-center button text (`A11yBinder.kt` + `MainActivity.kt`):**
   - Route compilation stamps `meta.action = "page:10:0"` on every node.
   - `A11yBinder.apply()` previously treated `meta.action.isNotEmpty()` as interactive, inflating plain text (`Users`, `Edit`, `Save`, `Cancel`, `Delete`) to `48dp × 48dp` (`126px × 126px`).
   - **Fix:** Ignore passive `page:`, `key:`, and `gesture:` prefixes in `A11yBinder.kt`; add `enforceMinTouch = !parentIsButton` in `MainActivity.kt` with `val parentIsButton = stack.any { it.header.opcode == 0x20 }` so nested button labels always center (`Gravity.CENTER`).
2. **Standalone `<flip-card>` long-press missing (`MainActivity.kt`):**
   - Some `<flip-card>` nodes compile as `opcode = 0x10` (`div`) with `meta.action = "page:10:0"`, so checking `header.opcode == 0x36 && !isPageContainer` skipped long-press registration.
   - **Fix (`8604749`):**
     - Allow `header.opcode == 0x36` regardless of `isPageContainer`.
     - When any child with `view.tag == "danphe_flip_back"` (`card:editable:...`) is attached to `parentView`, mark `parentView.isLongClickable = true` and register it with `BulkSelectionManager.registerSelectableView(parentView, sReg, "")`.
3. **Standalone `<flip-card>` initial back-face hiding (`ProViewFactory.kt`, `RouteLifecycleHelper.kt`, `ActionHandler.kt`):**
   - `card:editable:` child is tagged `view.tag = "danphe_flip_back"` and initialized `View.GONE`.
   - `RouteLifecycleHelper.kt` preserves `View.GONE` for `danphe_flip_back`; `ActionHandler.kt` toggles visibility directly on `card:flip:`.
4. **Monotonic `versionCode` (`D:\danphe-native-pro\android\app\build.gradle`):**
   - Changed hardcoded `721` to `((System.currentTimeMillis() / 60000L).toInteger())` so `adb install -r` and phone OTA updates always upgrade cleanly without uninstalling or `-d`.
5. **Emulator UI Smoke Verification (`D:\danphe-native-pro\test\verify_emulator_ui.ps1`):**
   - Installs APK with `adb install -r`, dumps `uiautomator` XML for front and back faces, and asserts:
     - Front face only visible on launch (back hidden)
     - Plain text `Users` height `< 120px`
     - `+ Add`, `Edit`, `Save`, `Cancel`, `Delete` centered (`dx/dy <= 12px`; verified `dx=0px, dy=0px`)
     - Card is `long-clickable="true"`
     - Back face only visible after tapping `Edit` (front hidden)

---

## 4. Flip-Card (`<flip-card>`) — Verified Contract

- **Standalone `<flip-card>` (`mirror` / `editable`) verified on Android Emulator (`danphe_pixel`) & Live Phone:**
  - **Initial state (front face only):** `Ram Sharma`, `ram@telecom.np`, `9800000001`, green `Edit` button visible; back face (`danphe_flip_back`) strictly `View.GONE`.
  - **After tapping `Edit` (back face only):** `Name`, `Email`, `Phone` inputs + equal-width `Save` | `Cancel` | `Delete` buttons visible; front face hidden.
  - **Button text alignment:** `+ Add`, `Edit`, `Save`, `Cancel`, `Delete` all verified centered (`dx=0px, dy=0px`) via `verify_emulator_ui.ps1`.
  - **Long-press bulk selection:** Verified `long-clickable="true"` even when compiled as `opcode = 0x10` with `meta.action = "page:10:0"` (`danphe_flip_back` triggers parent registration in `BulkSelectionManager`).
  - **Web parity (`DolphinWebEngine.js`):** Fixed CSS so `mirror` is visible (`flex`) and `editable` is hidden (`none`) when unflipped, reversed on `.flipped`; fixed long-press exclusion selector for `[data-target="mirror"]` / `[data-target="editable"]`.

- **Verified actions & navigation fixes (2026-12-21):**
  - `TitanBundler.js` `bundleVNodes()`: detects multi-page apps (`hasExplicitPages`) and passes `rootPageNum = null` so the root shell `<div>` is never stamped with `page:10:0` (otherwise switching to `page={1}` hid the entire app root!).
  - `TitanBundler.js` `normalizeVNode()`: inherits `childPageNum` from each parent's `page` prop (and passes `null` inside drawer `0x0560..0x0562` nodes).
  - `TitanBundler.js` `normalizeVNode()`: no longer stamps default `props.page` onto elements with `tx`/`act`/`action`/`target`, so `<button tx={nav.settings}>` emits `bus:10:1` instead of `page:10:0`.
  - `MainActivity.kt`: `TextView` nodes with `meta.action.startsWith("page:")` no longer subscribe to `TitanBus.rxSticky(rxReg, rxSlot)` / `rxStringSticky`, preventing route switches (`tx(10, 0, 1)`) from overwriting every static label with `"1"`.

---

## 5. `device:find`, `device:info`, `Owner` Mode & Web Admin Parity

- **Zero magic numbers (`D:\telecom-test\pages\DevicesPage.jsx`):**
  - `const discovered = reg('discovered { list }');` → `<button action="device:find" rx={discovered}>Scan</button>` + `<list rx={discovered}>` (bound to `TitanDeviceFinder.getDevice()`, `key:name` / `key:subtitle` / `key:status`).
  - `const devInfo = reg('devInfo { id, ip, ispIp, model, phone, username, location, status }');` → `<button action="device:info" rx={devInfo}>Info</button>` (bound to `TitanDeviceManager.getDeviceInfo()`, slots `1,2,3,4,6,8`).
- **Compiler fixes (`D:\danphe-web`):**
  - `TitanJSXCompiler.js` line 679: guards auto `props.page = String(sym.val)` with `sym.isRoute`, so non-route data fields (`devInfo.id`) never receive bogus `page:<reg>:0`.
  - `TitanBundler.js`: skips default `props.page` stamping for `isRxText` and `<list rx={...}>` nodes.
  - `packSeedBlock.js`: scans imported component/page files in **JSX render order** (not `import` order) so multi-list apps (`DevicesPage` + `RightRail`) always bind seed rows to the exact `0x32` register (`0x9074`, `rowCount=5`).
- **Bulk selection RBAC (`D:\telecom-test\components\AppBar.jsx`):**
  - Default role remains `CRUD_ROLE_GUEST` (fail-closed).
  - `Owner` button fires `tx={0x00E0} val="1"` (`REG_CRUD_AUTH = CRUD_ROLE_OWNER`) to unlock card long-press + `<appbar>` flip + Bulk Delete.
  - `MainActivity.kt` recursively attaches `longPressAction` to non-button children inside `mirror` face so long-press works anywhere on the card (verified on emulator: `✕ Cancel | 1 Selected | All | Delete`).
- **Web parity (`D:\danphe-web\src\web\DolphinWebEngine.js`):**
  - Route buttons emit `data-route-tx` + `data-tx-val` and update `state['10']` on click (`nav::users` / `nav::devices` / `nav::settings`).
  - `device:find` and `device:info` handlers fetch live `/api/status` and populate `<list rx={discovered}>` and `devInfo::*` slots (`syntaxErrors = 0`).

---

## 6. Handoff Checklist for Next AI
- **Always ask permission before touching `.kt` files** in `D:\danphe-native-pro`.
- **Never put app/seed state inside `D:\danphe-web\src\runtime\DevServer.js`.**
- **Check LAN IP before blaming HotPatch:** `D:\danphe-native-pro\android\app\src\main\assets\dev_host.txt` must match the PC's current IPv4 printed by `danphe dev` (e.g. `192.168.1.11` vs `192.168.1.14`).
- **Always sync `dist/app.dolp` → `android/app/src/main/assets/app.dolp`** before rebuilding the APK, and copy `app-debug.apk` → `D:\telecom-test\dist\DanpheNativePro-debug.apk` so `/dashboard` serves the latest build.
- **Verify Android UI edits** by running `powershell -ExecutionPolicy Bypass -File D:\danphe-native-pro\test\verify_emulator_ui.ps1`.
- **Current verified `D:\telecom-test` files:**
  - `D:\telecom-test\App.jsx` — imports and renders `<RightRail />` in root `flex-row`.
  - `D:\telecom-test\components\RightRail.jsx` — uses `drawer.right` (`0x0560`, `page={1}`), `const contacts = reg([...])`, `<list collection="contacts" data={contacts}>`, no duplicate outer border.
  - `D:\telecom-test\dist\app.dolp` — `3,290 bytes` (`SEED...DSED` embedded, `listReg = 0x901c`, `rowCount = 5`).
  - `D:\telecom-test\dist\DanpheNativePro-debug.apk` — built `2026-12-21 18:15:27`, `5,539,809 bytes`, `dev_host.txt = 192.168.1.11`.
