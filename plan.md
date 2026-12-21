# ☀️ Danphe-Solar Plant WebApp — Updated Prompt + Plan (Danphe-Web अनुसार)

> **स्थिति:** यो फाइल पुरानो prompt को Danphe-Web संस्करण हो।
> पुरानो prompt अर्कै framework (Next.js + FastAPI + Kafka) का लागि बनेको थियो — यो repo मा त्यो लागू हुँदैन।
> **स्थिति अपडेट:** Phase 0 scaffold + DB निर्णय + Login/Register लागू भइसकेको छ — विवरण §८ मा।
> **प्रस्तावित App folder:** `D:\danphe-solar-app\` (D: drive मा, `danphe-web` repo बाहिर — framework core `src/` छुँदैन)

---

## ०. पुरानो prompt मा के गलत थियो → Danphe-Web मा के हुन्छ

| पुरानो prompt (अर्को framework) | Danphe-Web मा सही बाटो (verified, यो repo बाट) |
|---|---|
| React (Next.js) + TypeScript + Tailwind CSS | Danphe JSX (Zero-VDOM) + **DolphinCSS** (`card glass`, `fx-neon` …)। Hooks/`useState`/`fetch` **छैन** — state भनेको Titan-Bus register `rx`/`tx` हो |
| Recharts / Apache ECharts | Framework मा chart library **छैन**। Phase-1: आफ्नै SVG/CSS bar component; ECharts browser-side मात्र optional enhancement (`.dolp` मा जाँदैन) |
| Three.js / Mapbox (3D) | Phase-1: 2D site-map grid (DolphinCSS div grid, faulty array = रातो)। Heavy page आए `<column data-page="REG:VAL">` isolation नियम पालना गर्ने |
| Python FastAPI / Node NestJS + API Gateway | **Server logic = bus मात्र।** `server.js` + `app.logic.js` का `{ rx, tx, value, values }` handler हरू। REST route file बनाउने होइन |
| TimescaleDB / TDengine | Default **TitanDB** (`titan_data.wal`)। Metadata ठूलो भए `createDatabase({type:'postgres'})` / `DANPHE_FLIP_DB_TYPE=postgres`। Timescale = scale-test पछि मात्र candidate |
| MQTT + Kafka pipeline | MQTT = **gateway module** (core नछोइकन) → `server.publishRegister(reg, val)`। Kafka MVP मा **छैन** — throughput प्रमाणित भएपछि मात्र external gateway |
| JWT + RBAC (built-in भनिएको) | Built-in मा JWT **छैन**। भएको: `DANPHE_AUTH_TOKEN` (`x-danphe-token`, `/action`+`/upload`+`/dashboard`)। Role/multi-tenant Phase-3 मा `app.logic.js` handler भित्र check गरेर थप्ने |
| Microservices | एउटा Node server (`server.js`, HTTP 7080 / TCP 7081) + gateway modules। Microservice विभाजन अहिले होइन — पहिला proven MVP |

**पहिल्यै तयार आधार (नयाँ बनाउनु पर्दैन, reuse गर्ने):**

- `components/TitanSolarCard.jsx` — live register `50050` PV V, `50051` PV A, `50052` Power W, `50053` Battery %, `50054` Grid V, `50055` Temp °C, `50056` Energy Wh, `50057` Setpoint (ESP8266 WiFi TCP, SISO)
- `examples/modbus-esp8266-slave/modbus-solar.json` — त्यही `50050–50057` mapping Modbus RTU (`COM4`, 9600, `pollMs:2000`) बाट
- `src/protocol/ModbusBridge.js` — built-in, config-only: transport/slaveId/register map सबै developer config बाट, framework मा device default छैन

---

## १. UPDATED PROMPT (अर्को session / AI लाई copy-paste गर्ने तयार prompt)

```
You are a senior Danphe-Web architect and solar domain expert.
Build a Solar Plant Monitoring WebApp INSIDE the Danphe-Web pattern of
D:\danphe-web — NOT Next.js/React/FastAPI. First read AI.md and
docs/01_GETTING_STARTED.md, docs/08_DEV_SERVER_SECURITY_AND_OPS.md,
app.jsx, app.logic.js, server.js, pages/HomePage.jsx,
components/TitanSolarCard.jsx, components/FlipItemsCard.jsx and
examples/modbus-esp8266-slave/modbus-solar.json. Copy the demo pattern;
do not invent APIs that are not in this repo.

STACK (only what danphe-web provides):
- Frontend: Danphe JSX, Zero-VDOM, DolphinCSS tokens (card/glass/fx-*),
  <icon name="sun_bright" size={16}/> (560-icon set, snake_case).
  NO React hooks, NO fetch/axios, NO Tailwind import, NO file routing.
