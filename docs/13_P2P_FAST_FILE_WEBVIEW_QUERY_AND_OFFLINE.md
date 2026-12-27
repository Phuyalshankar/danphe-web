# 13. P2P Fast File/Gallery Sync, WebView Bridge, Offline Query & `/db` Parity

> Single-source sync reference for `danphe-web` (`RegisterDomainBinder.js`, `TitanJSXCompiler.js`, `HttpDashboardServer.js`, `TcpRegisterHighway.js`) and `danphe-native-pro` (`register-plan/`). Zero-JSON core, Zero-Regex, 100% offline-capable.

---

## 1. Universal P2P File & Media Sync (`0x03B1 REG_P2P_SYNC`, Slots `10..16`)

`reg('p2p { col, target, payload, send, status, clear, count, tag, group, fileSend, filePct, fileStatus, fileOpen, autoShareCh, fileCancel, fileAcceptMode }')`

| Slot | Field (`p2p.*`) | Dir | Description |
|---|---|---|---|
| `10` | `fileSend` | TX (Int `1..255`) | Pick & announce a local file/video on channel `p2p_ch<N>` over LAN TCP (`TitanFastFilePipe`, dynamic port fallback from `9097`) |
| `11` | `filePct` | RX (Int `0..255`) | Analog transfer progress (`0x4200` per-item key `p_<id>`) |
| `12` | `fileStatus` | RX (String) | Live speed / status label (per-item key `a_<id>`) |
| `13` | `fileOpen` | TX (String `fileId`) | Tap item: Downloads, Cancels if active, or Opens `MediaStore` `content://` URI when ready (`action="mov:fileId->945:13"`) |
| `14` | `autoShareCh` | TX (Int `0`=`OFF`, `1..255`) | Opt-in auto-share of `0x0493:1` WebView downloads to `p2p_ch<N>` (`0` = private default) |
| `15` | `fileCancel` | TX (String `fileId` / `"*"`) | Cancel active transfer by ID or `"*"` for all active transfers |
| `16` | `fileAcceptMode` | TX (Int `0`/`1`) | `0` = direct download on tap (default), `1` = Accept/Decline consent dialog |

- **Transport:** 1-Lane sequential Zero-FUSE stream + IEEE 802.11z TDLS + `WifiLock` + `PARTIAL_WAKE_LOCK` + exact-byte auto-resume + Catch-Up Sync (`'SY'` beacon on `onActivityResumed`).
- **MediaStore routing:** `image/*` -> `Pictures/Danphe`, `video/*` -> `Movies/Danphe`, other -> `Downloads/Danphe` (with `IS_PENDING`).

---

## 2. Universal Many-to-Many Relation Link (`0x03B2 REG_REL_LINK`)

`reg('rel { parent, toggle, badge, count, gateReg, gateVal, clear }')`

| Slot | Field (`rel.*`) | Dir | Description |
|---|---|---|---|
| `1` | `parent` | TX (String) | Active parent key (e.g. selected group/folder/project ID) |
| `2` | `toggle` | TX (String) | Toggle child key membership under active `parent` (persisted in C++ KV `sys:rel_links`) |
| `3` | `badge` | TX (String) | Badge label shown on linked children via `key:relBadge` (default `"✓"`, e.g. `"M"`) |
| `4` | `count` | RX (Int) | Live linked child count for active `parent` |
| `5..6` | `gateReg`, `gateVal` | TX (Int) | Optional guard requiring `gateReg == gateVal` before `toggle` fires |
| `7` | `clear` | TX (Int) | `1` clears all child links for active `parent` |

---

## 3. Embedded WebView Download, Auto-Fill & Cookies (`0x0490 - 0x0493`)

`reg('webview { ctrl, url, title, fill, cookies, state, progress, callback, dlFolder, dlPath, dlAsk, dlState }')`

| Register | Slot | Field (`web.*`) | Dir | Description |
|---|---|---|---|---|
| `0x0490` | `0` | `ctrl` | TX | `1`=Reload, `2`=Back, `3`=Forward, `4`=Stop, `5`=ClearCache, `6`=ClearCookies |
| `0x0491` | `0` | `url` | TX/RX | Active or target `http(s)://` URL |
| `0x0491` | `1` | `title` | RX | Current page title |
| `0x0491` | `2` | `fill` | TX | Auto-fill text into active/first `[contenteditable="true"]` / `textarea` / `input` (buffers until `onPageFinished`) |
| `0x0491` | `3` | `cookies` | TX | `1` = Persistent `CookieManager` ON (default), `0` = Clear & Disable |
| `0x0492` | `0..2` | `state`, `progress`, `callback` | RX | Load state (`0..3`), progress (`0..100`), OAuth/Payment redirect URL |
| `0x0493` | `0` | `dlFolder` | TX | Target subfolder under `Pictures`/`Movies`/`Downloads` (default `"Danphe"`) |
| `0x0493` | `1` | `dlPath` | RX | Local `file://` path of downloaded media (auto-renders in `<img rx="0x0493" slot="1" />`) |
| `0x0493` | `2` | `dlAsk` | TX | `0` = Auto-save (default), `1` = Prompt folder dialog |
| `0x0493` | `3` | `dlState` | RX | `0`=Idle, `1`=Downloading, `2`=Saved, `3`=Error |

- **Download Interception:** Handles `http(s)://` (with per-hop 302 redirect cookies + JS `fetch` fallback), `data:`, `blob:` / sandboxed `blob:null/` (`URL.createObjectURL` cache + rendered `<img>` fallback), `<a download>`, `window.open`, and image long-press.
- **Action Wire (`url:https://...`):** Standalone `action="url:https://..."` or piped `action="bus:10:0:2|mov:body->1169:2|url:https://..."` dispatches `0x0491:0` first so `0x0491:2` buffers cleanly for the target page.

---

## 4. Offline `<list>` Query Engine & Form-to-List Append

- **Query Domain:** `reg('dataio { search, filter, sort }')` binds directly to C++ disk-backed `<list>` adapters via `TitanListQueryEngine.kt`:
  - `0x0382` / `0x00E7` (`search`): substring match (`"query"` or `"collection|query"`)
  - `0x0404` / `0x00E8` (`filter`): key/value match (`"key=val"` or `"collection|key=val"`)
  - `0x0405` / `0x00E9` (`sort`): `0`=ASC, `1`=DESC, or `"field:asc"` / `"field:desc"`
- **Form -> `<list>` Append:** `action="db:add:<listReg>:<k1,k2,...>"` reads form slots `1..N`, appends to C++ WAL (`nativeAppendRowFields`), clears form slots, refreshes `<list>`, and emits `'TB' 0x2A` to `:9091`.
- **Compiler Standalone `slot="N"`:** `TitanJSXCompiler.js` now honors numeric `slot="N"` on raw hex `tx`/`rx` bindings even outside `<card>` containers.

---

## 5. `danphe-pro dev` `:9090/db` Console & Offline Cold Boot

- **`HttpDashboardServer.js` (`:9090`):** Now mounts `/db` and `/api/db/*` via `DbAdminHandler.js` backed by the project's `titan_data.wal`.
- **`TcpRegisterHighway.js` (`:9091`):** Reassembles split TCP `'TB'` frames (`meta._tbPending`) and persists `0x2A`/`0x2C`/`0x2D` CRUD frames into `titan_data.wal` via `DanpheDevHub`.
- **Cold Offline Boot:** `MainActivity.kt` loads the newest cached hotpatch bundle (when newer than APK install time) before falling back to `assets/app.dolp`, and `TitanListAdapter.init` initializes C++ disk (`initDisk`) before `refreshCountOnly()`.
