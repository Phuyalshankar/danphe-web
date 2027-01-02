package org.danphe.nativepro.drivers

/**
 * RegSymbols.kt
 * Danphe-Native Pro
 *
 * Official Android Hardware & Sensor Register Constants in Kotlin.
 * Eliminates magic numbers across all Android drivers and sensors.
 * Aligned 100% with register-plan/04_HARDWARE_DEV_REGISTERS.md.
 * Kept strictly <= 1000 lines (Rule 1).
 */
object RegSymbols {
    // --- 1. Core Peripherals & Controllers (0x0100 - 0x011F) ---
    const val CAMERA = 0x0101
    const val AUDIO_MIC = 0x0102
    const val TORCH = 0x0103
    const val HAPTIC = 0x0104
    const val DISPLAY = 0x0105
    const val BATTERY = 0x0106
    const val BIOMETRICS = 0x0107
    const val REG_SFX = 0x0109

    // --- 2. Motion & Health Sensors (0x0120 - 0x013F) ---
    const val SENSOR_ACCELEROMETER = 0x0121
    const val SENSOR_GYROSCOPE = 0x0122
    const val SENSOR_GRAVITY = 0x0123
    const val SENSOR_LINEAR_ACCEL = 0x0124
    const val SENSOR_ROTATION = 0x0125
    const val SENSOR_STEP_COUNTER = 0x0126
    const val SENSOR_STEP_DETECTOR = 0x0127
    const val SENSOR_SIGNIFICANT_MOTION = 0x0128
    const val SENSOR_HINGE_ANGLE = 0x0129
    const val SENSOR_HEART_RATE = 0x012A
    const val SENSOR_SPO2 = 0x012B
    const val SENSOR_WRIST_TILT = 0x012C

    // --- 3. Position & Environmental Sensors (0x0140 - 0x015F) ---
    const val SENSOR_MAGNETIC_FIELD = 0x0141
    const val SENSOR_PROXIMITY = 0x0142
    const val SENSOR_LIGHT = 0x0143
    const val SENSOR_PRESSURE = 0x0144
    const val SENSOR_TEMPERATURE = 0x0145
    const val SENSOR_HUMIDITY = 0x0146

    // --- 4. Wireless & Connectivity (0x0160 - 0x016F) ---
    const val WIFI = 0x0161
    const val BLUETOOTH = 0x0162
    const val LOCATION = 0x0163
    const val NFC = 0x0164
    const val CELLULAR = 0x0165
    const val ETHERNET = 0x0166
    const val HOTSPOT = 0x0167
    const val LOCATION_SURVEY = 0x0168
    const val USB_HOST = 0x016A
    const val ALARM_SCHEDULER = 0x0630

    // --- 5. Automotive & EV Dashboard (0x0170 - 0x0177) ---
    const val VEHICLE = 0x0170
    const val VEHICLE_CLIMATE = 0x0171
    const val VEHICLE_DOORS = 0x0172
    const val VEHICLE_TIRES = 0x0173
    const val VEHICLE_CHARGING = 0x0174

    // --- 6. Kiosk, POS & Industrial (0x0178 - 0x017F) ---
    const val THERMAL_PRINTER = 0x0178
    const val BARCODE_SCANNER = 0x0179
    const val SLOT_BARCODE_CMD = 2
    const val CASH_DRAWER = 0x017A
    const val SERIAL_PORT = 0x017B
    const val REG_EXT_DISPLAY = 0x017C // Universal External Display (iPixel BLE / CoolLED / 16x2 LCD / ESP32 HUB75)

    // --- 5. Android Intents & Actions (0x0180 - 0x018F) ---
    const val INTENT_USER_ACTIONS = 0x0180
    const val INTENT_MEDIA_PICKER = 0x0181
    const val INTENT_SETTINGS = 0x0182
    const val INTENT_BROADCASTS = 0x0183
    const val INTENT_PRINT = 0x0184

