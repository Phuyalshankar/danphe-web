# 10 — Device Discovery (`getDevice`) & Device Identity (`deviceInfo`)

> **Date:** 2026-12-21  
> **Scope:** `D:\danphe-web`, `D:\danphe-native-pro`, `D:\telecom-test`  
> **Rule:** Zero magic numbers — always declare named registers with `reg(...)`.

---

## 1. Two Distinct Built-In Device APIs

| Action | JSX Example | Native Handler | Register / Slots | Purpose |
|---|---|---|---|---|
| `device:find` (`getDevice`) | `<button action="device:find" rx={discovered}>Scan</button>` | `TitanDeviceFinder.getDevice(ctx, targetListReg)` | `<list rx={discovered}>` (`TitanCppDiskBridge`) | Discovers nearby LAN peers over UDP, NSD, TCP, HTTP, QR, and Serial |
| `device:info` (`getDeviceInfo`) | `<button action="device:info" rx={devInfo}>Info</button>` | `TitanDeviceManager.getDeviceInfo(ctx, targetReg)` | `REG_DEVICE_INFO` (`0x00A0`) or custom `devInfo` reg, slots `1,2,3,4,6,8` | Returns local device identity (`id`, `ip`, `ispIp`, `model`, `username`, `status`) |

### `device:find` Row Keys (Populated in `<list rx={discovered}>`)
- `id` — peer identifier
- `name` / `title` — display name (e.g. `DanpheHost (192.168.1.11)`)
- `ip` — peer IP address
- `subtitle` — `"${ip} · ${source}"` (e.g. `10.0.2.2 · TCP`, `192.168.1.11 · HTTP`)
- `source` — `TCP`, `HTTP`, `UDP`, `NSD`, `QR`, or `SERIAL`
- `status` — `"ONLINE"`
- `tcpPort`, `udpPort`

### `device:info` SISO Slots (`TitanDeviceManager.kt`)
| Slot | Field | Example Value (Emulator) |
|---|---|---|
| `1` | `id` (`ANDROID_ID`) | `59c43dabaaab2d33` |
| `2` | `ip` (`localIp`) | `10.0.2.15` |
| `3` | `ispIp` | `10.0.2.15` |
| `4` | `model` | `Google sdk_gphone64_x86_64` |
| `6` | `username` | `Terminal-Google sdk_gphone64_x86_64` |
| `8` | `status` | `ONLINE` |

---

## 2. Official Zero-Magic-Number JSX Recipe

