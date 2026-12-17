#ifndef TITAN_REGISTER_MAP_H
#define TITAN_REGISTER_MAP_H

#ifdef __cplusplus
extern "C" {
#endif

// ═══════════════════════════════════════════════════════════════════
// 🏛️ Titan Unified Bus - Register Allocation Map
// ═══════════════════════════════════════════════════════════════════
// SSOT: All register numbers documented BEFORE implementation

// ─── Dual Bus Type Constants ───
#define DUAL_BUS_TYPE_UI       0x01  // TCP SISO - UI updates
#define DUAL_BUS_TYPE_DATA     0x02  // TCP SISO - Data sync
#define DUAL_BUS_TYPE_MEDIA    0x03  // UDP 'TU' - Media lane

// ─── Core System Registers (0x0000 - 0x00FF) ───
#define REG_DEV_STATUS         0x00A0
#define REG_DEV_PATCH_COUNT    0x00A1
#define REG_SYS_LOCALE         0x00B0

// ─── Hardware Controllers (0x0100 - 0x017F) ───
#define REG_CAMERA             0x0101
#define REG_AUDIO_MIC          0x0102
#define REG_TORCH              0x0103
#define REG_HAPTIC             0x0104
#define REG_DISPLAY            0x0105
#define REG_BATTERY            0x0106

// ─── Networking & Streams (0x0400 - 0x04FF) ───
#define REG_HTTP_CTRL          0x0400
#define REG_HTTP_REQ_PAYLOAD   0x0401
#define REG_HTTP_RESP_STATUS   0x0402

#define REG_WS_CTRL            0x0420
#define REG_WS_DATA            0x0421

// UDP Telemetry Control (TCP SISO controls UDP state)
#define REG_UDP_TELEMETRY_CTRL 0x0440
#define SLOT_UDP_PORT          0
#define SLOT_UDP_CMD           1  // 0=Stop, 1=Start

// ─── Titan Realtime Media (UDP 'TU' - 0x0480 - 0x04FF) ───
#define REG_TITAN_CALL_CTRL    0x0480
#define REG_MEDIA_VIDEO_STREAM 0x0481
#define REG_MEDIA_AUDIO_STREAM 0x0482
#define REG_CALL_QOS_METRICS   0x0483

// ─── C++ Native Media Pipeline (UDP 'TU' - 0x0740 - 0x075F) ───
#define REG_CPP_MEDIA_CTRL     0x0740
#define REG_CPP_VIDEO_IN       0x0741
#define REG_CPP_VIDEO_OUT      0x0742
#define REG_CPP_VIDEO_CODEC    0x0743
#define REG_CPP_AUDIO_DSP      0x0744
#define REG_CPP_AUDIO_RING     0x0745
#define REG_CPP_MEDIA_METRICS  0x0746

// ─── Common Slot Numbers ───
#define SLOT_STATE             0
#define SLOT_CMD               0
#define SLOT_PRIMARY           1
#define SLOT_SECONDARY         2
#define SLOT_TERTIARY          3

#ifdef __cplusplus
}
#endif

#endif // TITAN_REGISTER_MAP_H
