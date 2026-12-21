# 📜 THE SUPREME LAW OF TITAN-BUS & DANPHE-NATIVE (ai.md)
## 🦚 Pure Framework Standard • Dolphin Native Runtime • Titan Hardware Bus

---

### 🏛️ मुख्य आधारभूत नियम (THE SUPREME FOUNDATIONAL LAW)

> **"डाटा, लेआउट र स्टेट सधैँ र पूर्ण रूपमा टाइटन-बस (TITAN-BUS) र २४-बाइट बाइनरी अपकोड (.dolp) बाट मात्र सञ्चालन हुन्छ। कुनै पनि बाह्य इन्टरमिडियरी स्टेट, भर्चुअल DOM, वा वेब रिफ्लेक्सन बिना नै मोबाइलले शुद्ध नेटिभ गतिमा काम गर्नुपर्छ।"**  
> **"DATA, LAYOUT AND STATE ARE EXCLUSIVELY GOVERNED BY THE TITAN-BUS AND 24-BYTE OPCODES (.dolp). ZERO VIRTUAL DOM, ZERO RUNTIME REFLECTION, PURE DETERMINISTIC NATIVE SPEED."**

### 📌 आधिकारिक Titan-Bus प्रोटोकल स्रोत (OFFICIAL SSOT PATHS)
**`titan-bus` नै एकमात्र आधिकारिक (official) डेटा-फ्लो र सिङ्क प्रोटोकल हो।** कुनै पनि AI ले प्रोटोकल, सिग्नेचर, वा डेटा-सिङ्क कोड लेख्नुअघि निम्न दुवै आधिकारिक रिपोजिटरी अनिवार्य रूपमा पढ्नुपर्छ:
- **`D:\titan-bus`** — [titan_protocol.h](file:///D:/titan-bus/include/titan_protocol.h) | [index.js](file:///D:/titan-bus/index.js)
- **`D:\titan-bus-udp`** — [titan_protocol.h](file:///D:/titan-bus-udp/include/titan_protocol.h) | [titan_udp_protocol.h](file:///D:/titan-bus-udp/include/titan_udp_protocol.h) | [index.js](file:///D:/titan-bus-udp/index.js) | [ai.md](file:///D:/titan-bus-udp/ai.md)

**कडा नियमहरू:**
1. **Valid Packet Signatures मात्र:** `'TB'` (`0x5442`, 24B macro), `'SI'` (`0x5349`, 6B micro SISO), `'SS'` (`0x5353`, 7B secure SISO), `'TD'` (`0x5444`), `'TC'` (`0x5443`), र UDP `'TU'` (`0x5455`).
2. **गैर-मानक फ्रेम निषेध:** `'ST'` (`0x5354`), `'SD'` (`0x5344`), वा अन्य आफ्नै मनपरी बाइनरी फ्रेम बनाउन सख्त निषेध छ।
3. **आधिकारिक DB / Data Sync Opcodes (`onCrud`):** `'TB'` (`0x5442`, `version = 0x02`) भित्र `0x2A` (`RX_INGEST`), `0x2C` (`DOC_UPDATE`), `0x2D` (`DOC_DELETE`) प्रयोग गर्नुहोस् — आन्तरिक डेटा सिङ्कको लागि HTTP `/api/*` नथप्नुहोस्।
4. **Deduplication / Relational Rule:** `devices` मा `_id = deviceId` (PK) र `device_info` मा `_id = "info_<deviceId>"` + FK `deviceId` प्रयोग गरी duplicate रोक्नुहोस्।

---

## 🎯 १. SINGLE-ATTEMPT DETERMINISTIC AI RULES (१ पटकमै त्रुटिरहित निर्माणका ५ सुनौला नियमहरू)

कुनै पनि AI ले Danphe-Native एप निर्माण गर्दा **पहिलो प्रयासमै १००% त्रुटिरहित, स्थिर र सही लेआउटयुक्त APK** बनाउन निम्न ५ नियम अनिवार्य रूपमा पालना गर्नुपर्छ:

### नियम १: स्पष्ट नेटिभ ट्याग छनोट (Explicit Primitive Tags)
- जेनेरिक `<div>` को सट्टा सधैँ उद्देश्य अनुसारका निश्चित ट्यागहरू प्रयोग गर्नुहोस्:
  - `<column>` : ठाडो (Vertical) कन्टेनर (`LinearLayout.VERTICAL`, Opcode `0x13`)
  - `<row>` : तेर्सो (Horizontal) कन्टेनर (`LinearLayout.HORIZONTAL`, Opcode `0x14`)
  - `<scroll>` : ठाडो स्क्रोलिङ कन्टेनर (`DolphinScrollView`, Opcode `0x1E`)
  - `<hscroll>` : तेर्सो स्क्रोलिङ कन्टेनर (`HorizontalScrollView`, Opcode `0x20`)
  - `<button>` : क्लिकेबल बटन (`MaterialButton`, Opcode `0x10`)
  - `<text>` : स्थिर वा डाइनामिक टेक्स्ट (`TextView`, Opcode `0x16`)

### नियम २: Tailwind `flex` टोकनको कडा नियम (Never use ambiguous `flex`)
- **कम्पाइलर नियम:** `TitanCompiler.js` मा `flex` वा `flex-row` ले स्वतः `orientation = 1` (`HORIZONTAL`) बनाउँछ।
- **अनिवार्य निर्देशन:** यदि ठाडो लेआउट बनाउनु छ भने **कहिल्यै पनि `flex` मात्र नलेख्नुहोस्**। सधैँ `<column>` प्रयोग गर्नुहोस् वा अनिवार्य रूपमा `flex flex-col` लेख्नुहोस्।
- यदि कुनै कन्टेनरमा `flex flex-col` छुट्यो भने बायाँ-दायाँ (Horizontal Split) भई लेआउट उल्टो देखिनेछ।

### नियम ३: सब-पेज कन्टेनर नियम (Subpage Container & Isolation)
- एउटै स्क्रिनभित्र ट्याब वा सब-पेजहरू बनाउँदा:
  ```jsx
  {/* ✅ १००% सही ढाँचा: */}
  <column data-page="11:0" className="w-full h-full flex flex-col">
    {/* Page 0 Contents */}
  </column>
  <column data-page="11:1" className="w-full h-full flex flex-col">
    {/* Page 1 Contents */}
  </column>
  ```
- **कडा प्रतिबन्ध:** `data-page` भएको मुख्य कन्टेनरमा कहिल्यै पनि `overflow-y-auto` वा `<scroll>` नराख्नुहोस्। यदि स्क्रोलिङ चाहिएमा त्यसको **भित्र** छुट्टै `<scroll>` राख्नुपर्छ। बाहिरी कन्टेनर सधैँ `<column data-page="REG:VAL">` हुनै पर्छ ता कि `TitanCircuitDecoder.bindSubPageContainer` ले सक्रिय नभएका पेजहरूलाई सुरुमै लुकाउन (`View.GONE`) सकोस्।

### नियम ४: हार्डवेयर भ्यू लाइफसाइकल (Hardware View Isolation)
- क्यामेरा (`<CameraView>`), क्यानभास, वा भारी हार्डवेयर कम्पोनेन्टहरूलाई सधैँ छुट्टै सब-पेज (उदा. `data-page="11:1"`) मा राख्नुपर्छ।
- यसो गर्दा एप बुट हुँदा हार्डवेयर स्वतः सुरु हुँदैन र प्रयोगकर्ताले बटन थिचेर सम्बन्धित पेजमा प्रवेश गरेपछि मात्र सक्रिय हुन्छ।
- क्यामेरा बन्द गर्न सधैँ गृह स्क्रिन फर्कने बटन राख्नुहोस्: `<button tx={11} txValue={0}>✕ बन्द</button>`।

### नियम ५: नेटिभ भर्सेस हटप्याच सिमाना (Kotlin vs Dolp Boundary)
- **हटप्याच (HotPatch - 0ms):** JSX परिवर्तन, रङ, मार्जिन, प्याडिङ, टेक्स्ट, र रजिस्टर म्यापिङ परिवर्तन गर्दा APK पुनः बनाउनु पर्दैन। केवल Dev Server मार्फत पोर्ट ९०९१ मा हटप्याच पुश हुन्छ।
- **पूर्ण नेटिभ बिल्ड (Offline APK):** जब नयाँ ब्याकइन्ड सर्भर, नयाँ एन्ड्रोइड पर्मिसन (`AndroidManifest.xml`), वा नयाँ कोट्लिन हार्डवेयर सर्भिस थपिन्छ, तब मात्र `./gradlew assembleRelease` वा `dolphin build --android` चलाउनुपर्छ।

---

## ⚡ २. टाइटन १६-बिट हार्डवेयर बस आर्किटेक्चर (Titan-Bus Architecture)

Titan RegisterBank ले ० देखि ६५,५३५ सम्मका १६-बिट ठेगानाहरूलाई व्यवस्थित जोनहरूमा विभाजन गरेको छ:

```
ठेगाना दायरा (Hex)    दायरा (Dec)     जोनको नाम (Zone)            जिम्मेवारी (Responsibility)
─────────────────────────────────────────────────────────────────────────────────────────────
0x0000 - 0x0050     0000 - 0080     ZONE 0: System Core         पावर, हार्टबिट, रुट्स, थीम
0x005A - 0x0063     0090 - 0099     ZONE 0B: Global Diagnostics त्रुटि कोड, लिङ्क स्टाटस, टेलिमेट्री
0x0100 - 0x0FFF     0256 - 4095     ZONE 1: UI Engine & Display स्क्रिन ब्राइटनेस, कीप्याड बफर
0x1000 - 0x1050     4096 - 4176     ZONE 2: Native Sensors      ब्याट्री, चार्जिङ, वाइफाइ, नेटवर्क
0x1080 - 0x12FF     4224 - 4863     ZONE 2B: Motion & Location  एक्सलेरोमिटर, जाइरो, कम्पास, जीपीएस
0x2000 - 0x24FF     8192 - 9471     ZONE 3: Input & Touch       पोइन्टर ०-४ टच, जेस्चर्स, कीज
0x3000 - 0x3031     12288 - 12337   ZONE 4: Hardware Actuators  ह्याप्टिक, टर्च, अडियो भोल्युम, माइक
0x3060 - 0x3075     12384 - 12405   ZONE 4B: Camera & Media     क्यामेरा फोटो, ग्यालरी, फ्लिप, रेकर्ड
0x4000 - 0x44FF     16384 - 17663   ZONE 5: Media Streaming     स्ट्रिम स्क्रबिङ, बफर, एफपीएस
0x5000 - 0x5FFF     20480 - 24575   ZONE 6: Component Slots     डाइनामिक रिपीटर क्यारियर स्लटहरू
0x6000 - 0xDFFF     24576 - 57343   ZONE 7: Application Space   एप-विशिष्ट प्रयोगकर्ता रजिस्टरहरू
0xE000 - 0xFFFF     57344 - 65535   ZONE 8: Industrial Relays   रिले १-१६, सोलेनोइड, हार्डवेयर कोइल्स
```

### आधारभूत फ्रेमवर्क रजिस्टर निर्देशिका:
- `SYSTEM_MAGIC` (`0x0000` / 0): प्रोटोकल पहिचानकर्ता (`0x5442` = "TB")
- `SYS_POWER` (`0x0001` / 1): मास्टर सिस्टम पावर (`0` = बन्द, `1` = चालु, `2` = स्ट्यान्डबाई)
- `SYS_HEARTBEAT` (`0x0002` / 2): प्रत्येक सेकेन्ड बढ्ने वाचडग काउन्टर
- `SYS_ROUTE` (`0x000A` / 10): **मुख्य स्क्रिन नेभिगेसन रुट** (`0` = पहिलो स्क्रिन, `1` = दोस्रो, ...)
- `SYS_THEME_MODE` (`0x000C` / 12): थीम मोड (`0` = सिस्टम, `1` = डार्क, `2` = लाइट)
- `UI_SCROLL_X` (`0x0014` / 20): तेर्सो स्क्रोल अफसेट (पिक्सेल)
- `UI_SCROLL_Y` (`0x0015` / 21): ठाडो स्क्रोल अफसेट (पिक्सेल)
- `HW_ACT_TORCH` (`0x0020` / 32): क्यामेरा फ्ल्यासलाइट / टर्च (`1` = टगल/अन, `0` = अफ)
- `HW_ACT_CAMERA_FLIP` (`0x3070` / 12400): क्यामेरा फ्रन्ट/ब्याक फ्लिप (`1` = फ्लिप)
- `HW_ACT_PICK_FILES` (`0x3063` / 12387): नेटिभ मल्टि-फाइल पिकर (भिडियो/फोटो)

---

## 🔄 ३. प्रतिक्रियात्मक सर्किट बाइन्डिङ (RX & TX Contract)

### ट्रान्समिटर (`tx`): प्रयोगकर्ताको टचलाई हार्डवेयरमा पठाउने
- जब कुनै कम्पोनेन्टमा `tx={REGISTER} txValue={VALUE}` तोकिन्छ:
  ```jsx
  <button tx={11} txValue={1} className="...">क्यामेरा खोल्नुहोस्</button>
  ```
  - क्लिक हुनासाथ `TitanCircuitDecoder.dispatchTx` ले १६-बिट मान सिधै SISO बसमा लेख्छ।
  - कुनै इन्टरमिडियरी स्ट्रिङ पार्सिङ वा जाभास्क्रिप्ट स्टेट मेसिन हुँदैन (० मिलिसेकेन्ड विलम्बता)।

### रिसिभर (`rx`): बसको मानलाई भ्यूमा देखाउने
- जब कुनै कम्पोनेन्टमा `rx={REGISTER}` तोकिन्छ:
  ```jsx
  <text rx={0x1000} className="...">--%</text>
  ```
  - रजिस्टरको मान परिवर्तन हुनासाथ नेटिभ `TextView` ले सिधै मान अपडेट गर्छ। पूर्ण स्क्रिन रि-रेन्डर हुँदैन।

---

## 🗄️ ४. अफलाइन SQLite र क्यारियर स्लट इन्जिन

1. **युनिभर्सल टेबल (`titan_documents`):**
   - अफलाइन डाटा सञ्चयका लागि नेटिभ SQLite प्रयोग हुन्छ (`id`, `collection`, `payload`, `updated_at`)।
   - मोबाइल एप पीसी वा इन्टरनेट बिना नै १००% अफलाइन चल्न सक्षम हुनुपर्छ।

2. **Opcode `0x1E` बनाम सामान्य स्क्रोलिङ कन्टेनर:**
   - **Opcode `0x1E` (`<list>` वा `<ListView>`):** यो केवल डाटाबेसमा आधारित कार्ड रिपीटर (Dynamic Carrier Loop) को लागि मात्र हो।
   - **सामान्य UI स्क्रोलिङ:** पृष्ठ स्क्रोल गर्न सधैँ `<scroll className="w-full flex-1">` प्रयोग गर्नुपर्छ।

---

## 📦 ५. रिलिज एपीके र साइज निर्देशिका (APK Build Standards)

1. **हटप्याच विकास मोड (Hotpatch Dev):**
   - पोर्ट ९०९० (HTTP ड्यासबोर्ड) र पोर्ट ९०९१ (TCP बाइनरी इन्जिन)।
   - विकासको समयमा कोड सेभ गर्नासाथ मोबाइलमा तत्कालै ० सेकेन्डमा अपडेट पुग्छ।

2. **प्रोडक्सन रिलिज एपीके (Production Release):**
   - कमाण्ड: `./gradlew assembleRelease`
   - R8 / ProGuard मिनिफिकेसन र रिसोर्स श्रिङ्क अनिवार्य छ।
   - अन्तिम उत्पादन साइज: **४.०५ एमबी** भित्र सीमित हुनुपर्छ।
   - आउटपुट स्थान: `dist/DanpheNative-1.0.0.apk`।

---

## ६. Danphe-Web AI Rules (क्षेत्रीय अनुभवबाट प्रमाणित)

यो खण्ड उत्पादन/विकासको क्रममा भेटिएका वास्तविक समस्याहरूबाट बनेको हो।
कुनै पनि अवस्थामा यहाँका नियम पालना गर्ने; शंका भए नयाँ API अनुमान नगरी
demo app pattern (app.jsx, pages/, components/, app.logic.js) बाट copy गर्ने।

### १. Routing र SSR
- app.jsx को nav घोषणा नै route map हो। URL /settings ले SSR बाट त्यही page render गर्छ (register 10 = nav index)।
- Unknown URL home मा fallback हुन्छ। File-based routing छैन।
- Page थप्ने तरिका: nav मा slot थप्ने + page={nav.x} div + component। अरू केही चाहिँदैन।

### २. Server logic भनेको bus मात्र हो
- REST/API route files छैनन्। Client action हरू POST /action {action, value} बाट जान्छन्।
- app.logic.js handler हरूले ctx {rx, tx, value, data} पाउँछन्।
- Async काम: पहिले await, त्यसपछि tx(key, val)। tx ले SSE patch broadcast गर्छ, client ले त्यसबाट DOM update गर्छ।
- Page को state/updateDOM global हुँदैनन् (IIFE-scoped) — test हरू real action/SSE बाटै drive गर्ने, page globals अनुमान नगर्ने।

### ३. Icons (Danphe inbuilt set, framework level)
- मुख्य तरिका: <icon name="home" size={16} /> — snake_case नाम, ५६०-icon set बाट।
- Int id पनि चल्छ: <icon name={5} /> र <icon name="5" /> (JSON को id field)।
- Value bucket: <icon value={5} size={20} /> = battery_critical (name नदिए battery default family)। Battery: 100/75/50/25/critical। Wifi: full/med/low/off।
- Live swap: <icon name="battery" rx="battery" value={100} size={14} /> — register परिवर्तन हुँदा icon आफैं बदलिन्छ।
- Unknown int id ले empty span दिन्छ; unknown string name FontAwesome fallback जान्छ।
- Icon asset framework को runtime/android/danphe_icons.json मा छ — app मा copy नगर्ने, framework asset नहटाउने/नसार्ने।
- FlipCard: front = mirror (read-only slot spans), back = editable (slot inputs)। Tap/target="flip" ले flip, Save = target="save"/"update" (values server सम्म ctx.values बाट जान्छ), Delete = target="delete", Add = target="add" data-col। Server default delegation TitanDB executeTarget मा जान्छ (app handler ले `true` return गरेमा मात्र override)। Collection container (<div collection="items">) को पहिलो child नै hydration template हो — slot numbering (1..8) त्यही template बाट मिलाउने। Flip DB backend env बाट बदलिन्छ: DANPHE_FLIP_DB_TYPE=titan|sqlite|mongodb|postgres|mysql।

### ४. Glass design token (unified, fork नगर्ने)
- Dark glass: rgba(15,23,42,0.45) + white gradient 0.12 देखि 0.04, blur(18px) saturate(160%), border rgba(255,255,255,0.18)।
- Light glass: white gradient 0.55 देखि 0.28, उही blur/saturate।
- 0.82 opaque glass फिर्ता नल्याउने। Sticky bar हरू जानाजान opaque छन्।

### ५. Database
- Default: TitanDB (zero dependency, binary WAL, titan_data.wal)। API: put/get/find/query/update/remove/findRelated/join/executeTarget। ध्यान: get/update/remove का id GLOBAL छन् (collection-scoped होइन)।
- Third-party: createDatabase({type:'sqlite'|'mongodb'|'postgres'|'mysql'})। SQLite built-in node:sqlite (install चाहिँदैन)। Mongo/PG/MySQL driver हरू lazy छन्: npm install mongodb / pg / mysql2। Driver नभए install hint सहित error आउँछ, framework बिग्रँदैन।
- Third-party DB server-side मात्र हो। Browser र native .dolp मा external driver चल्दैन।
- Modbus instruments (solar inverter आदि): DANPHE_MODBUS_CONFIG JSON बाट ModbusBridge — TCP MBAP वा RTU stream, mapped registers poll → Titan-Bus register broadcast + SSE patch; writeRegister ले mapping reverse-write गर्छ। CAN चाहिँ Linux SocketCAN gateway चाहिन्छ। Function codes (01/02/03/04 reads, 05/06/15/16 writes), per-register slave/unit ID, word order र serial options सबै developer config बाट आउँछन् — framework मा device defaults छैनन्। नयाँ protocol (HL7/MQTT/CAN/custom) core नछोइकन gateway module बाट मात्र जोड्ने — attach point भनेको `server.publishRegister(reg, val)` (numeric = device register, named = web state) वा Titan TCP device connection हो; DevServer/engine मा protocol-specific code नथप्ने।

### ६. Dev loop र verification (अनिवार्य)
- npm run dev ले HTTP 7080 + TCP 7081 चलाउँछ। HotPatch watcher ले save हुँदा debounce recompile गरेर browser (SSE reload) र device (TCP) दुवैलाई push गर्छ।
- Port मा पुरानो process हुन सक्छ — blind restart नगर्ने, पहिले PID check गरेर kill गर्ने।
- HTTP 200 ले सही render प्रमाणित गर्दैन: parser error हुँदा SSR fallback page दिन्छ (200 नै आउँछ), र fresh process को पहिलो render हरू fallback हुन सक्छन्। सधैं content marker (page heading, title, data-icon-family) जाँच्ने।
- हरेक परिवर्तनपछि: सम्बन्धित JS मा node --check, त्यसपछि tests — npm test, node test/run_all.js, node test/test_devserver_hardening.js, node test/test_icon_value_bucket.js, node test/test_titandb_support.js, node test/test_thirdparty_db.js — अन्त्यमा live curl/browser marker check।
- PowerShell quoting trap: inline node -e मा double quotes र $ ले script बिग्रन्छ। जटिल smoke हरू test file मा लेख्ने।

### ७. Layout नियमहरू
- Framework core src/ हो — rename नगर्ने (सयौं require यसमा निर्भर छन्)।
- Repo root को demo app (app.jsx, pages/, components/, server.js) नै reference pattern हो — त्यहाँबाट copy गर्ने।
- Tests test/ मा छन् (tests/ होइन)। Screenshots .screenshots/ मा राख्ने।
- हटाइएका legacy duplicate हरू (root registers/, database/, scripts/) फिर्ता नल्याउने।

### ८. React होइन, Next.js होइन, native-pro का नियम पनि होइनन्
- State भनेको register tx/rx हो, React hooks होइन। Server API भनेको bus हो, REST route file होइन।
- npm library हरू server-side (app.logic.js) र browser-side मात्र चल्छन्; .dolp bundle मा जाँदैनन्।
- danphe-web ले native-pro का zero-JSON/zero-regex नियम पालना गर्दैन — web engine ले JSON state र template parsing वैध रूपमा प्रयोग गर्छ। अर्को repo का निषेधहरू यहाँ blind रूपमा नलगाउने; यो repo कै pattern follow गर्ने।
- कुनै pattern demo app वा docs/01 देखि 07 मा छैन भने invent नगर्ने — पहिले verify गर्ने।