Reference implementation: [DevicesPage.jsx](file:///D:/telecom-test/pages/DevicesPage.jsx)

```jsx
const nav = reg('nav { users, settings, devices }');
const discovered = reg('discovered { list }');
const devInfo = reg('devInfo { id, ip, ispIp, model, phone, username, location, status }');

export default function DevicesPage() {
  return (
    <div rx={nav} page={2} rightRail={true} className="w-full h-full bg-slate-900 p-4 flex flex-col gap-3 overflow-y-auto">
      <div className="w-full flex flex-row items-center justify-between pb-2 border-b border-slate-700">
        <div className="flex flex-col">
          <span className="text-lg font-bold text-white">Devices</span>
          <span className="text-xs text-slate-400">Live Discovery & Device Info</span>
        </div>
        <div className="flex-row gap-2">
          <button action="device:info" rx={devInfo} className="h-10 px-3 bg-blue-600 rounded-lg items-center justify-center">
            <span className="text-sm font-bold text-white">Info</span>
          </button>
          <button action="device:find" rx={discovered} className="h-10 px-3 bg-emerald-600 rounded-lg items-center justify-center">
            <span className="text-sm font-bold text-white">Scan</span>
          </button>
        </div>
      </div>

      <div className="w-full bg-slate-800 border border-slate-700 p-3 rounded-xl flex-col gap-1">
        <span className="text-sm font-bold text-sky-400">My Device (deviceInfo)</span>
        <div className="w-full flex-row justify-between items-center">
          <span className="text-xs text-slate-400">Device ID</span>
          <span rx={devInfo.id} className="text-xs font-bold text-white">-</span>
        </div>
        <div className="w-full flex-row justify-between items-center">
          <span className="text-xs text-slate-400">Local IP</span>
          <span rx={devInfo.ip} className="text-xs font-bold text-emerald-400">-</span>
        </div>
        <div className="w-full flex-row justify-between items-center">
          <span className="text-xs text-slate-400">Model</span>
          <span rx={devInfo.model} className="text-xs font-bold text-white">-</span>
        </div>
        <div className="w-full flex-row justify-between items-center">
          <span className="text-xs text-slate-400">User</span>
          <span rx={devInfo.username} className="text-xs font-bold text-white">-</span>
        </div>
        <div className="w-full flex-row justify-between items-center">
          <span className="text-xs text-slate-400">Status</span>
          <span rx={devInfo.status} className="text-xs font-bold text-emerald-400">-</span>
        </div>
      </div>

      <list rx={discovered} className="w-full flex-1 flex-col gap-2">
        <div className="w-full bg-slate-800 border border-slate-700 p-3 rounded-xl flex-row items-center justify-between">
          <div className="flex-1 flex-col gap-1">
            <span action="key:name" className="text-base font-bold text-white">Tap Scan to find devices</span>
            <span action="key:subtitle" className="text-xs text-sky-400">UDP • NSD • TCP</span>
          </div>
          <span action="key:status" className="text-xs font-bold text-emerald-400">READY</span>
        </div>
      </list>
    </div>
  );
}
```

---

## 3. Web Parity (`D:\danphe-web\src\web\DolphinWebEngine.js`)

Both actions work on Web (`http://localhost:9090/`) without adding state to `DevServer.js`:

1. **`device:find` / `getdevice`:**
   - Fetches `/api/status` and builds rows from `info.ips` (`TCP` & `HTTP`) and `info.devices` (connected TCP devices).
   - Selects the target list with:
     `div[data-rx="<rxKey>"], div[rx="<rxKey>"], list[data-rx="<rxKey>"], list[rx="<rxKey>"]`  
     *(Note: Web renders `<list rx={discovered}>` as `<div data-rx="discovered">`, NOT `<list>`.)*
   - Calls `targetList.removeAttribute('tb-text')` before rendering rows so `updateDOM()` does not overwrite the list HTML.
2. **`device:info` / `getdeviceinfo`:**
   - Fetches `/api/status` and fills `devInfo::id`, `devInfo::ip`, `devInfo::ispIp`, `devInfo::model` (`Windows/macOS/Linux Web Admin`), `devInfo::username`, and `devInfo::status` (`ONLINE`).
3. **Route buttons (`nav::users`, `nav::devices`, `nav::settings`):**
   - `DolphinWebEngine.js` emits `data-route-tx="10"` and `data-tx-val="0|1|2"`, updating `state['10']` and calling `updateDOM()` on click.

---

## 4. Framework Bugs Fixed for Device Discovery & Info

1. **`D:\danphe-web\src\dolp\core-js\jsx\TitanJSXCompiler.js` line 679:**
   - Previously set `props.page = String(sym.val)` whenever `sym.val !== undefined`, stamping bogus `page:<reg>:0` onto every `FormRegister` data field (`devInfo.id`, etc., whose default value is `0`).
   - **Fix:** Guarded with **`sym.isRoute`**.
2. **`D:\danphe-web\src\dolp\bundle\TitanBundler.js` lines 72–80:**
   - Skips default `props.page` stamping for `isRxText` (`span`/`p`/`h1..h6`/`label` with `rx`) and `<list rx={...}>`.
   - Without this, `TitanDeviceFinder.getDevice()` firing `TitanBus.tx(listReg, 0, count)` triggered `switchRoutePage(listReg, count)` and hid the entire `<list>` (`nowVis=false`).
3. **`D:\danphe-web\src\cli\helpers\packSeedBlock.js` lines 72–84:**
   - Sorts imported component/page files by **JSX render order** in `App.jsx` (not `import` statement order) so multi-list apps (`DevicesPage` `<list rx={discovered}>` + `RightRail` `<list collection="contacts" data={contacts}>`) always attach seed rows to the correct `0x32` register (`0x9074`, `rowCount = 5`).

---

## 5. Verification Checklist (2026-12-21)

- **Native (`emulator-5554`, `11,142 bytes` hotpatch):**
  - `Info` populated: `59c43dabaaab2d33`, `10.0.2.15`, `Google sdk_gphone64_x86_64`, `Terminal-Google sdk_gphone64_x86_64`, `ONLINE`.
  - `Scan` populated 4 live peers: `DanpheHost (10.0.2.2)`, `DanpheHost (192.168.1.11)`, `HTTP (10.0.2.2:9090)`, `HTTP (192.168.1.11:9090)`.
  - `RightRail` (`0x9074`) kept `rowCount = 5` contacts untouched.
- **Web (`http://localhost:9090/`):**
  - `nav::users` / `nav::devices` / `nav::settings` emit `data-route-tx="10"` and `data-tx-val="0|2|1"`.
  - `has div[data-rx selector: true`, `has removeAttribute tb-text: true`, `has device:info handler: true`, `syntaxErrors = 0`.