- Routing: app.jsx मा export const nav = reg('nav:: dashboard, plants,
  devices, alarms, reports, settings'); र <div page={nav.dashboard}>।
  server.js को auto-router pageMap ले nav index सँग मिल्नुपर्छ — नत्र
  silent fallback हुन्छ (verify गर्ने)।
- State/Logic: Titan-Bus registers + app.logic.js handlers
  ({ rx, tx, value, values }). Browser बाट POST /action जान्छ,
  server tx() गरेपछि SSE patch (/bus/stream) ले DOM update गर्छ।
  Handler key र JSX को tx="..." ठ्याक्कै मिल्नुपर्छ।
- Backend: Node server.js (DevServer, HTTP 7080 / TCP 7081)।
  नयाँ protocol = gateway module only, attach point
  server.publishRegister(reg, val) — DevServer/engine मा
  protocol-specific code नथप्ने (AI.md §६.५)।
- Database: TitanDB default (put/get/find/query/update/remove;
  id GLOBAL हुन्छ). आवश्यकता परे createDatabase({type:'postgres'})
  वा DANPHE_FLIP_DB_TYPE=postgres|sqlite|mongodb|mysql (server-side मात्र).
- Ingestion: ModbusBridge (DANPHE_MODBUS_CONFIG) पहिलो hardware बाटो;
  ESP8266 Titan SISO TCP दोस्रो बाटो; MQTT पछि gateway module का रूपमा.

PAGES (pages/ मा, nav slot अनुसार):
1. Executive Dashboard — portfolio KPI: total generation,
   Performance Ratio (PR), availability, actual vs expected,
   financial summary. Components: KpiCard (TitanSolarCard pattern).
2. Plant Detail — एउटा plant: 2D site-map grid (array/block हरू,
   faulty = bg-red), inverter summary, weather card.
3. Device Explorer — inverter/string list, string V/I,
   Zero-Current र underperforming string auto-highlight.
   10,000 strings DOM मा कहिल्यै render नगर्ने — server-side
   query/pagination/filter, faulty-only view पहिले।
4. Alarm & Ticketing — real-time alarm list, acknowledge,
   work-order CRUD (FlipCard pattern: front=mirror, back=editable,
   Save/Delete TitanDB मा)।
5. Analytics & Reporting — daily/monthly generation, PR trend
   (SVG/CSS bars Phase-1), expected-vs-actual, export-ready tables।
6. Settings — plant/inverter config, Modbus config path,
   theme (danphe/laligurans/sagarmatha/everest/light — SettingsPage
   pattern reuse)।

DATA RULES:
- Named keys ले float/string राख्ने (जस्तै solar::p1.totalKw) —
  numeric register wire मा int16 हुन्छ, float त्यसमा हाल्ने होइन।
- Numeric register (50050…) hardware binding का लागि मात्र,
  प्रति inverter gateway config बाट।
- server.js demo stateMap cap = 10,000 keys। त्यसैले per-second
  per-string सबै register बनाउने होइन: gateway/inverter level मा
  aggregate गरेर, देखिने page ले मागेको inverter + faulty strings
  मात्र publish गर्ने। Full scan server-side (app.logic.js) मा।
- TitanDB collection हरू: plants, inverters, strings, meters,
  weather_stations, alarms, work_orders, daily_energy।
  Relationship field बाट (plantId, inverterId) — SQL join होइन।

ANOMALY (server-side, app.logic.js को solar::scan action):
- Daytime मात्र (G > 200 W/m²): string current < 0.1 A र sole
  peer strings > 2 A भए Zero-Current flag।
- Underperforming: string current < 0.8 × उही inverter का peer
  median (rolling 5 min) भए flag, hysteresis सहित।
- Dedupe: एउटा string+type+दिनमा एउटै alarm; alarm बनेपछि
  tx('solar::faultCount', n) र list refresh।

EXPECTED / PR:
- P_exp = P_peak × (G/1000) × (1 − 0.004×(T_cell−25)) × η_inv
- PR = Actual_energy / Expected_energy (weather-adjusted)
- Weather station नभएको plant मा G अनुमान label अनिवार्य।

SECURITY:
- DANPHE_AUTH_TOKEN सेट गर्ने, DANPHE_CORS_ORIGIN आफ्नो origin मात्र,
  TLS reverse proxy पछि मात्र expose गर्ने। Role check (Operator/
  Engineer/Viewer/Client) handler भित्र, remote control (writeRegister)
  Engineer+Operator मात्र + confirm register।

OUTPUT (यो क्रममा):
1. High-level architecture (ASCII) — Danphe bus केन्द्रमा
2. Page-by-page UI/data list (nav slot + register हरू सहित)
3. TitanDB collection schema + relationships
4. Action list (REST होइन — POST /action {action, value} contract)
5. Security strategy (token + Phase-3 role plan)
6. Phased implementation plan + verification commands

VERIFICATION (अनिवार्य):
- node --check हरेक बदलेको JS मा
- npm test, node test/run_all.js, node test/test_modbus_bridge.js,
  node test/test_titandb_support.js, node test/test_devserver_hardening.js
- HTTP 200 पर्याप्त होइन: page heading/title/data-icon-family marker
  curl/browser बाट check गर्ने (SSR fallback पनि 200 आउँछ)
- Port 7080 पुरानो process ले occupy गरेको छ भने blind restart होइन,
  पहिले PID check गरेर kill गर्ने (PowerShell)
```

---

## २. High-level architecture (Danphe-Web अनुसार)

```text
┌──────────────────────────── HARDWARE / SITE ────────────────────────────┐
│ Inverter(s) ──Modbus TCP/RTU──┐                                         │
│ String box / Meter ──Modbus───┤                                         │
│ ESP8266 node ──Titan SISO WiFi TCP──┐                                   │
│ Weather station ──────────────┤   (PV arrives later: MQTT gateway)      │
└───────────────────────────────┼───┼─────────────────────────────────────┘
                                ▼   ▼
┌──────────────────── DANPHE-WEB SERVER (server.js) ──────────────────────┐
│  ModbusBridge (built-in, DANPHE_MODBUS_CONFIG)                          │
│  MQTT gateway module (Phase-3, optional) ── publishRegister() ──┐       │
│                                                                 ▼       │
│  DevServer ── HTTP 7080 (SSR pages) + TCP 7081 (device bus)     │       │
│      │  ▲                                    Titan-Bus registers│       │
│      │  └── SSE patch (/bus/stream) ────────────────┐            │       │
│      ▼                                              ▼            ▼       │
│  app.logic.js handlers: solar::scan (anomaly), alarm::create,  │
│                         wo::save (Flip CRUD), pr::compute       │
│      │                                                          │
│      ▼                                                          │
│  TitanDB (titan_data.wal)  ── ठूलो भए ──► Postgres/SQLite     │
│  collections: plants/inverters/strings/alarms/work_orders/...   │
└─────────────────────────────────────────────────────────────────────────┘
                                ▲ SSE patch / POST /action
┌──────────────────────────── BROWSER (Zero-VDOM) ────────────────────────┐
│  app.jsx nav slots ─► pages/DashboardPage.jsx, PlantDetailPage.jsx,    │
│  DeviceExplorerPage.jsx, AlarmTicketPage.jsx, AnalyticsPage.jsx        │
│  rx="solar::p1.totalKw"  →  live DOM update (full re-render छैन)        │
│  tx="alarm::ack"          →  POST /action → SOMETHING server मा        │
│  UI: DolphinCSS card/glass/fx-*, <icon name="..."/>                     │
└─────────────────────────────────────────────────────────────────────────┘
```

**महत्वपूर्ण सीमा (plan ले लुकाउने होइन):**

1. Demo `server.js` को `stateMap` cap **10,000 keys** हो — 10,000 string × per-second live register यसबाट हुँदैन। त्यसैले: ingestion gateway मा aggregate → server मा scan → देखिने summary मात्र `tx()`. Full string data DB querying बाट।
2. Numeric register wire मा **int16** हुन्छ — power/temp जस्ता float/decimal मान named key मा राख्ने, numeric मा scaled integer मात्र (जस्तै `modbus-solar.json` को `scale: 0.1`)।
3. **JWT/RBAC/MQTT/Kafka/TimescaleDB built-in छैनन्** — सबै Phase-2/3 को gateway/handler काम हो, framework core छोइने छैन।

---

## ३. Page-by-page UI/UX + data requirements

Routing नियम: `app.jsx` मा nav slot थप्ने + `<div page={nav.x}><Page/></div>` + `server.js` pageMap index मिलाउने। अरू केही चाहिँदैन (file-based routing छैन)।

| Nav slot | Page file | Key widgets/components | Live register (rx) / Action (tx) |
|---|---|---|---|
| `nav::dashboard` (0) | `pages/DashboardPage.jsx` | `KpiCard` ×4 (Total MW, PR %, Availability %, Revenue Rs), Actual-vs-Expected bars, plant status strip (HomePage pattern), active alarm badge | `rx="solar::totalKw"`, `solar::pr`, `solar::faultCount`; `tx="dashboard::refresh"` |
| `nav::plants` (1) | `pages/PlantDetailPage.jsx` | `PlantMapGrid` (array → div grid, fault=रातो, ok=हरियो), `InverterSummaryCard`, `WeatherCard` (G, T°ambient, wind) | `rx="solar::p1.mapFault"`; `tx="plant::select"` |
| `nav::devices` (2) | `pages/DeviceExplorerPage.jsx` | `InverterListCard`, `StringTableCard` (filter: All/Faulty/Zero), `StringDetailCard` (FlipCard mirror pattern) | `tx="devices::query"` (filter+page values सहित) → server ले TitanDB query गरेर list register मा हाल्छ |
| `nav::alarms` (3) | `pages/AlarmTicketPage.jsx` | `AlarmListCard`, `WorkOrderFlipCard` (FlipItemsCard pattern: `collection="work_orders"`, slot 1..8 template) | `tx="alarm::ack"`, Flip `target=save/delete` |
| `nav::reports` (4) | `pages/AnalyticsPage.jsx` | `EnergyBarChart` (SVG/CSS bars), PR trend, daily/monthly table, expected-vs-actual | `tx="report::range"` (daily/monthly) |
| `nav::settings` (5) | `pages/SettingsPage.jsx` | Theme switch (demo pattern reuse), Modbus config info, tenant/role info | `tx="theme::danphe"` आदि (demo handlers) |

> **⚠️ server.js pageMap चेतावनी:** demo `server.js` मा auto-router pageMap `home:0, telemetry:1, controls:2, settings:3…` hardcode छ। नयाँ app को `server.js` मा यो map `dashboard:0, plants:1, devices:2, alarms:3, reports:4, settings:5` बनाउनैपर्छ — नत्र nav action silent fallback हुन्छ। यो scaffold चरणको पहिलो verification item हो।

---

## ৪. Database schema (TitanDB collections)

Default TitanDB; id **global** हुन्छ (collection-scoped होइन) — id बनाउँदा prefix प्रयोग गर्ने (`plant_1`, `inv_1_03`, `str_1_03_07`)।

```text
plants           { id, tenantId, name, capacityKw, lat, lng, tariffRsPerKwh, status }
inverters        { id, plantId, name, capacityKw, slaveId, transport, status }
strings          { id, inverterId, plantId, index, modules, peerGroup, status }
meters           { id, plantId, type(export/import), status }
weather_stations { id, plantId, ghiSensorId, tempSensorId, windSensorId }
alarms           { id, plantId, inverterId?, stringId?, type(ZERO_CURRENT|UNDERPERF|WEATHER|DEVICE_OFFLINE),
                   severity, status(open|ack|closed), firstSeen, lastSeen, dedupeKey }
work_orders      { id, alarmId?, title, assignee, priority, status(open|doing|done), slot_1..slot_4 (Flip) }
daily_energy     { id(=plant_1_2026-12-13), plantId, date, actualKwh, expectedKwh, pr, ghiKwhM2 }
string_readings  { id, stringId, ts, voltageV, currentA }   ← minute-aggregate मात्र, per-second होइन
```

सम्बन्ध: `plants 1─N inverters 1─N strings`; `plants 1─N alarms/work_orders/daily_energy`। Query: `find('strings', s => s.inverterId === 'inv_1_03')` जस्तै TitanDB API बाट।

**Live state DB मा होइन, register मा:** `solar::p1.totalKw`, `solar::p1.pr` जस्ता named key = अहिलेको मान (SSE patch); `string_readings`/`daily_energy` = पछि हेर्ने इतिहास।

---

## ৫. API endpoints list → Danphe action contract

REST route file **बनाइँदैन**। सबै action `POST /action {action, value}` → `app.logic.js` handler → `tx()` → SSE patch।

| Action | काम | Input (`value`/`values`) |
|---|---|---|
| `dashboard::refresh` | Totals/PR/fault count recompute | — |
| `plant::select` | Plant select गरेर map data पठाउने | `plantId` |
| `devices::query` | Inverter/string filter+page अनुसार list | `{plantId, filter, page}` |
| `solar::scan` | Anomaly scan (Zero/Underperforming) चलाउने | — (gateway tick ले पनि बोलाउन मिल्ने) |
| `alarm::ack` | Alarm acknowledge | `alarmId` |
| `wo::save` / Flip save | Work order create/update (TitanDB delegation) | Flip `values` |
| `report::range` | Daily/monthly report data | `{range:'daily'\|'monthly', plantId}` |
| `inverter::remoteSetpoint` | Remote command — Engineer+ role + confirm | `{inverterId, kw}` |
| `inverter::shutdown` | Emergency shutdown — role-gated, Phase-5 | `{inverterId}` |

External gateway contract: `server.publishRegister(reg, val)` (numeric = hardware register, named = web state) वा Titan TCP device connection। SSE: `GET /bus/stream`। Dashboard: `GET /dashboard` (token-protected)।

---

## ६. Security & authentication strategy

**अहिले built-in भएको (verify गरिएको — `docs/08_DEV_SERVER_SECURITY_AND_OPS.md`):**

- `DANPHE_AUTH_TOKEN` सेट भए `/action`, `/upload`, `/dashboard` मा `x-danphe-token` चाहिन्छ, नभए `401`
- `DANPHE_CORS_ORIGIN` आफ्नो origin मात्र (default `*` LAN mode — production मा कहिल्यै `*` होइन)
- Body limits (action 1 MB / upload 25 MB), upload allowlist, path-traversal guard, TCP 1 MB cap
- Production: TLS reverse proxy पछि मात्र expose, TitanDB WAL backup + `compact()`

**Phase-3 मा handler भित्र थप्ने (built-in भनिने होइन):**

- Role: `Operator` (ack+report), `Engineer` (+remote setpoint), `Viewer` (read-only), `Client` (आफ्नो tenant plant मात्र)
- Multi-tenant: हरेक collection मा `tenantId`, हरेक handler ले actor tenant सँग filter गर्ने
- Read-only role बाट `inverter::remoteSetpoint`/`shutdown` आए handler ले reject + `tx('alert_msg', …)`

---

## ७. Step-by-step phased implementation plan

### Phase 0 — Scaffold (अर्को चरण, यो plan पछि)
```powershell
danphe init danphe-solar-app      # D:\ मा — demo pattern copy हुन्छ
cd D:\danphe-solar-app
```
- `app.jsx` nav slots बनाउने + **server.js pageMap मिलाउने** (§३ चेतावनी)
- `TitanSolarCard` pattern बाट `KpiCard` सुरु गर्ने
- Acceptance: `npm run dev` → 7080 मा dashboard heading marker देखिने

### Phase 1 — MVP: Simulator + Dashboard + Plant Map (hardware छैन)
- `app.logic.js` मा simulator tick: काल्पनिक 1 plant / 4 inverter / 64 string, `tx('solar::p1.totalKw', …)` हरेक 2s
- Dashboard KPI + PlantDetail 2D map (faulty रातो — simulator ले एउटा string zero दिने)
- Acceptance: browser मा live update (SSE), `node --check`, test suite pass

### Phase 2 — एउटा वास्तविक उपकरण
- ESP8266 Titan SISO (`examples/titan-siso-esp8266-solar/`) **वा** Modbus inverter (`examples/modbus-esp8266-slave/modbus-solar.json` pattern, आफ्नो config file)
- Device Explorer (faulty-only filter पहिले) + `solar::scan` anomaly + Alarm list
- Acceptance: `node test/test_modbus_bridge.js` pass + real register `50050…` browser मा live

### Phase 3 — Weather, PR, Reporting, Ticketing
- WeatherStation → expected generation + PR, extreme-weather alert
- `AnalyticsPage` bars/tables, `WorkOrderFlipCard` (Flip CRUD) — spreadsheet ticketing यसले प्रतिस्थापन गर्छ
- Role check (handler-level) + tenant filter

### Phase 4 — Scale (प्रमाणित भएपछि मात्र)
- Postgres backend (`DANPHE_FLIP_DB_TYPE=postgres`), minute→hour rollup (`string_readings` aggregate)
- MQTT gateway module (दोस्रो site का लागि) — Kafka/TimescaleDB यसपछि मात्र मूल्याङ्कन, MVP मा होइन
- String querying सधैं server-side pagination मा, DOM मा 10k कहिल्यै होइन

### Phase 5 — Optional remote control
- `writeRegister` मार्फत setpoint/shutdown, Engineer+ role, confirm UI, audit log collection

### हरेक phase को verification (AI.md §६.६ अनिवार्य)
```powershell
node --check app.logic.js
npm test
node test/run_all.js
node test/test_devserver_hardening.js
node test/test_titandb_support.js
node test/test_modbus_bridge.js   # Phase-2 पछि अनिवार्य
# अन्त्यमा: curl/browser बाट content marker (heading/title/data-icon-family) — HTTP 200 मा नभरिने
# Port busy भए: पहिले PID check → kill → restart (PowerShell quoting trap: $/"" भएको inline node -e नलेख्ने)
```

---

## ८. निर्णय लागू भयो — Phase 0 + Auth सम्पन्न (2026-12-13)

स्वीकृत निर्णयहरू:

1. **Folder:** `D:\danphe-solar-app\` — `danphe init` बाट scaffold, demo pattern copy।
2. **DB — SQLite default (best for now), Postgres production option:**
   `createDatabase({type:'sqlite', filePath: solar_data.sqlite})` (`node:sqlite` built-in, install चाहिँदैन)।
   Multi-site भएमा `DANPHE_SOLAR_DB_TYPE=postgres` + `DANPHE_DB_URL` + `npm install pg` — code change छैन।
   TitanDB यहाँ प्रयोग हुँदैन (Flip deferred DB पनि SQLite मा राखिएको छ)।
3. **Login/Register:** `pages/LoginPage.jsx` + `pages/RegisterPage.jsx` + `app.logic.js` का
   `auth::register/login/logout` handler हरू। Password scrypt hash (`node:crypto`), self-register role = `viewer`,
   seeded admin = `engineer` (`SOLAR_ADMIN_USER`/`SOLAR_ADMIN_PASSWORD`, default `admin/admin123` — बदल्नैपर्छ)।
   Role gate: `inverter::remoteSetpoint` viewer लाई reject गर्छ।

लागू गर्दा भेटिएको reality (माथिको तालिका भन्दा फरक, जानाजान):

- Nav slot `dashboard` को सट्टा **`overview`** — `/dashboard` URL framework को reserved admin route हो, app route होइन।
  URL हरू: `/` (login) `/overview` `/login` `/register` `/plants` `/devices` `/alarms` `/reports` `/settings`
- `auth::currentUser` server register हो (single control-room console model) — per-browser session
  multi-tenant hardening Phase-4 मा (framework built-in session छैन)।
- Verification: `node --check` ×2, `npm test` (auth-smoke 7/7 PASS), live curl markers
  (`/`, `/overview`, `/login` — SSR fallback छैन), `POST /action auth::login` → 200,
  restart पछि पनि admin DB मा persistent।

बाँकी: Phase-1 simulator polish → Phase-2 वास्तविक Modbus/ESP8266 उपकरण (§७ अनुसार)।

### ८.१ UI पुनर्निर्माण — professional control-room layout (2026-12-13, दिउँसो)

DolphinCSS को `dolphin-admin-dashboard.html` template र वास्तविक प्लान्ट console हरू (FusionSolar,
SolarEdge, meteocontrol VCOM, ISA-101) बाट benchmark गरेर layout फेरियो:

- **Fixed 240px sidebar** (brand + plant card + Monitoring/System nav + operator/logout) + fluid main;
  1024px भन्दा सानोमा sidebar लुक्छ र top tab strip आउँछ।
- **Framework theme photo/gradient हटाइयो:** `server.js` ले startup मा `dolphincss` base + `ui/solar-ops.css`
  जोडेर `DANPHE_DOLPHIN_CSS_PATH` बाट serve गर्छ; `html/body/#app-root-container` मा solid `#070d19`।
  Sidebar/main layout `#app-root-container` भित्रको `.solar-shell` मा छ, किनकि theme engine ले root को className
  बदल्न सक्छ।
- **`card glass glow` प्रयोग बन्द** (glass = theme gradient, card = framework padding) → `solar-kpi` /
  `glass + border + rounded-2xl` panels।
- **Responsive grid आफ्नै class बाट** (`.kpi-grid`, `.split-grid`, `.flow-grid`, `.stat-grid-4`, `.alarm-grid`),
  किनकि engine ले `grid-cols-*` लाई inline style मा बदलेर `sm:/md:/xl:` variant लाई पेल्छ — यो नै desktop मा
  सबै कार्ड एक-स्तम्भ हुनुको कारण थियो।
- Live values SSR initial state मा पनि जान्छ (`tx` ले `devServer.state` mirror गर्छ) — reload मा 0 flash हुँदैन।
- Verification: `npm test` 7/7 PASS, 7 route marker PASS (fallback छैन), 1440px desktop + 371px mobile screenshot
  मा layout/overlap जाँचियो।

### ८.२ Framework-level fix — workaround होइन, जडमै (2026-12-13)

UI layout बिग्रनुको कारण app मा थिएन, framework मा थियो:

1. `src/web/WebCSS.js` — `html, body` मा Sagarmatha photo `!important` सधैं लाग्थ्यो →
   default solid `#070d19`; photo अब `.bg-everest` / `.bg-sagarmatha-photo` theme छान्दा मात्र।
2. `src/web/WebCSS.js` — responsive selector हरू single-escaped (`\:` ) थिए, जुन template literal बाट
   `.md:grid-cols-3` (invalid selector) बन्थ्यो → सबै breakpoint rule browser ले फाल्थ्यो। `\\:` मा सुधारियो,
   र `xl:grid-cols-2/3/5`, `md:grid-cols-6`, `md/xl:col-span-2`, `xl:hidden` थपियो।
3. `src/web/DolphinWebEngine.js` — theme sync ले `#app-root-container` को className **पूरै फाल्थ्यो**
   (`min-h-screen w-full flex flex-col font-sans bg-x`) → अब theme class मात्र add/remove, app का class सुरक्षित।
4. `src/web/DolphinWebEngine.js` (`_classNameToStyle`) — `grid-cols-*`, `flex`, `gap-*` आदि लाई inline style
   बनाइन्थ्यो, जसले `md:`/`xl:` variant लाई पेल्थ्यो → variant class (`:` भएको) अब inline गरिँदैन।
5. `src/web/WebCSS.js` — `space-y-*` / `space-x-*` utility नै थिएन (static dolphin-css मा `space-y-2`/`space-y-5`
   missing, engine ले child-combinator inline गर्न सक्दैन) → हरेक section/card टाँसिन्थ्यो। अब `space-y-1…10`,
   `space-x-2…4` core CSS मा थपियो (KPI मुनि 20px gap, कार्ड बीच 16px)।

यसपछि app ले सामान्य utility (`grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5`) प्रयोग गर्छ;
`ui/solar-ops.css` मा केवल design (shell, navbtn, kpi, link, bars, glass) रह्यो।
Verification: theme switch (danphe/laligurans/everest) पछि पनि root class `min-h-screen w-full bg-<theme>`
र shell layout सुरक्षित; 1440px मा KPI 5-column, split 2-column; `npm test` 7/7 PASS; 7 route marker PASS।

### ८.३ Theme साँच्चै लागू हुने बनाइयो (2026-12-13, साँझ)

समस्या: theme फेर्दा केही देखिँदैनथ्यो। कारण — framework ले `body.bg-<theme>` मा gradient/photo लगाउँछ,
तर app को `.solar-shell` ले hardcoded `#070d19` background ले त्यसलाई पूरै ढाकिदिन्थ्यो।

समाधान — `ui/solar-ops.css` मा theme token प्रणाली:

- `:root` मा default token (`--solar-bg`, `--solar-bg-image`, `--solar-surface`, `--solar-panel`,
  `--solar-glass`, `--solar-line`, `--solar-accent`, `--solar-accent-soft`, `--solar-accent-line`,
  `--solar-heading`, `--solar-body-text`)।
- `body.bg-danphe` / `laligurans` / `sagarmatha` / `tilicho` / `munal` / `mustang` / `everest` /
  `light` — हरेकले आफ्नो background tint + accent override गर्छ। Everest = dimmed Sagarmatha photo
  (panels पछाडि पहाड देखिन्छ), Light = white panels + dark text।
- `.solar-shell`, `.solar-sidebar`, `.glass`, `.solar-kpi`, `.solar-navbtn.active`, `.solar-link`,
  chart bars सबैले यी token प्रयोग गर्छन् → theme switch **reload बिनै** लागू हुन्छ।
- Chart / progress / brand icon / login button का hardcoded `#f59e0b` हरू `var(--solar-accent)` बने।
- Light theme मा engine ले inline गर्ने `text-white`, `text-white/*`, `bg-white/*`, `border-white/*`
  र `fx-*` gradient लाई app layer बाट override गरियो (inline style लाई `!important` ले जित्छ)।

साथै framework (`src/runtime/DevServer.js`): `/dolphincss.css` को `Cache-Control: public, max-age=86400`
→ `no-cache`। Dev server ले CSS प्रत्येक start मा rebuild गर्ने हुँदा day-long cache ले पुरानै
stylesheet browser मा अड्काउँथ्यो (यही "fix लागू भएन" भन्ने भ्रमको मुख्य कारण)।

`src/web/DolphinWebEngine.js` (`renderToWebHTML`): SSR `<body class="bg-everest">` hardcoded थियो →
अब `mergedInitialState['theme::current']` बाट (`bg-<theme>`, light मा `theme-light` पनि)। पहिले हरेक app
Everest photo flash गर्थ्यो; अब सुरुवाती paint मै सही theme आउँछ।

### ८.४ CSS/asset सफाइ (2026-12-13)

- `<head>` बाट `/assets/cdn/dolphin-css.css` हटाइयो — DevServer ले `/dolphincss.css` र यो दुवै path
  एउटै `node_modules/dolphincss` फाइलमा map गर्छ, त्यसैले हरेक page load मा ३६७KB CSS दुई पटक जान्थ्यो।
  अब `<link>` एक मात्र (scope: सबै Danphe app)।
- Font Awesome को स्थिर CDN `<link>` हटाइयो; engine ले unknown `<icon name>` लाई `fa-solid fa-*` मा
  fallback गर्छ, त्यसैले त्यस्तो element भेटिए **मात्र** client ले stylesheet inject गर्छ। Built-in icon
  भएका app (जस्तै solar) मा शून्य third-party request। App load मा नेटवर्क जाँच: ३ request, सबै localhost।
- Cache-buster framework मा सर्यो: `<link href="/dolphincss.css?v=<file mtime>">` — dev server ले CSS
  प्रत्येक start मा rebuild गर्ने हुँदा mtime नै सही version हो। App ले `?v=N` राख्नु पर्दैन; पुरानो
  day-long cache भएका browser पनि नयाँ URL देखेर ताजा CSS लिन्छ।
- Cloudflare/CDN: app मा अब कुनै तेस्रो-पक्ष asset छैन। `cdnjs.cloudflare.com` (Font Awesome) र
  `cdn.jsdelivr.net` (qrious, `/dashboard` dev-console पेजमा मात्र) framework का पुराना बाँकी हुन् —
  पहिलो अब on-demand, दोस्रो app page मा लोड नै हुँदैन।

Verification (हरेक theme, live switch + reload दुवै): body class, `--solar-accent`, shell bg,
KPI/panel bg, active nav accent — सबै अपेक्षित; Light मा panels `#fff`, labels `#475569`,
heading `#0f172a`; Everest मा photo देखिन्छ। `npm test` 7/7 PASS, 7 route marker PASS।

### ८.५ Light-theme hardening + FA self-host + assets path fix (2026-12-13)

- Bug: light मा active nav/tab text अदृश्य। कारण दुई तहको: (१) `--color-text` को light override
  `[data-theme-mode="light"]` मा मात्र थियो, `body.bg-light` मा थिएन — layered `.filled` ले
  near-white `oklch(90%)` नै पढ्थ्यो; (२) filled `fx-*` light gradient हरू unlayered `!important`
  भएकाले base को layered `!important` सँग हार्थे (pale bg + सेतो text)।
- Fix `WebCSS.js`: `body.bg-light, .theme-light` मा पनि `--color-text: #0f172a`; variant हरूमा
  `--current-text` (saturated gradient → सेतो, glass/crystal → गाढा); filled fx light नियमहरू
  `@layer utilities` मा; generic `text-white/` `bg-white/` `border-white/` र non-filled `fx-`
  नियमहरू framework मा — app layer बाट हटाइयो (app ले अब navbtn को `--current-text` मात्र दिन्छ)।
- FA self-host: `assets/fontawesome/{css,webfonts}` (css+woff2+ttf); engine on-demand href
  `/assets/fontawesome/css/all.min.css`। Cloudflare (cdnjs) अब app बाट पूर्ण हट्यो।
- नयाँ framework bug: DevServer को framework-assets candidate paths drive root (`D:\assets`) मा
  escape हुन्थे (`../../..` off-by-one) — framework assets बाहिरी app बाट serve हुँदैनथे
  (hotel demo app को watchDir framework root भएकाले लुकेको थियो)। Fix: `../..` +
  allowedRoots framework root मा tight।
- Verification: light मा active tab र theme buttons मा गाढा text देखिन्छ (screenshot/probe);
  FA assets 200; `npm test` 7/7 PASS; ६ route marker PASS, cdnjs अनुपस्थित।

### ८.६ `.filled`/`.outlined` को layout `!important` हटाइयो (2026-12-13)

- Bug: `.filled`/`.outlined` ले `display:inline-flex; justify-content:center !important` लगाउँथ्यो।
  यी class container (`card outlined` rows, sidebar nav) मा पनि प्रयोग हुने भएकाले inline
  `space-between` हार्थ्यो: Block A row मा NORMAL badge label सँग जोडिन्थ्यो, alarm rows
  shrink हुन्थे, active nav item center हुन्थ्यो।
- Fix `WebCSS.js`: दुवै base बाट display/align/justify हटाइयो (cosmetic मात्र बाँकी)। Button हरूले
  आफ्नै flex classes / UA centering प्रयोग गर्छन्; npm base को layered `.filled` center अब
  component/utility नियमहरूले जित्न सक्छन्। Solar app को navbtn मा `justify-content:flex-start`
  (unlayered) थपियो — layered भन्दा माथि हुन्छ।
- Verification: Block rows `space-between` (label→badge gap 753px, screenshot); alarm rows
  full-width; sidebar/topnav active justify `flex-start`; `npm test` 7/7 PASS।

### ८.७ Lightweight SVG chart + gauges (2026-12-13)

- `components/OutputChart.jsx`: Output vs Expected SVG line chart — dashed expected,
  accent actual + area fill, grid/axis labels, point hover `<title>`, 13:00 dip marker।
  Library छैन; SVG string `dangerouslySetInnerHTML` बाट inject हुन्छ।
- `components/MiniGauge.jsx`: semicircle arc gauge — Current Power (72%) र Performance
  Ratio (82%) KPI हरूमा पुरानो progress bar को सट्टा।
- Theme: `--solar-expected` token (dark: sky `#38bdf8`, light: `#0284c7`); actual सधैं accent।
- Note: framework JSX loader (`TitanJSX` transform) ले named `export function` र
  top-level helper functions support गर्दैन — प्रति-file `export default` + inline
  computation मात्र चल्छ (पहिलो प्रयासमा दुवै error आएर सिकियो)।
- Verification: SSR मा 16 SVG (fallback छैन); screenshot मा chart + दुवै gauge;
  `npm test` 7/7 PASS।

## ९. DolphinCSS / Tailwind Class Coverage Plan (2026-12-21)

उद्देश्य: `w-1/2`, `h-full`, `h-screen`, `center`, `col-center`, `row-center` जस्ता class हरू
plan/registry/CSS/Android मा नभएर layout नबिग्रियोस्; `D:\danphe-web` र `D:\danphe-native-pro`
एउटै ecosystem का रूपमा एउटै contract प्रयोग गरून् (native-pro को `node_modules/danphe-web`
Junction हो, त्यसैले दुवैले एउटै JS engine चलाउँछन्)।

### ९.१ SSOT flow (नयाँ token थप्दा यही क्रम अनिवार्य)

1. `D:\danphe-native-pro\register-plan\02_CSS_TAILWIND_REGISTERS.md` — register contract
   (`0x2005` flex direction, `0x2006` justify/items/gravity, `0x200A` dimensions) पहिले
   document गर्ने; `MASTER_REGISTER_TABLE.md` sync गर्ने।
2. Shared JS engine (danphe-web भित्र): `Bank10_Dimensions.js`, `DolphinCssRegistry.js`,
   `Tailwind12BankRegistry.js` — कुनै पनि class decode हुन्छ कि हुँदैन यहीँ निश्चित हुन्छ।
3. Web output: `src/web/WebCSS.js` (base CSS दिने) र `src/web/DolphinWebEngine.js`
   (`_classNameToStyle` inline fallback)।
4. Android output: `core-android/layout/ProViewFactory.kt` (`resolveWidthPx` /
   `resolveHeightPx`) र `MainActivity.kt` (`mdWidth` override, icon size)।
5. Test: danphe-web `test/test_dolphin_classes_plan.js` + native-pro
   `test/test_dolphin_css_native.js` (+ `audit_register_plan.js` / `audit_wire_contract.js`)।

### ९.२ Full class matrix

- **Sizing (register `0x200A`):** `w-full`/`h-full` = `0xFFFF` (match parent),
  `w-screen`/`h-screen` = `0xFFFD`, `w-auto`/`h-auto`/`w-fit`/`h-fit` = `0xFFFE`,
  fractions `0xFFF0`..`0xFFF4` = `w/h-1/2, -1/3, -2/3, -1/4, -3/4`; `min-h-screen` /
  `max-h-screen` CSS मा; numeric scale `w-4`/`h-4` (4px scale) कायम। Android मा fraction
  र screen display-metrics axis pixels बाट resolve हुन्छ (responsive `mdWidth` सँगै)।
- **DolphinCSS layout shorthands (combo `0x2005` + `0x2006`):**
  `center`/`flex-center`, `row-center`/`flex-row-center`, `col-center`/`flex-col-center`/
  `flexcol-center` तीनैमा `justify:2, items:2, gravity:3`; `flex-left`/`left`,
  `flex-right`/`right`, `flex-between`, `flex-around`, `flex-evenly`, `flex-start`,
  `flex-end`, `flex-stretch`, `flexcol-left`/`flex-col-left`, `flexcol-right`/`flex-col-right`,
  `flexcol-between`/`flex-col-between`, `flexcol-start`, `flexcol-end`, `grid-center`।
  `row`/`col` token combo मा नथपिने — ती npm dolphincss मा grid row/col utilities हुन्।
- **Spacing / typography / colors / border-radius / effects / overflow / grid / presets:**
  `p-*`, `px-*`, `py-*`, `m-*`, `gap-*`, `space-y-*`, `space-x-*`, `text-*`, `bg-*`
  (slate/amber heritage themes `bg-danphe`..`bg-light`), `border-*`, `rounded-*`,
  `opacity-*`, `glass`, `glow`, `fx-neon..fx-rainbow`, `kpi-card`, `btn*`, `grid-col-1..4`,
  `flex-1`, `overflow-*`, `scrollable`, parametric `p(n)`/`gap(n)`/`rounded(n)`/`border(n)`/
  `blue(n)` — यी सबै `Tailwind12BankRegistry.parseClasses` को existing coverage मा पर्छन्।
- **Scope सीमा:** यो पूरा Tailwind v3 catalog होइन — app मा प्रयोग हुने verified tokens
  मात्र; responsive variant (`sm:`, `md:` आदि) inline style मा नजोडी CSS मा छोडिन्छ;
  नयाँ arbitrary value चाहिएमा पहिले register-plan/02 मा contract लेखी माथिको ५-चरण flow
  पूरा गर्ने।

### ९.३ भेटिएका gaps र implemented fixes (2026-12-21)

- **Web fraction bug:** `DolphinWebEngine._classNameToStyle` को generic `w-` branch ले
  `parseFloat('1/2')=1` गरी `width:4px` inline गर्थ्यो; explicit fraction branches थपियो र
  generic branch मा `/` भएको token skip गरियो। `w-1/2` अब `width:50%`।
- **Missing shorthands:** `col-center`, `row-center`, `flex-row-center` `FLEX_COMBOS` मा
  थिएनन् — थपियो; `WebCSS.js` base र inline engine मा `.center`, `.col-center`,
  `.row-center`, `.flex-row-center`, `.flexcol-center` rules थपियो।
- **Missing sizing CSS:** `WebCSS.js` ma `.h-full`, `.h-screen`, `.w-screen`,
  `.min-h-screen`, `.max-h-screen`, `.w-auto`, `.h-auto`, `.w-fit`, `.h-fit`, र escaped
  fraction selectors (`.w-1\/2` .. `.h-3\/4`) थपियो।
- **Android dimension bug:** `ProViewFactory.applyGeometryToExisting` ले `0xFFF0..0xFFFD`
  लाई `dp(code)` गरी huge px बनाउँथ्यो — `resolveWidthPx`/`resolveHeightPx` थपी screen/
  fraction/wrap/match सही resolve गरियो; icon size check `1..0xFFFD` → `1..0xFFEF`;
  `MainActivity` को `mdWidth` when-block `resolveWidthPx` reuse गर्ने बनाइयो।
- **Plan/doc drift:** `register-plan/02` §11 को पुरानो slot table (slot 4 = `w-1/2`) contract
  सँग मिल्दैनथ्यो — family slots (0 WIDTH, 1 HEIGHT, 2 MIN_W, 3 MAX_W, 4 MIN_H, 5 MAX_H) +
  value `0xFFF0..0xFFFF` table मा rewrite गरियो; DolphinCSS shorthand table थपियो;
  `MASTER_REGISTER_TABLE.md` को `0x200A` row sync गरियो।

### ९.४ Verification

```bash
# danphe-web
node --check src/web/WebCSS.js
node --check src/web/DolphinWebEngine.js
node --check src/dolp/core-js/tailwind/DolphinCssRegistry.js
node test/test_dolphin_classes_plan.js
npm test
node test/run_all.js

# danphe-native-pro
node test/test_bank_slot_semantics.js
node test/test_tailwind_12_banks_hard_stress.js
node test/test_dolphin_css_native.js
node test/audit_register_plan.js
node test/audit_wire_contract.js
```

अपेक्षित: सबै PASS; `w-1/2` → width `0xFFF0`/CSS `50%` (कतै `4px` होइन);
`center`/`col-center`/`row-center` तीनै दुवै repo मा known token (unknownTokens `0`)।
