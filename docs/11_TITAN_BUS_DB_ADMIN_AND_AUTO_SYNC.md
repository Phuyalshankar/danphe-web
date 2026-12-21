# 11 — Official Titan-Bus Wire Sync, `/db` Admin Console & Auto-Save on Connect

> **Date:** 2026-12-21  
> **Official Protocol SSOT:** `D:\titan-bus` and `D:\titan-bus-udp` (`titan_protocol.h` is byte-for-byte identical in both repos)  
> **Rule:** Zero custom wire frames (`'ST'` / `'SD'` forbidden). Zero HTTP `/api/*` for internal device sync. Zero unrequested `.kt` edits.

---

## 1. Official `titan-bus` / `titan-bus-udp` Protocol Alignment

Both `AI.md` files now point directly to the official protocol repositories:
- [D:\danphe-web\AI.md](file:///D:/danphe-web/AI.md)
- [D:\danphe-native-pro\AI.md](file:///D:/danphe-native-pro/AI.md)

### Valid Signatures Only
| Signature | Hex | Frame | Purpose |
|---|---|---|---|
| `'TB'` | `0x5442` | 24-byte header + payload | Macro frame (`0x2A`, `0x2C`, `0x2D` CRUD sync, P2P, signaling) |
| `'SI'` | `0x5349` | 6-byte fixed | Micro SISO register packet (`['S','I', reg_hi, reg_lo, val_hi, val_lo]`) |
| `'SS'` | `0x5353` | 7-byte fixed | Secure SISO with 8-bit rolling token |
| `'TD'` | `0x5444` | 16-byte header | Multi-channel disk/chunk stream |
| `'TC'` | `0x5443` | 16-byte header | Component capsule |
| `'TU'` | `0x5455` | 16-byte header | Titan UDP 0-RTT media/SISO |

### Legacy Mismatches Removed
- **`TitanHotpatchReceiver.kt`:**
  - Replaced non-standard **`'SD'` (`0x5344`, 13-byte)** with official **6-byte `'SI'` (`0x5349`)** in `sendSiso()`.
  - Replaced non-standard **`'ST'` (`0x5354`)** with official **24-byte `'TB'` (`0x5442`, `version = 0x02`, `cmd = 0x2A`, `flags = 0x01`)** in `sendTitanCrud()` / `sendSisoString()`.
- **`DolphinWebEngine.js`:**
  - Removed ad-hoc `fetch('/api/db/...')` calls from `device:find` / `device:info` so Web does not bypass Titan-Bus.
- **`DevServer.js`:**
  - Added `_handleTitanCrud(cmd, payloadBuf, senderId)` handling official **`0x2A` (`RX_INGEST`)**, **`0x2C` (`DOC_UPDATE`)**, **`0x2D` (`DOC_DELETE`)** with JSON `{ col, data }`.
  - Merges by Primary Key (`_id` / `id` / `deviceId`) so repeated updates never create duplicate documents, updates `_flipSeed[col]`, and pushes SSE patches.

---

## 2. Relational `devices` ↔ `device_info` Auto-Save (Zero Duplicates)

| Collection | Primary Key (`_id`) | Foreign Key | Fields |
|---|---|---|---|
| `devices` | `<deviceId>` (canonical, mDNS `danphe-` prefix & `(2)` suffix stripped) | — | `deviceId`, `name`, `ip`, `source` (`SISO`, `mDNS`, `TCP`, `HTTP`), `status` |
| `device_info` | `info_<deviceId>` | **`deviceId`** (auto-indexed by `TitanDB.fkIndex`) | `deviceId`, `id`, `ip`, `ispIp`, `model`, `phone`, `username`, `location`, `status` |

### Relational Join Query
```js
const joined = titanDb.join('devices', 'device_info', 'deviceId', 'info');
```
- Verified on live `D:\telecom-test\titan_data.wal`: `59c43dabaaab2d33` returned `infoCount: 1`, `infoModel: "Google sdk_gphone64_x86_64"`, `infoIp: "10.0.2.15"`.

### Auto-Save on TCP Connect (No `Info` / `Scan` Buttons Required)
- **`D:\telecom-test\App.jsx`** stays clean (`<AppBar />` + `<RightRail />` only; `DevicesPage.jsx` removed).
- **`TitanHotpatchReceiver.kt`** invokes `TitanDeviceManager.getDeviceInfo(context)` immediately after `activeOut = socket.getOutputStream()` on connection.
- **`TitanDeviceManager.kt`** reads real GNSS/Network location directly from existing `LocationDriver` registers via **`TitanBus.getLastInt(RegSymbols.LOCATION, 1/2/5)`** (`0x0163`, zero duplicate `LocationManager` code) and publishes slot `7` (`location`) as `"lat,lng (±acc m)"`.
- Note on boot permission prompt: `HardwarePermissionGate.kt` is opt-in via `assets/hardware_permissions_boot.txt` (`"1"`). Without permission or GPS fix, real devices send `"NO_GPS"` on slot `7` instead of fake coordinates.

---

## 3. `/db` TitanDB Admin Console (`D:\danphe-web\src\db\`)

- **[DbAdminHandler.js](file:///D:/danphe-web/src/db/DbAdminHandler.js)** — handles:
  - `GET /db` → Admin UI
  - `GET /api/db` → All collections & documents (dev/debug inspector)
  - `GET /api/db/:col` → Single collection
  - `POST /api/db/:col`, `PUT|PATCH /api/db/:col/:id`, `DELETE /api/db/:col/:id`
- **[dbAdminHtml.js](file:///D:/danphe-web/src/db/dbAdminHtml.js)** — dark-slate CRUD UI with:
  - Sidebar collection list + count badges (safe `this.dataset.col` click handler)
  - **`Table View` / `JSON View` toggle**
  - `+ New Collection`, Add/Edit JSON modal, Delete (`this.dataset.id`), Refresh
- **URL:** `http://localhost:9090/db` (or LAN `http://<PC_IP>:9090/db`)
- **Scaling note:** Current `/db` loads full collections (ideal for dev & ≤5,000 docs). For 100k+ production datasets, switch `/api/db` to count-only + paginated `/api/db/:col?page=1&limit=50&q=...` or use SQLite/PostgreSQL/MongoDB via `DANPHE_FLIP_DB_TYPE`.

---

## 4. Verification Summary (2026-12-21)

- **Official `'TB' + 0x2A / 0x2D` TCP wire test (port `9091`):** Passed (upsert deduplicated to `1` doc; split `device_info` slots merged into `1` doc; `0x2D` deleted both).
- **Live Emulator (`org.danphe.nativepro`, `59c43dabaaab2d33`, APK `5,544,249 bytes`):**
  - Launched with clean `App.jsx` (zero button tap) → auto-updated `devices` (`_updatedAt: 1797865182643`) and `device_info` (`_updatedAt: 1797865182651`, `location: "37.421998,-122.084000 (±5m)"`).
- **Live Real Phone (`HONOR ABR-NX1`, `094b7d18ac9563ae`, `192.168.1.8`):**
  - Synced into `device_info` (`_id: "info_094b7d18ac9563ae"`, `model: "HONOR ABR-NX1"`, `ip: "192.168.1.8"`, `status: "ONLINE"`). Slot `7` reported `NO_GPS` until Location permission/fix is granted.
- **`/db` UI:** `syntaxErrors: 0`, `dataset.col` / `dataset.id` safe handlers, `JSON View` toggle verified.
