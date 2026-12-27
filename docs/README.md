# 🦚 Danphe Native Architecture & System Documentation
═══════════════════════════════════════════════════════════════════════

Welcome to the official internal engineering documentation for **Danphe Native** — the zero-overhead, multi-platform native runtime engine powered by the Titan Universal Hardware Bus.

---

## 🏛️ 1. Master AI-First Architectural Blueprint (A4 Spec)
> **"नक्साबिनै घर बन्दैन।"** जुनसुकै नयाँ AI वा इन्जिनियरले १ सेकेन्डमै सम्पूर्ण प्रणाली बुझेर बिना कुनै त्रुटि काम गर्न सकोस् भन्नका लागि यो ब्लक डायग्राम आधिकारिक पहिलो पृष्ठमा राखिएको छ।

![Danphe Native Master Architectural Blueprint A4](./DANPHE_NATIVE_A4_ARCHITECTURE_BLUEPRINT.svg)

---

## 📚 Documentation Index

1. **[Master AI-First Architectural Blueprint (A4 Spec)](./DANPHE_NATIVE_A4_ARCHITECTURE_BLUEPRINT.svg)**
   - 5 Discrete Functional Blocks, File Counts, Data Flow Directions & Wire Specs
   - Universal Memory Zoning (0x0000 - 0x3FFF System vs 0x4000 - 0x7FFF User Space)
   - Golden Rules for AI Agents and Compilers

2. **[01_ARCHITECTURE_OVERVIEW.md](./01_ARCHITECTURE_OVERVIEW.md)**
   - High-level architecture: JSX to Web, Android (Kotlin), and Embedded (ThorVG/LVGL)
   - Multi-folder composite routing system (Folder ID & Page ID)
   - Zero-overhead binary payload protocol (.dolp)

3. **[02_TITAN_HARDWARE_REGISTERS.md](./02_TITAN_HARDWARE_REGISTERS.md)**
   - 16-Bit Memory-Mapped SISO Hardware Register Directory (0x0000 - 0xFFFF)
   - System Core, Audio Relay, Telemetry, and UI Scroll Offsets
   - Reactive bus subscription and slot data modulation

4. **[03_DANPHE_ICONS_GUIDE.md](./03_DANPHE_ICONS_GUIDE.md)**
   - Danphe in-built SVG glyph catalog + web engine contract (int ids, value buckets, live `rx` swap)

5. **[04_SCROLL_AND_LAYOUT_ENGINE.md](./04_SCROLL_AND_LAYOUT_ENGINE.md)**
   - Universal horizontal (`scroll-x`, `overflow-x-auto`) and vertical (`scroll-y`) scrolling
   - Responsive grid layouts, Navigation Drawer, AppBar, and TabBar design patterns

6. **[05_ANDROID_RUNTIME_AND_LIFECYCLE.md](./05_ANDROID_RUNTIME_AND_LIFECYCLE.md)**
   - ViewFactory, ComponentBuilders, and Opcode dictionary
   - 30 FPS Live Camera preview, 4:1 IMA-ADPCM, and Titan-Disk public/private persistence

7. **[06_TITAN_CARRIER_SLOTS_AND_REGISTERS.md](./06_TITAN_CARRIER_SLOTS_AND_REGISTERS.md)**
   - 16-Bit Hardware Register vs. Dynamic Slot Modulation (16.7 Million addressable slots)
   - Opcode 0x27 (COLLECTION_PREP) & Opcode 0x28 (SLOT_DATA)
   - Single-line DSL: `reg form:: name, email, password;`

8. **[01_GETTING_STARTED.md](./01_GETTING_STARTED.md)**
   - Official starter guide: install, project creation, dev server, verified form example, `app.logic.js`

9. **[02_JSX_AND_COMPONENTS.md](./02_JSX_AND_COMPONENTS.md)**
   - JSX authoring, components, and carrier-slot patterns for web/native

