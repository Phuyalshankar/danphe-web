# Dev Server, Security & Operations

How the Danphe-Web dev server runs, what it protects by default, and which
environment variables control exposure. Read this before exposing a server
beyond your LAN.

## Run modes

| Command | HTTP | TCP binary engine | Notes |
|---|---|---|---|
| `npm run dev` / `npm start` (`server.js` demo) | 7080 | 7081 | Ports from argv: `node server.js [httpPort] [tcpPort]` |
| `danphe dev` (DolphinCLI) | 9090 (default) | 9091 (default) | `DevServer` constructor defaults; options override |

Both modes also listen on the HotPatch compatibility TCP port **7788** and
UDP auto-discovery **9092** (LAN device offers). The dashboard is at
`/dashboard` (alias `/admin`).

## HotPatch watcher

- Watches the app directory recursively; triggers on `.jsx`, `.dolphin`,
  `app.js`, `components/`, `pages/`, `registers/` changes (`dist/`,
  `node_modules/`, `.git/`, build dirs are ignored).
- Debounced (150 ms), re-entrancy guarded, and the pending compile timer is
  cleared on `stop()` — no compile runs after shutdown.
- On compile: busts the Node require cache for project files, rebuilds the
  bundle, persists `dist/app.dolp` (and the Android assets copy when present),
  broadcasts TCP `0x01 FULL_RELOAD` to devices and an SSE `reload` to browsers.
- An initial compile is scheduled at watcher start.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DANPHE_CORS_ORIGIN` | `*` | `Access-Control-Allow-Origin` value for all routes |
| `DANPHE_AUTH_TOKEN` | unset (LAN mode) | When set, sensitive endpoints require the token (see below) |
| `DANPHE_TITAN_BUS_PATH` | `titan-bus` package | Titan-Bus module override for DevServer |
| `DANPHE_DOLPHIN_CSS_PATH` | unset | Explicit DolphinCSS file for `/dolphincss.css` (priority over local/npm) |
| `DANPHE_BUTTON_PATH` | unset | Danphe button/ThorVG module path override |
| `DANPHE_MONGO_URL` | `mongodb://127.0.0.1:27017/danphe` | Default MongoDB URL for `createDatabase({type:'mongodb'})` |
| `DANPHE_DB_URL` | unset | Default URL for Postgres/MySQL adapters |
| `DANPHE_FLIP_DB_TYPE` | `titan` | FlipCard delegation backend: `titan`/`sqlite`/`mongodb`/`postgres`/`mysql` |
| `DANPHE_FLIP_DB_URL` | `DANPHE_DB_URL`/`DANPHE_MONGO_URL` | Flip external DB connection URL |
| `DANPHE_FLIP_DB_FILE` | `<watchDir>/danphe_flip.sqlite` | Flip SQLite file (sqlite backend) |
| `DANPHE_FLIP_DB_COLLECTIONS` | `items` | Collections seeded into SSR state at boot |
| `DANPHE_MODBUS_CONFIG` | unset | Path to Modbus bridge JSON config (see below) |
| `ANDROID_NDK_HOME` / `ANDROID_CMAKE_HOME` | latest installed under SDK | Android build `local.properties` NDK/CMake dirs |

## Security defaults

- **Path traversal guard:** static files are only served from the watch dir,
  the framework root, or `assets/` — `../` escapes never leak files.
- **Body limits:** `/action` rejects bodies over 1 MB with `413`; uploads
  (`/upload`, `/api/upload`) reject over 25 MB with `413`.
- **Upload allowlist:** images limited to `.jpg/.jpeg/.png/.webp/.gif`;
  other types are accepted only in the video/audio groups, everything else
  gets `400 UNSUPPORTED_FILE_TYPE`.
- **TCP ingestion cap:** a device socket buffering over 1 MB is destroyed.
- **SSE hygiene:** dead browser clients are pruned on failed writes
  (`_pushSse`); broadcasts never accumulate stale sockets.
- **Demo state cap:** `server.js` register `stateMap` stops accepting new
  keys at 10,000.
- **Optional token auth:** with `DANPHE_AUTH_TOKEN` set, `POST /action`,
  `POST /upload`/`/api/upload`, and `GET /dashboard`/`/admin` require the
  header `x-danphe-token: <token>` (GET also accepts `?token=`), otherwise
  `401 UNAUTHORIZED`. CORS preflight (`OPTIONS`) stays open. Without the
  token the server logs a LAN-mode warning at startup.
- **CORS:** single configurable origin via `DANPHE_CORS_ORIGIN`
  (default `*` for LAN development).

## Compression

HTML and CSS responses are gzipped when the client sends
`Accept-Encoding: gzip` (encoding is set at `writeHead` time and
`Content-Length` is stripped). The demo page is ~173 KB raw → ~31 KB on the
wire. SSE streams and binary downloads are never compressed.

## SSR fallback behaviour (important)

- If app code fails to parse/render, SSR serves a fallback page **with HTTP
  200** but now with a loud red banner (`SSR render failed: ...`) and a full
  stack log on the server console. Never trust status codes alone — verify
  content markers (page heading, title, `data-icon-family`).
