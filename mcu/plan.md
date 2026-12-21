# MCU Flash Plan (`mcu/`)

**उद्देश्य:** danphe-web dashboard को एउटा form बाट ESP / Arduino / STM32 मा **Titan-Bus firmware** र **LVGL UI runtime** *direct flash* गर्ने।

**Flash tool:** `dolphin flash <file.dolphin> <board> <port>` (भित्री `arduino-cli`)
**Runtime:** `dolphin.exe` @ `D:\dolphin-cpp\dolphin.exe` · `arduino-cli 1.5.1`
**Verified cores:** `arduino:avr 1.8.6`, `esp32:esp32 3.3.10`, `esp8266:esp8266 3.1.2`
**Boards:** `8051 · esp32 · esp8266 · mega · nano · pic · sdcc · stm32 · uno`
**Verified proof:** `dolphin hex examples/blink.dolphin esp8266` → `src/hex/blink.bin` (274 KB) सफल।

---

## 1. के के flash गर्ने? (३ तह)

### Tier 1 — Titan-Bus MCU Firmware  *(आजै सम्भव)*
Titan = Danphe को hardware register highway (फिल्डबस)।

- **Protocol (v2):**
  - 24-byte macro packet `'TB'` (0x5442) — CRC8, big-endian, fixed header
  - 6-byte SISO micro packet `'SI'` (0x5349) — direct pin/register control
  - 7-byte secure SISO `'SS'` (0x5353) — 8-bit rolling token + XOR mask
  - transport: TCP `9092` / TCP relay + UDP discovery
- **MCU headers (zero-alloc, 8-bit AVR 2KB RAM मा पनि चल्ने):**
  - `D:\dolphin-cpp\dolphin_modules\titan_bus\include\titan_arduino.h` — minimal pack/feed bus
  - `D:\dolphin-cpp\solar-nodemcu\TitanMicroBus_Arduino.h` — SISO + stream + register ticket + bitmask GPIO
  - `D:\dolphin-cpp\modules\titan\include\titan_core.h` — CRC8 pack/unpack, endian helpers
  - `D:\dolphin-cpp\modules\titan\include\titan_registers.h` — 16-bit register map (0–65535)
- **MCU मा उपलब्ध register map (नमुना):**
  | Register | काम |
  |---|---|
  | `REG_BUS_STATUS (1)` / `REG_BUS_HEARTBEAT (2)` | bus online + rolling token ticker |
  | `REG_SECURITY_TOKEN (3)` / `REG_SECURITY_STATUS (4)` | Titan-Shield auth |
  | `REG_LCD_LINE_1 (1010)` / `REG_LCD_LINE_2 (1011)` | 16x2 character LCD |
  | `REG_GPIO_OUTPUT_MASK (20100)` | 32-bit digital out bitmask (1-cycle atomic) |
  | `REG_RELAY_BASE (20000)` | relay/coil bank |
  | `REG_SENSOR_CPU_LOAD (30001)` … `TEMPERATURE (30003)` | telemetry |
- **Flash artifact:** Dolphin MCU sketch → firmware।
  - Scaffold: `dolphin new <name> --mcu` → `src/main.dolphin` + `src/drivers/` + `src/hex/` + `dolphin.json` (flash scripts सहित)
  - Flash: `dolphin flash src/main.dolphin esp32 COM3`

### Tier 2 — LVGL UI Runtime (ESP32-S3)  *(⚠️ firmware अझै छैन)*
- `D:\danphe-lvgl` = C++17 runtime: `TitanBusCpp` (tx/rx), `.dolp` renderer, ThorVG color driver, PNG engine।
- Host backends **Done**: Win32, Linux DRM/FBDev।
- **MCU backend:** `ExternalDisplayHal` abstraction मात्र — ESP32-S3 ready-to-flash BSP **Phase C (TODO)** (`D:\danphe-lvgl\LVGL_PLAN.md` §3)।
- चाहिने: LVGL 9.2 + `esp_lcd`/`LovyanGFX` + TWAI CAN समेटेको ESP32-S3 firmware `.bin`।

### Tier 3 — Titan-Bus + LVGL Combined Firmware  *(अन्तिम लक्ष्य)*
- एउटै MCU मा bus + UI:
  - `SI` SISO packet → `TitanBusCpp rx` → LVGL widget update (register-driven UI)