    // --- 7. MCU Hardware Bus & GPIO/ADC (0x01A0 - 0x01DF) ---
    const val MCU_BRIDGE = 0x01A0
    const val MCU_USB = 0x01A1
    const val MCU_SPI = 0x01A2
    const val MCU_UART = 0x01A3
    const val MCU_I2C = 0x01A4
    const val MCU_CAN = 0x01A5
    const val MCU_GPIO_OUT_0_15 = 0x01B0
    const val MCU_GPIO_IN_0_15 = 0x01B4
    const val MCU_PWM_BASE = 0x01C0
    const val MCU_ADC_BASE = 0x01D0

    // --- 8. Titan C++ Server, Storage & Networking (0x0300 - 0x045F) ---
    const val REG_AUTH_ROLE = 0x0005
    const val REG_AUTH_CAPS = 0x0006
    const val REG_TENANT_ID = 0x0007
    const val SYS_THEME_MODE = 0x000C
    const val REG_DEVICE_INFO = 0x00A0
    const val REG_DEV_DEVICES = 0x00A2
    // SISO Line-by-Line Error Catcher (0x00F0 - 0x00F3)
    const val REG_ERR_CODE = 0x00F0
    const val REG_ERR_SOURCE = 0x00F1
    const val REG_ERR_MESSAGE = 0x00F2
    const val REG_ERR_CTRL = 0x00F3
    const val REG_ASSET_DISK = 0x0310
    // Product Pack Profile Range (0x0390 - 0x039B) — register-plan/18_TITAN_DATAIO_DB_PLAN.md
    const val REG_DISK_SAVE = 0x0390
    const val REG_DISK_TAIL = 0x0391
    const val REG_DISK_LATEST = 0x0392
    const val REG_PROF_SYNC = 0x0393
    const val REG_GAL_REQ = 0x0394
    const val REG_GAL_PREVIEW = 0x0395
    const val REG_DISK_COUNT = 0x0396
    const val REG_GAL_REQ_COUNT = 0x0397
    const val REG_CHAT_BANNER = 0x0398
    const val REG_PROFILE_VIEW_IMG = 0x0399
    const val REG_PROFILE_VIEW_NAME = 0x039A
    const val REG_ROLE_IS_SELF = 0x039B
    // Virtual Disk File Ops (0x03A0 - 0x03A2) — register-plan/07_LOCAL_STORAGE_AND_WAL.md §5
    const val REG_VDISK_CTRL = 0x03A0
    const val REG_VDISK_PATH = 0x03A1
    const val REG_VDISK_VAL = 0x03A2
    // Official Offline DataIO Search / Range (0x0381 - 0x0382) — 18_TITAN_DATAIO_DB_PLAN.md
    const val REG_DATAIO_SEARCH = 0x0382
    // Official Undo / Redo / Register-Catch History (0x03B0, 255 slots) — register-plan/07_LOCAL_STORAGE_AND_WAL.md §6
    const val REG_HISTORY = 0x03B0
    // Official Universal P2P Collection Sync (0x03B1, 255 slots) — register-plan/07_LOCAL_STORAGE_AND_WAL.md §7
    const val REG_P2P_SYNC = 0x03B1
    // Official Universal Many-to-Many Relation Link (0x03B2) — MASTER_REGISTER_TABLE.md §7
    const val REG_REL_LINK = 0x03B2
    // Official Per-Peer Access & Privacy Policy (0x03B3) — register-plan/07_LOCAL_STORAGE_AND_WAL.md §9
    const val REG_PEER_POLICY = 0x03B3
    const val RELAY_STATUS = 0x0400
    const val GATEWAY_CMD = 0x0401
    const val GATEWAY_INBOUND_STATUS = 0x0402
    const val API_FILTER = 0x0404
    const val API_SORT = 0x0405
    const val API_PAGINATION = 0x0406
    const val RELAY_JSON_TO_SISO = 0x0407
    const val RELAY_RING_CTRL = 0x040A
    const val REG_SERIAL_HTTP = 0x0410
    const val REG_UDP_TELEMETRY_CTRL = 0x0440
    // Embedded WebView / OAuth / Payment & Download Bridge (0x0490 - 0x0493)
    const val REG_WEBVIEW_CTRL = 0x0490
    const val REG_WEBVIEW_URL = 0x0491
    const val REG_WEBVIEW_EVENT = 0x0492
    const val REG_WEBVIEW_DOWNLOAD = 0x0493
    // HL7 v2.x / MLLP summary (cross-bank extension in the 0x7300 list area)
    const val REG_TCP_MLLP_RX = 0x7335
    // USB-OTG serial bridge / ESC/POS (cross-bank extension in the 0x7300 list area)
    const val REG_USB_PRINT = 0x7330
    const val REG_USB_RAW = 0x7331
    const val REG_USB_STATUS = 0x7332
    const val REG_USB_SISO = 0x7333
    const val REG_USB_RX = 0x7334

