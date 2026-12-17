#ifndef DANPHE_REG_SYMBOLS_HPP
#define DANPHE_REG_SYMBOLS_HPP

#include <cstdint>

namespace DanpheReg {

// --- 0. Position & Survey (0x0160 - 0x016F) ---
constexpr uint16_t LOCATION_SURVEY        = 0x0168;

// --- 1. Embedded Storage & DataIO (0x0300 - 0x038F) ---
constexpr uint16_t REG_STORAGE_CTRL       = 0x0300;
constexpr uint16_t REG_STORAGE_KEY        = 0x0301;
constexpr uint16_t REG_STORAGE_VAL        = 0x0302;
constexpr uint16_t REG_ASSET_DISK         = 0x0310;
constexpr uint16_t REG_WAL_CTRL           = 0x0320;
constexpr uint16_t REG_DATAIO_STATS       = 0x0380;
constexpr uint16_t REG_DATAIO_RANGE       = 0x0381;
constexpr uint16_t REG_DATAIO_SEARCH      = 0x0382;

// --- 2. Embedded Relay, JSON->SISO, UDP & Ring Buffer (0x0400 - 0x045F) ---
constexpr uint16_t RELAY_STATUS           = 0x0400;
constexpr uint16_t GATEWAY_CMD            = 0x0401;
constexpr uint16_t GATEWAY_INBOUND_STATUS = 0x0402;
constexpr uint16_t API_FILTER             = 0x0404;
constexpr uint16_t API_SORT               = 0x0405;
constexpr uint16_t API_PAGINATION         = 0x0406;
constexpr uint16_t RELAY_JSON_TO_SISO     = 0x0407;
constexpr uint16_t RELAY_HTTP_REV_CTRL    = 0x0408;
constexpr uint16_t RELAY_HTTP_REV_URI     = 0x0409;
constexpr uint16_t RELAY_RING_CTRL        = 0x040A;
constexpr uint16_t RELAY_MEDIA_COUNT      = 0x040B;
constexpr uint16_t RELAY_STREAM_CURSOR    = 0x040C;
constexpr uint16_t REG_UDP_TELEMETRY_CTRL = 0x0440;

// --- 3. Navigation & Nested Routing (0x0500 - 0x055F) ---
constexpr uint16_t REG_NAV_CTRL           = 0x0500;
constexpr uint16_t REG_NAV_STATUS         = 0x0501;
constexpr uint16_t REG_TAB_CTRL           = 0x0540;
constexpr uint16_t REG_SUB_TAB_BASE       = 0x0542;

// --- 4. Push Notifications & Alerts (0x0600 - 0x062F) ---
constexpr uint16_t NOTIF_CHANNEL_CTRL     = 0x0600;
constexpr uint16_t NOTIF_POST             = 0x0620;
constexpr uint16_t NOTIF_CONTENT          = 0x0621;

// --- 4. Scroll & Virtual Viewport (0x4500 - 0x450B) ---
constexpr uint16_t REG_SCROLL_Y_DP        = 0x4500;
constexpr uint16_t REG_SCROLL_PROGRESS    = 0x4504;
constexpr uint16_t REG_SCROLL_CMD_AUTO    = 0x4506;
constexpr uint16_t REG_VIRTUAL_FIRST_IDX  = 0x4508;
constexpr uint16_t REG_VIRTUAL_LAST_IDX   = 0x4509;
constexpr uint16_t REG_VIRTUAL_PREFETCH   = 0x450B;

// --- 5. Card Target Directives (0x00E1 - 0x00E6) ---
constexpr uint16_t TARGET_FLIP            = 0x00E1;
constexpr uint16_t TARGET_SAVE            = 0x00E2;
constexpr uint16_t TARGET_DELETE          = 0x00E3;
constexpr uint16_t TARGET_MIRROR          = 0x00E4;
constexpr uint16_t TARGET_EDITABLE        = 0x00E5;
constexpr uint16_t TARGET_ADD             = 0x00E6;

// --- 6. Live JS Hotpatch (0x0020 - 0x002F) ---
constexpr uint16_t REG_HOTPATCH_JS        = 0x0020;
constexpr uint16_t REG_HOTPATCH_STATUS    = 0x0021;

// --- 7. OS Bridge: File Dialog, Clipboard, Tray, FS, Process (0x0190 - 0x019F) ---
constexpr uint16_t REG_FILE_DIALOG        = 0x0190;
constexpr uint16_t REG_FILE_RESULT        = 0x0191;
constexpr uint16_t REG_CLIPBOARD          = 0x0192;
constexpr uint16_t REG_SYSTEM_TRAY        = 0x0193;
constexpr uint16_t REG_FS_IO              = 0x0194;
constexpr uint16_t REG_PROCESS_IPC        = 0x0195;

// --- 8. Multi-Window / Multi-Activity (0x0560 - 0x056F) ---
constexpr uint16_t REG_WINDOW_CTRL        = 0x0560;
constexpr uint16_t REG_WINDOW_TITLE       = 0x0561;

// --- 9. ThorVG Vector, 2D Canvas & Video Player (0x0700 - 0x074F) ---
constexpr uint16_t REG_THORVG_CTRL        = 0x0700;
constexpr uint16_t REG_THORVG_PAYLOAD     = 0x0701;
constexpr uint16_t REG_CANVAS_2D_CMD      = 0x0720;
constexpr uint16_t REG_VIDEO_PLAYER_CTRL  = 0x0749;
constexpr uint16_t REG_VIDEO_SOURCE       = 0x074A;
constexpr uint16_t REG_VIDEO_TIMELINE     = 0x074B;
constexpr uint16_t REG_VIDEO_VOLUME       = 0x074C;

// --- 10. Keyboard Input, Drag & Drop, Pointer, Shortcuts (0x1100 - 0x112F) ---
constexpr uint16_t REG_INPUT_FOCUS        = 0x1100;
constexpr uint16_t REG_INPUT_CURSOR       = 0x1101;
constexpr uint16_t REG_INPUT_BUFFER       = 0x1102;
constexpr uint16_t REG_INPUT_KEY          = 0x1103;
constexpr uint16_t REG_DND_STATE          = 0x1110;
constexpr uint16_t REG_DND_COORDS         = 0x1111;
constexpr uint16_t REG_DND_PAYLOAD        = 0x1112;
constexpr uint16_t REG_POINTER_EXT        = 0x1113;
constexpr uint16_t REG_MENU_SHORTCUT      = 0x1120;

} // namespace DanpheReg

#endif // DANPHE_REG_SYMBOLS_HPP