- Register bridge: `danphe-lvgl/core-cpp/relay/RegSymbols.hpp`
  - `REG_MCU_UART_STATUS (0x01A0)`, `SPI (0x01A1)`, `I2C (0x01A2)`, `CAN (0x01A3)`, `USB (0x01A4–0x01A6)`
  - `REG_MCU_GPIO_OUT (0x01B0)`, `PWM (0x01C0)`, `ADC (0x01D0)`
  - `REG_LVGL_DEVICE_INFO (0x0108)`, `REG_INDUSTRIAL_RELAY (0x0460)`

---

## 2. Flash Mechanics

**COM auto-detect:**
- `serialport .list()` (framework: `ModbusBridge.listSerialPorts()`) — vendorId बाट ESP छुट्याउने:
  CH340 `1a86` · CP210x `10c4` · FTDI `0403` · Espressif `303a` · Arduino `2341`
- Fallback: `arduino-cli board list --format json`

**Per-board flash method:**

| Board | Method | Note |
|---|---|---|
| esp32 / esp8266 | arduino-cli upload (esptool) | core installed ✓ |
| uno / nano / mega | arduino-cli upload (avrdude) | core installed ✓ |
| stm32 | arduino-cli / ST-Link | board core आवश्यक |
| 8051 / pic / sdcc | `hex` output (Proteus) | direct flash सीमित |

**Flash order (ESP लक्ष्य):**
1. COM पत्ता लगाउने (auto)
2. Firmware `.bin` flash (esptool)
3. Titan-Bus firmware (firmware भित्रै समावेश)
4. `.dolp` UI bundle push (serial/WiFi)
5. Verify: `REG_BUS_STATUS == 1`, heartbeat token match

---

## 3. Direct `.dolp` Flash — Full Bundle (Solar-जस्तो)

**सही मोडेल (check गरेपछि):** frontend, backend र DB-schema छुट्टाछुट्टै file होइनन् — **एउटै `server.dolp` (DLS1) bundle भित्र section** को रूपमा बस्छन्, अनि PROGMEM मा baked भएर firmware सँगै flash हुन्छन्।

### एउटै `server.dolp` (DLS1) bundle का section हरू
`D:\danphe-dolp-server` (`core/ServerDolpCompiler.js`, spec `docs/03_DLS1_BINARY_SPEC.md`):

| Sec | नाम | काम |
|---|---|---|
| 0x01 | REG_SCHEMA | register map (runtime state) |
| 0x02 | RULES_VM | **backend logic** bytecode |
| 0x03 | ROUTES | HTTP route table |
| 0x04 | IO_BINDINGS | hardware / network transport |
| 0x05 | STORAGE | **DB persistence policy** (journal filenames, historian interval, CSV map) |
| 0x06 | EMBEDDED_UI | **frontend** = `ui.dolp` + gzip `boot.html.gz` |
| 0x07 | META_INFO | app name/version, default HTTP/WS ports |
| 0x08 | TABLES | **DB table schemas** (CRUD) |

`Flags` byte ले bundle भित्र के छ भन्ने बताउँछ: `bit0=hasEmbeddedUi`, `bit1=hasPersist`, `bit2=hasMultiIo`।

### Flash गर्दा के-के जान्छ?
- ✅ **Frontend** — `EMBEDDED_UI` section (`ui.dolp` + `boot.html.gz`) bundle भित्र; runtime ले 4 KB chunk मा stream।
- ✅ **Backend** — `RULES_VM` + `ROUTES` + `IO_BINDINGS`।
- ✅ **DB** — `STORAGE` + `TABLES` + `SQL_SCHEMA` **schema** bundle भित्र। तर यो **"JS DB" होइन** — binary journal engine: `.sjournal` (register journal `[u16 reg][u8 slot][u8 type][u16 len][payload]`) + `.stable` (table journal)। **Schema flash हुन्छ; data runtime भर device (LittleFS) / server मा जम्मा हुन्छ।**
- ✅ **DB data** — default DB (`titan_data.wal` / `*.sqlite`) पनि प्रमाणिक bundle भित्रै DLS1 vendor section `0x0F DATABASE_SEED` (`engine`, `targetPath`, `route`, `seed`, raw DB bytes) को रूपमा embed हुन्छ (`mcu.flash.json` को `database` block वा project dir मा `titan_data.wal` auto-detect)। Firmware boot हुँदा sketch ले DLS1 bundle parse गरी `seedDatabase()` ले LittleFS मा restore गर्छ, र HTTP route बाट serve गर्छ। अलग PROGMEM asset छुट्टै छैन।
- ✅ **Titan-Bus firmware** — `TitanMicroBus_Arduino.h` sketch भित्रै compile।

