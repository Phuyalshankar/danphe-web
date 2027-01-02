#ifndef TITAN_UDP_MEDIA_H
#define TITAN_UDP_MEDIA_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// ═══════════════════════════════════════════════════════════════════
// ⚡ Titan UDP Media Lane ('TU' - 16-Byte 0-RTT Header)
// ═══════════════════════════════════════════════════════════════════
// Reference: D:\titan-bus-udp\include\titan_udp_protocol.h

#define TITAN_UDP_SIGNATURE         0x5455  // 'TU' (Titan UDP)
#define TITAN_UDP_VERSION           0x02
#define TITAN_UDP_HEADER_SIZE       16
#define TITAN_UDP_DEFAULT_PORT      9093

// Packet Types (byte 3)
typedef enum {
    TITAN_UDP_AUDIO         = 0x01, // Real-time audio frame (+ optional piggyback FEC)
    TITAN_UDP_VIDEO         = 0x02, // Video chunk (with TitanAVPacketHdr)
    TITAN_UDP_KEYFRAME_REQ  = 0x03, // Instant IDR/Keyframe recovery request
    TITAN_UDP_PING          = 0x04, // NAT keepalive / P2P hole punch ping
    TITAN_UDP_PONG          = 0x05, // RTT / Jitter telemetry pong
    TITAN_UDP_AI_TAP_META   = 0x06, // AI transcript / intent / VAD metadata
    TITAN_UDP_SISO_FAST     = 0x07, // Ultra-low-latency register sync over UDP
    TITAN_UDP_COMPOSITE_AV  = 0x08, // Audio-First + Video Chunk + shared ptsMs (Lip-Sync)
    TITAN_UDP_CODEC_CONFIG  = 0x09  // scrcpy-style VPS/SPS/PPS hardware codec config
} TitanUdpPacketType;

// Flags (byte 14)
#define TITAN_UDP_FLAG_FEC_PIGGYBACK  0x01  // Payload = [2B primaryLen BE][primary][prevFec]
#define TITAN_UDP_FLAG_KEYFRAME       0x02  // Video keyframe chunk
#define TITAN_UDP_FLAG_VAD_SPEECH     0x04  // Voice Activity Detected (speech present)
#define TITAN_UDP_FLAG_AI_TAP         0x08  // Server should tap a copy to AI pipeline
#define TITAN_UDP_FLAG_PTS_HEADER     0x10  // Payload prefixed with 4-byte ptsMs BE
#define TITAN_UDP_FLAG_ENCRYPTED      0x20  // Payload XOR-masked with Titan-Shield rolling token

// Codec IDs (byte 15)
typedef enum {
    TITAN_CODEC_ADPCM   = 0x01, // IMA-ADPCM 4:1 (MCU / Embedded / Low-RAM)
    TITAN_CODEC_OPUS    = 0x02, // Opus 20ms (AI-Era HD Voice)
    TITAN_CODEC_PCM16   = 0x03, // Raw 16-bit PCM
    TITAN_CODEC_VIDEO   = 0x04, // Video Tile / H.264 / JPEG Chunk
    TITAN_CODEC_H265    = 0x05  // H.265 (HEVC) 60fps Hardware MediaCodec
} TitanUdpCodecId;

#pragma pack(push, 1)
typedef struct {
    uint16_t signature;   // 0x5455 ('TU')
    uint8_t  version;     // 0x02
    uint8_t  packetType;  // TitanUdpPacketType
    int32_t  senderId;    // Big-Endian Sender Node / Extension ID
    int32_t  targetId;    // Big-Endian Target Node ID (0 = Room / Broadcast)
    uint16_t seqNo;       // Big-Endian Monotonic Sequence Number (0..65535)
    uint8_t  flags;       // TITAN_UDP_FLAG_*
    uint8_t  codecId;     // TitanUdpCodecId
} TitanUdpHeader;
#pragma pack(pop)

// ─── Helper Functions (Big-Endian I/O) ───

static inline uint16_t titan_udp_read_u16_be(const uint8_t* b) {
    return (uint16_t)(((uint16_t)b[0] << 8) | (uint16_t)b[1]);
}

static inline void titan_udp_write_u16_be(uint8_t* b, uint16_t v) {
    b[0] = (uint8_t)((v >> 8) & 0xFF);
    b[1] = (uint8_t)(v & 0xFF);
}

static inline int32_t titan_udp_read_i32_be(const uint8_t* b) {
    uint32_t u = ((uint32_t)b[0] << 24) | ((uint32_t)b[1] << 16) |
                 ((uint32_t)b[2] << 8)  | (uint32_t)b[3];
    return (int32_t)u;
}

static inline void titan_udp_write_i32_be(uint8_t* b, int32_t v) {
    uint32_t u = (uint32_t)v;
    b[0] = (uint8_t)((u >> 24) & 0xFF);
    b[1] = (uint8_t)((u >> 16) & 0xFF);
    b[2] = (uint8_t)((u >> 8) & 0xFF);
    b[3] = (uint8_t)(u & 0xFF);
}

// ─── Public API ───

typedef struct TitanUdpContext TitanUdpContext;

// Initialize UDP media lane (port 0 = ephemeral client port, >0 = bind specific port)
TitanUdpContext* titan_udp_init(int port);

// Set remote UDP relay/peer target (host IPv4 + port)
int titan_udp_set_remote(TitanUdpContext* ctx, const char* host, int port);

// Send raw audio/video packet
int titan_udp_send(TitanUdpContext* ctx, const TitanUdpHeader* hdr, const void* payload, size_t len);

// Receive and parse incoming UDP packet
int titan_udp_recv(TitanUdpContext* ctx, TitanUdpHeader* hdr, void* payload, size_t maxLen);

// Cleanup
void titan_udp_cleanup(TitanUdpContext* ctx);

#ifdef __cplusplus
}
#endif

#endif // TITAN_UDP_MEDIA_H