    // --- 8a. Navigation & Nested Routing (0x0500 - 0x055F) ---
    const val REG_NAV_CTRL = 0x0500
    const val REG_NAV_STATUS = 0x0501
    const val REG_TAB_CTRL = 0x0540
    const val REG_PRIMARY_ROUTE = 10
    const val REG_SUB_TAB_BASE = 0x0542

    // --- 8b. Embedded Push Notifications & Alerts (0x0600 - 0x062F) ---
    const val NOTIF_CHANNEL_CTRL = 0x0600
    const val NOTIF_POST = 0x0620
    const val NOTIF_CONTENT = 0x0621
    const val NOTIF_SLOT_CLICK_PAGE = 3
    const val NOTIF_SLOT_CLICK_REG = 4

    // --- 8c. Register-Driven Wake Agent (0x0640 - 0x0645) ---
    // 0x0640 = foreground service control (register-plan/11 section 3)
    const val REG_WAKE_CTRL = 0x0641
    const val REG_WAKE_STATUS = 0x0642
    const val REG_FORWARD_SMS = 0x0643
    const val REG_FORWARD_CALL = 0x0644
    const val REG_FORWARD_NOTIF = 0x0645
    const val NOTIF_FCM_TOKEN = 0x0650

    // --- 9. C++ Native Realtime Media Ring & Video Calling (0x0740 - 0x075F) ---
    const val MEDIA_CTRL = 0x0740
    const val VIDEO_IN = 0x0741
    // --- 9a. Universal OpenGL ES 3.0 GPU Canvas (0x0760 - 0x0765) ---
    const val REG_GL_POINTS = 0x0760
    const val REG_GL_CAMERA = 0x0761
    const val REG_GL_STATS = 0x0762
    const val REG_GL_CLEAR_COLOR = 0x0763
    const val REG_GL_CTRL = 0x0764
    const val REG_GL_UNIFORM = 0x0765
    const val REG_GL_SPRITES = 0x0766
    const val REG_GL_COLLISION = 0x0767
    const val VIDEO_OUT = 0x0742
    const val VIDEO_CODEC = 0x0743
    const val AUDIO_DSP = 0x0744
    const val AUDIO_RING = 0x0745
    const val MEDIA_METRICS = 0x0746
    const val AUDIO_FILE_CTRL = 0x0747
    const val AUDIO_FILE_URI = 0x0748

    // --- 9b. Scroll & Virtual Viewport (0x4500 - 0x450F) ---
    const val REG_SCROLL_Y_DP = 0x4500
    const val REG_SCROLL_MAX_Y_DP = 0x4502
    const val REG_SCROLL_VIEWPORT_H_DP = 0x4503
    const val REG_SCROLL_PROGRESS_PCT = 0x4504
    const val REG_SCROLL_CMD_AUTO = 0x4506
    const val REG_SCROLL_REFRESH = 0x450C

    // --- 6. Official Titan-Bus Analog Byte & DSP Registers (0x4000 - 0x44FF) ---
    const val REG_AUDIO_MASTER_VOL = 0x4000
    const val REG_AUDIO_PAN_STEREO = 0x4001
    const val REG_AUDIO_DENOISE_AI = 0x4002
    const val REG_AUDIO_CLARITY = 0x4003
    const val REG_AUDIO_DUCKING = 0x4004
    const val REG_AUDIO_REVERB = 0x4005