- A fresh process may render the fallback for its first requests while the
  JSX pipeline (`src/index` require extensions) warms up. `_renderWebApp`
  pre-registers the pipeline before evaluating app code; tests poll for real
  markers (`test_client_bundle.js`, `test_icon_value_bucket.js`).

## Graceful shutdown

`DevServer.stop()` clears the pending compile timer, closes the watcher,
UDP discovery, TCP servers, SSE clients and the HTTP server.
`DolphinServer.stop()` destroys device sockets and closes both TCP listeners.

## Modbus instruments bridge (solar inverters, meters, PLCs)

Classic instruments speak Modbus, not Titan-Bus. `ModbusBridge`
(`src/protocol/ModbusBridge.js`, pure JS — no driver install) translates
Modbus TCP (MBAP) or RTU-over-stream frames into Titan registers:

```json
{
  "transport": { "type": "tcp", "host": "192.168.1.50", "port": 502 },
  "slaveId": 1,
  "pollMs": 2000,
  "registers": [
    { "reg": 50050, "fc": 3, "address": 0, "type": "float32", "name": "pv.voltage" },
    { "reg": 50051, "fc": 3, "address": 2, "type": "uint16", "scale": 0.1, "name": "battery.soc" }
  ]
}
```

`transport`, `slaveId` and `registers[]` are required developer
configuration. The framework core intentionally has no device defaults:
TCP needs an explicit host/port, RTU `portPath` needs an explicit
`baudRate`, and register addresses/types/scales come from the instrument
manual via config — never from framework code.

Point `DANPHE_MODBUS_CONFIG` at this file (demo `server.js`) or pass
`modbus: config` to `new DevServer(...)`. Polled values are broadcast to
TCP devices (`broadcastRegister`) and web clients (SSE `register` patch,
so `rx="50050"`-style bindings update live); `writeRegister(reg, value)`
writes back through the same mapping (FC06/FC16). Addresses are 0-based
protocol addresses — check the instrument manual's register map. RTU
transports accept any duplex stream (e.g. a `serialport` instance);
CAN bus still needs a Linux SocketCAN gateway translating to registers.

Function codes are per-register developer config: reads 01 coils /
02 discrete inputs / 03 holding / 04 input registers; writes
05/06/15/16 (explicit `writeFc` or inferred from kind/value). Each mapping
may carry its own `slaveId`/`unitId` for multi-device buses (the global
`slaveId` is only a fallback). 32-bit word/byte order via `wordOrder`
(`ABCD`/`CDAB`/`BADC`/`DCBA`); RTU serial options (`dataBits`, `parity`,
`stopBits`, …) pass through to `serialport`. No device defaults are baked
in: transport endpoint, baud rate, slave/unit id and register map are
developer-supplied config. DevServer also accepts `modbus: [cfg, ...]` or
`modbus: { devices: [cfg, ...] }` for multiple bridges.

RTU over USB serial (e.g. an ESP8266 NodeMCU slave — firmware in
`examples/modbus-esp8266-slave/`): set the transport to
`{"type":"rtu","portPath":"COM4","baudRate":9600}` (requires the optional
`serialport` dependency: `npm install serialport`).

## Attaching other protocol gateways (HL7, MQTT, CAN, custom)

Protocol gateways attach to the Titan-Bus register model — the core
framework never changes per protocol:

- **In-process gateway module** (loaded from project `server.js` /
  `app.logic.js`): call `server.publishRegister(reg, value)`. Numeric regs
  broadcast to TCP devices + web (`register` patch, int16-rounded on the
  wire); named keys (e.g. `hl7.patient.name`) go to web state + device
  `PATCH_STATE`. Floats/strings belong on named keys.
- **Out-of-process gateway** (another language/machine): connect as a
  Titan-Bus TCP device (SISO frames to the TCP port) or POST actions to
  `/action` handled in `app.logic.js`.

New protocol = new gateway module only. Modbus is the built-in example
(`src/protocol/ModbusBridge.js`); HL7/CAN/MQTT gateways follow the same
publish-to-register contract.

## Verification commands

```bash
npm test                                   # main pipeline suite
node test/run_all.js                       # core framework modules
node test/test_devserver_hardening.js      # traversal, limits, auth, gzip, CORS, SSR
node test/test_client_bundle.js            # updateDOM/SSE/router client contract
node test/test_icon_value_bucket.js        # icon buckets, int ids, live attrs
node test/test_titandb_support.js          # CRUD, WAL replay, compaction, SISO ingest
node test/test_thirdparty_db.js            # SQLite/Mongo/PG/MySQL adapters
node test/test_modbus_bridge.js            # Modbus TCP bridge vs fake instrument
```

## Production checklist

- Set `DANPHE_AUTH_TOKEN` and `DANPHE_CORS_ORIGIN` to your real origin.
- Terminate TLS at a reverse proxy — never expose DevServer directly.
- Back up WAL/SQLite database files; call TitanDB `compact()` for growing
  WALs (auto-compacts above 10 MB by default, `compactThreshold` to tune).
- Run the full test list above before deploying.