10. **[03_REACTIVE_BUS_AND_COMMUNICATOR.md](./03_REACTIVE_BUS_AND_COMMUNICATOR.md)**
    - Reactive bus, SSE communicator, and register sync

11. **[04_DOLPHIN_CSS_AND_FX.md](./04_DOLPHIN_CSS_AND_FX.md)**
    - DolphinCSS tokens and the special FX variant engine (glass token included)

12. **[05_MULTI_PLATFORM_NATIVE.md](./05_MULTI_PLATFORM_NATIVE.md)**
    - One JSX source to Web, Android (`.dolp`), and LVGL targets

13. **[07_THIRDPARTY_DATABASES.md](./07_THIRDPARTY_DATABASES.md)**
    - Optional MongoDB/PostgreSQL/MySQL/SQLite adapters beside built-in TitanDB

14. **[08_DEV_SERVER_SECURITY_AND_OPS.md](./08_DEV_SERVER_SECURITY_AND_OPS.md)**
    - Run modes/ports, HotPatch watcher, env vars (`DANPHE_AUTH_TOKEN`, `DANPHE_CORS_ORIGIN`, …), hardening, gzip, SSR fallback, production checklist

15. **[09_NATIVE_SEEDING_RIGHTRAIL_LONGPRESS.md](./09_NATIVE_SEEDING_RIGHTRAIL_LONGPRESS.md)**
    - Offline-first `reg([...])` → `.dolp` `SEED...DSED` pipeline, `NativeRightRail` (`0x0560`) Web/Native mapping, flip-card long-press, `A11yBinder` centering, monotonic `versionCode`, and AI handoff checklist

16. **[10_DEVICE_DISCOVERY_AND_INFO.md](./10_DEVICE_DISCOVERY_AND_INFO.md)**
    - Zero-magic-number `device:find` (`getDevice`) & `device:info` (`getDeviceInfo`) API, SISO slot table (`0x00A0`), Web parity (`/api/status`), and compiler fixes

17. **[11_TITAN_BUS_DB_ADMIN_AND_AUTO_SYNC.md](./11_TITAN_BUS_DB_ADMIN_AND_AUTO_SYNC.md)**
    - Official `titan-bus` / `titan-bus-udp` `'TB' + 0x2A/0x2C/0x2D` & 6-byte `'SI'` alignment, removal of legacy `'ST'`/`'SD'`, relational `devices` ↔ `device_info` auto-save on connect with `TitanBus` location (`0x0163`), and `/db` Admin Console (`Table` + `JSON View`)

18. **[12_RIGHTRAIL_DIALER_AND_GESTURES.md](./12_RIGHTRAIL_DIALER_AND_GESTURES.md)**
    - Generic `'TB' + 0x2A/0x2C/0x2D` collection sync, `TitanListAdapter` non-flip-card visibility fix, `RightRail` real devices, `appLogic/deviceAlias.js`, collapsible `KeypadBottomDrawer` with `gesture:swipe-up`/`swipe-down`, `TitanBundler` scoped `rx` page fix, `DolphinCssRegistry` animation aliases, and open handoff notes

19. **[13_P2P_FAST_FILE_WEBVIEW_QUERY_AND_OFFLINE.md](./13_P2P_FAST_FILE_WEBVIEW_QUERY_AND_OFFLINE.md)**
    - Official `0x03B1` P2P file/gallery slots `10..16` (`autoShareCh`, `fileCancel`, `fileAcceptMode`), `0x03B2` `REG_REL_LINK`, `0x0490..0x0493` WebView download/auto-fill/cookies, offline `<list>` query (`0x0382`/`0x0404`/`0x0405`), `db:add:`/`url:`, standalone `slot="N"`, and `danphe-pro dev` `:9090/db` console

20. **[AUDIT_REPORT.md](./AUDIT_REPORT.md)**
    - Historical full audit report (findings & resolutions at time of writing)