    const val REG_VIDEO_OPACITY = 0x4100
    const val REG_VIDEO_SCALE = 0x4101
    const val REG_VIDEO_ROTATION = 0x4102
    const val REG_VIDEO_POS_X = 0x4103
    const val REG_VIDEO_POS_Y = 0x4104
    const val REG_VIDEO_CORNER_RADIUS = 0x4105
    const val REG_VIDEO_BLUR = 0x4106

    const val REG_COLOR_EXPOSURE = 0x4200
    const val REG_COLOR_CONTRAST = 0x4201
    const val REG_COLOR_SATURATION = 0x4202
    const val REG_COLOR_TEMP_KELVIN = 0x4203

    const val REG_GPIO_PWM_STUDIO_LIGHT = 0x4300
    const val REG_GPIO_PWM_MOTOR_FADER = 0x4301
    const val REG_GPIO_TALLY_INDICATOR = 0x4302

    const val REG_GAUGE_WIFI_RSSI = 0x4400
    const val REG_GAUGE_BATTERY_LEVEL = 0x4401
    const val REG_GAUGE_CELLULAR_RSSI = 0x4402
    const val REG_GAUGE_VOLUME_LEVEL = 0x4403

    // --- 7. Official Hardware Relays, Timers & Telemetry ---
    const val REG_RELAY_BASE = 20000
    const val REG_RELAY_1 = 20001
    const val REG_TIMER_PULSE_MS = 0x5001
    const val REG_COUNTER_CURRENT = 0x5101
    const val REG_ANIM_STAGE = 0x4700
    const val REG_ANIM_OPCODE = 0x4701
    const val REG_ANIM_DURATION = 0x4702
    const val REG_ANIM_EASING = 0x4703
    const val REG_ANIM_TARGET = 0x4704
    const val REG_ANIM_TRIGGER = 0x4705

    // System Clock & Bikram Sambat Patro (30 - 39, 1:1 with titan_registers.h)
    const val REG_TIME_HOUR = 30
    const val REG_TIME_MIN = 31
    const val REG_TIME_SEC = 32
    const val REG_DATE_BS_YEAR = 33
    const val REG_DATE_BS_MONTH = 34
    const val REG_DATE_BS_GATE = 35
    const val REG_DATE_BS_BAR = 36
    const val REG_DATE_AD_YEAR = 37
    const val REG_DATE_AD_MONTH = 38
    const val REG_DATE_AD_DAY = 39
    const val REG_SENSOR_BATTERY_ADC = 30002
    const val REG_SENSOR_TEMPERATURE_ADC = 30003
    const val REG_SENSOR_WIFI_RSSI = 30004

    // --- Common Slots ---
    const val SLOT_POWER = 0
    const val SLOT_STATE = 0
    const val SLOT_PRIMARY = 1
    const val SLOT_SECONDARY = 2
    const val SLOT_TERTIARY = 3

    // Sensor Tri-Axis Slots
    const val SLOT_AXIS_X = 1
    const val SLOT_AXIS_Y = 2
    const val SLOT_AXIS_Z = 3

    // Battery Slots
    const val SLOT_BATTERY_HEALTH = 0
    const val SLOT_BATTERY_LEVEL = 1
    const val SLOT_BATTERY_CHARGING = 2
    const val SLOT_BATTERY_TEMP = 3
    const val SLOT_BATTERY_VOLT = 4

    // Location Slots
    const val SLOT_LOC_LAT = 1
    const val SLOT_LOC_LNG = 2
    const val SLOT_LOC_ALT = 3
    const val SLOT_LOC_SPEED = 4
    const val SLOT_LOC_ACCURACY = 5