### MCU flash flow (`D:\danphe-dolp-server\drivers\McuFlasher.js`)
1. Dev Dashboard `/_dash` → कुनै tenant को **`mcu.h`** download — PROGMEM array `DANPHE_SERVER_DOLP` (server.dolp) + `DANPHE_UI_DOLP` (ui.dolp)
2. सो header sketch मा include
3. COM port auto-scan (Windows: PowerShell `Win32_PnPEntity` → `COM*`) → `arduino-cli upload -p COMx --fqbn esp8266:esp8266:nodemcuv2 <sketchDir>`
4. Runtime: embedded UI serve + RULES_VM run + register/table journal persist

### Solar project ले यही pattern प्रयोग गर्छ
`gen_assets.js` ले 4 PROGMEM array बनाउँछ — `SOLAR_FULL_INDEX_GZ` + `DOLPHIN_CSS_GZ` (frontend gzip), `SOLAR_SERVER_DOLP` (DLS1 backend), `SOLAR_APP_DOLP` (native UI) — सबै एउटै ESP8266 firmware भित्र, `dolp_assets.h` मा bake। reference मा छुट्टाछुट्टै array छन्; danphe-web `mcu/` ले तिनै inputs लाई **एउटै DLS1 `server.dolp` bundle** (`mcu/bundle.js`) मा fuse गरी एउटै `MCU_DOLP_BUNDLE` PROGMEM array बनाउँछ:
- `mcu/dls1.js` — self-contained DLS1 codec/compiler (`compileServerDolp`, `mergeBackendWithUi`, `embedDatabaseInBundle`, `inspectDls1`)
- `mcu/bundle.js` — `bundle` block (blueprint/inline backend + ui + database) वा legacy `assets` (html + css + app.dolp + *.server.dolp) → एक DLS1 bundle
- `mcu/sketch.js` — sketch ले runtime मा DLS1 sections parse गरी `/` (gzip boot.html), `/app.dolp` (`ui.dolp`), `/server.dolp` (पूरा bundle), DB route र `/api/status` serve गर्छ।

### danphe-web dashboard मा जोड्न (planned)
- Source = DLS1 build output (`*.server.dolp` — frontend+backend+DB embedded), वा solar-जस्तो project dir
- `dolphin flash` ले chain गर्नुपर्ने: bundle → PROGMEM header (`mcu.h`) generate → sketch compile+upload
- ⚠️ अहिले `dolphin flash <file.dolphin> …` ले **sketch मात्र** compile+flash गर्छ; bundle-bake step अझै छैन (§5 Gap)

### DB Engines — छुट्टाछुट्टै (embedded) implementation
| Engine | भाषा | File | कहाँ चल्छ |
|---|---|---|---|
| **`TitanDataIO`** *(canonical / अधिकारिक)* | C++17 JNI `.so` | `danphe_dataio.bin` (+`media.vdisk`) | **danphe-native-pro** (Android APK) |
| `TitanDB` | JS/TS (Node) | `titan_data.wal` | danphe-web · titan-bus-client · dolphin-backend |
| DLS1 journal | JS | `.sjournal` / `.stable` | `server.dolp` runtime (danphe-dolp-server) |

- **अधिकारिक DB = C++ `TitanDataIO`** (`D:\danphe-native-pro\core-cpp\vdisk\TitanDataIO.hpp`) — JNI lib `danphe_vdisk` मार्फत register-driven (`0x0300` KV, `0x0320` compact, `0x0380` stats)। danphe-native-pro मा JS `TitanDB` प्रयोग हुँदैन।
- तीनवटै **embedded** DB — external server/SQL छैन; in-process, binary append-only + tombstone + RAM index + replay (crash-safe WAL)।
- ⚠️ MCU flash path मा DLS1 भित्र `STORAGE`/`TABLES` schema बाहेक **default DB file (`titan_data.wal` वा `danphe_app.sqlite`) पनि PROGMEM मा bake** हुन्छ र boot मा LittleFS मा seed हुन्छ (size limit default 1 MB, `database.maxBytes` ले बढाउन मिल्छ)। तर device मा store चलाउने full DB engine runtime अझै छुट्टै काम हो।