    // Card Target Directives & RBAC Permission Gate (0x00E0 - 0x00EF)
    const val REG_CRUD_AUTH = 0x00E0    // Slot 0: 0=Guest/ReadOnly (default fail-closed), 1=Self/Owner, 2=Admin
    const val CRUD_ROLE_GUEST = 0
    const val CRUD_ROLE_OWNER = 1
    const val CRUD_ROLE_ADMIN = 2
    const val TARGET_FLIP = 0x00E1
    const val TARGET_SAVE = 0x00E2
    const val TARGET_DELETE = 0x00E3
    const val TARGET_MIRROR = 0x00E4
    const val TARGET_EDITABLE = 0x00E5
    const val TARGET_ADD = 0x00E6
    const val TARGET_SEARCH = 0x00E7
    const val TARGET_FILTER = 0x00E8
    const val TARGET_SORT = 0x00E9
    const val TARGET_CLEAR = 0x00EA
    const val TARGET_SWAP = 0x00EB
    const val TARGET_PAGE = 0x00EC
    const val TARGET_PRINT = 0x00ED
    const val TARGET_ACK = 0x00EE
    const val TARGET_BATCH = 0x00EF

    // Message Modal (register-plan/10 §2): 0x0520 ctrl, 0x0521 free-form text
    const val REG_MODAL_CTRL = 0x0520
    const val REG_MODAL_TEXT = 0x0521
    const val SLOT_MODAL_STATE = 0
    const val SLOT_MODAL_PRESENTATION = 1
    const val SLOT_MODAL_DISMISS = 2
    const val SLOT_MODAL_COMPONENT = 3
    const val SLOT_MODAL_KIND = 4
    const val SLOT_MODAL_AUTOCLOSE = 5
    const val MODAL_KIND_CUSTOM = 0
    const val MODAL_KIND_SUCCESS = 1
    const val MODAL_KIND_ERROR = 2
    const val MODAL_KIND_WARNING = 3
    const val MODAL_KIND_INFO = 4
    const val MODAL_KIND_NETWORK = 5
    const val MODAL_KIND_USER_CREATED = 6
    const val MODAL_PRES_SHEET = 1
    const val MODAL_PRES_CENTER = 2
    const val MODAL_PRES_FULLSCREEN = 3

    // Live JS Hotpatch (0x0020 - 0x002F)
    const val REG_HOTPATCH_JS = 0x0020
    const val REG_HOTPATCH_STATUS = 0x0021

    // OS Bridge: File Dialog, Clipboard, Tray, FS, Process (0x0190 - 0x019F)
    const val REG_FILE_DIALOG = 0x0190
    const val REG_FILE_RESULT = 0x0191
    const val REG_CLIPBOARD = 0x0192
    const val REG_SYSTEM_TRAY = 0x0193
    const val REG_FS_IO = 0x0194
    const val REG_PROCESS_IPC = 0x0195

    // Multi-Window / Multi-Activity & Drawers (0x0560 - 0x058F)
    const val REG_DRAWER_BASE = 0x0560
    const val REG_WINDOW_CTRL = 0x0580
    const val REG_WINDOW_TITLE = 0x0561
    const val REG_TOP_RAIL = 0x0562
    const val REG_LEFT_DRAWER = 0x0563

    // ThorVG Vector, 2D Canvas & Video Player (0x0700 - 0x074F)
    const val REG_THORVG_CTRL = 0x0700
    const val REG_THORVG_PAYLOAD = 0x0701
    const val REG_CANVAS_2D_CMD = 0x0720
    const val REG_VIDEO_PLAYER_CTRL = 0x0749
    const val REG_VIDEO_SOURCE = 0x074A
    const val REG_VIDEO_TIMELINE = 0x074B
    const val REG_VIDEO_VOLUME = 0x074C

    // Keyboard Input, Drag & Drop, Pointer, Shortcuts (0x1100 - 0x112F)
    const val REG_INPUT_FOCUS = 0x1100
    const val REG_INPUT_CURSOR = 0x1101
    const val REG_INPUT_BUFFER = 0x1102
    const val REG_INPUT_KEY = 0x1103
    const val REG_DND_STATE = 0x1110
    const val REG_DND_COORDS = 0x1111
    const val REG_DND_PAYLOAD = 0x1112
    const val REG_POINTER_EXT = 0x1113
    const val REG_MENU_SHORTCUT = 0x1120
}