#### danphe-web को DB layer (canonical एकीकरण)
- [ExternalDB.js](../src/database/ExternalDB.js) — **third-party adapter, opt-in** (`sqlite`/`mongodb`/`postgres`/`mysql`)। यसको `createDatabase` default आफैं **`titan`** (`L414`), docstring पनि "titan (default)" भन्छ। → canonical सँग मिल्छ; **हटाउनु पर्दैन** (server-side opt-in; browser/native मा लोड हुँदैन)।
- ⚠️ **यही बाझिने — default द्विविधा:** [DolphinRuntime.js](../src/runtime/DolphinRuntime.js#L74) को `createAppStore` ले default **`sqlite`** (`danphe_app.sqlite`) हाल्छ, तर [DevServer.js](../src/runtime/DevServer.js#L674) को FlipDB default **`titan`** (`titan_data.wal`)। App बिना जानकारी SQLite मा बस्छ। → default **`titan`** बनाउनु।
- [TitanDB.js](../src/database/TitanDB.js) — canonical C++ `TitanDataIO` को **Node port** (Node मा C++ native नचल्ने हुँदा); राख्नु।

---

## 4. Dashboard Form (danphe-web `/dashboard`)

- **हटाउने:** LVGL C++ download card + `/download-cpp` route ([DevServer.js](../src/runtime/DevServer.js))
- **थप्ने:** `MCU Flash` card → Board select + COM (auto) + Source (`.dolphin` path) + Refresh + Flash → live log
- **नयाँ endpoints:**
  - `GET /api/ports` → COM list + `isEsp` flag (auto-refresh)
  - `POST /api/flash` → `{file, board, port}` spawn `dolphin.exe flash …` → stdout stream, disconnect मा kill

---

## 5. Gaps / TODOs

1. **ESP32-S3 LVGL BSP firmware** (Phase C) — बनाउनु पर्ने (Tier 2/3 को blocker)।
2. **Prebuilt firmware registry** — versioned `.bin` + `.dolp` संग्रह (flash target source)।
3. **STM32/8051 direct-flash** toolchain verification।
4. **Flash progress + verify** — 0–100% feedback, `REG_BUS_STATUS` post-flash check।
5. **Bundle-bake step** — frontend(gzip) + native `ui.dolp` + DLS1 backend + DB data लाई **एउटै DLS1 `server.dolp` bundle** मा fuse गरी PROGMEM `mcu.h` (`MCU_DOLP_BUNDLE`) auto-generate। ✅ पूरा (`mcu/dls1.js`, `mcu/bundle.js`, `mcu/sketch.js`; ESP8266 + ESP32 compile verified)।
6. **DLS1 backend compiler integration** — ✅ पूरा: `mcu/dls1.js` ले `D:\danphe-dolp-server` सँग wire-compatible compiler/decoder implement गर्छ; `bundle` config मा `blueprint` वा inline registers/rules/routes/tables/sqlSchema दिन मिल्छ।
7. **MCU DB persistence runtime** — DLS1 भित्र `STORAGE` + `TABLES` + `SQL_SCHEMA` schema बाहेक `DATABASE_SEED` (0x0F) मा DB data पनि bundle भित्रै flash हुन्छ र boot मा LittleFS seed हुन्छ; device-मा journal runtime अलग काम।
8. **DB default एकीकरण (`sqlite` → `titan`)** — canonical native embedded DB (`TitanDataIO`/`TitanDB`) डिफल्ट बनाउनु; external `sqlite`/`postgres` opt-in मात्र (§3 को solar mismatch हेर्नुस्: docs/UI ले TitanDB भन्छ, code ले `sqlite` चलाउँछ):
   - danphe-web: [DolphinRuntime.js](../src/runtime/DolphinRuntime.js#L74) `createAppStore` default `sqlite` → **`titan`**।
   - `D:\danphe-solar-app` का तीन ठाउँ — `app.logic.js` L25, `solar_dolphin.js` L158, `server.js` L65 — `|| 'sqlite'` → **`'titan'`** (file `titan_data.wal`)।
   - साथै solar को `AI.md` L34 + `FlipItemsCard.jsx` L11 ले पहिल्यै TitanDB भन्छ — code लाई docs/UI सँग मिलाउनु।

---

*स्रोत: `D:\dolphin-cpp` (titan modules, CLI, `solar-nodemcu` flash pattern), `D:\danphe-native-pro` (native `app.dolp`), `D:\danphe-dolp-server` (DLS1 backend), `D:\danphe-lvgl` (runtime, LVGL_PLAN.md), `D:\danphe-web` (DevServer dashboard)।*
