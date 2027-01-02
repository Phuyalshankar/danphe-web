#ifndef TITAN_UNIFIED_BUS_H
#define TITAN_UNIFIED_BUS_H

#include <stdint.h>
#include <stddef.h>
#include "titan_register_map.h"
#include "titan_tcp_siso.h"
#include "titan_udp_media.h"

#ifdef __cplusplus
extern "C" {
#endif

// ═══════════════════════════════════════════════════════════════════
// 🚀 Titan Unified Dual-Transport Bus
// ═══════════════════════════════════════════════════════════════════
// Combines TCP SISO (Reliable) + UDP 'TU' (Fast Media) in One API
// 
// STRICT RULES:
// 1. Zero-JSON, Zero-Regex
// 2. Never tunnel UDP through TCP
// 3. Automatic routing based on register range
// 4. Preserve TitanBus.tx/rx public API

typedef struct TitanUnifiedBus TitanUnifiedBus;

// Callback types for incoming data
typedef void (*TitanBusIntCallback)(uint16_t reg, uint8_t slot, int32_t value, void* userdata);
typedef void (*TitanBusStringCallback)(uint16_t reg, uint8_t slot, const char* str, void* userdata);
typedef void (*TitanBusBufferCallback)(uint16_t reg, uint8_t slot, const void* data, size_t len, void* userdata);

// Media packet callback (for UDP 'TU' packets)
typedef void (*TitanBusMediaCallback)(const TitanUdpHeader* hdr, const void* payload, size_t len, void* userdata);

// ─── Configuration ───

typedef struct {
    // TCP SISO settings
    const char* tcp_host;
    int tcp_port;
    
    // UDP 'TU' settings
    const char* udp_host;  // Remote UDP relay/peer IPv4 (NULL = server bind mode)
    int udp_port;          // Default: 9093
    
    // Callbacks
    TitanBusIntCallback    on_int;
    TitanBusStringCallback on_string;
    TitanBusBufferCallback on_buffer;
    TitanBusMediaCallback  on_media;
    
    void* userdata;
} TitanBusConfig;

// ─── Lifecycle ───

// Initialize unified bus (opens both TCP and UDP lanes)
TitanUnifiedBus* titan_bus_init(const TitanBusConfig* config);

// Start event loop (non-blocking or blocking mode)
int titan_bus_start(TitanUnifiedBus* bus, int blocking);

// Stop event loop
void titan_bus_stop(TitanUnifiedBus* bus);

// Cleanup and close connections
void titan_bus_cleanup(TitanUnifiedBus* bus);

// ─── Transmit (Auto-routed by Register Range) ───

// Send integer (auto-routes to TCP or UDP based on register)
int titan_bus_tx_int(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, int32_t value);

// Send string (auto-routes to TCP or UDP based on register)
int titan_bus_tx_string(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, const char* str);

// Send buffer (auto-routes to TCP or UDP based on register)
int titan_bus_tx_buffer(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, const void* data, size_t len);

// ─── Direct UDP Media Lane (Bypass Register Routing) ───

// Send raw UDP media packet (audio/video frames)
int titan_bus_send_udp_media(TitanUnifiedBus* bus, const TitanUdpHeader* hdr, const void* payload, size_t len);

// Send audio frame with FEC piggyback
int titan_bus_send_audio_fec(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId, 
                              const void* audioData, size_t audioLen,
                              const void* fecData, size_t fecLen,
                              uint8_t codecId);

// Send video chunk
int titan_bus_send_video_chunk(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId,
                                const void* videoData, size_t videoLen,
                                uint8_t codecId, int isKeyframe);

// Request keyframe (instant IDR/I-frame recovery)
int titan_bus_request_keyframe(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId);

// ─── Register Subscription (Callbacks) ───

// Subscribe to integer updates on specific register
int titan_bus_rx_int(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusIntCallback callback, void* userdata);

// Subscribe to string updates on specific register
int titan_bus_rx_string(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusStringCallback callback, void* userdata);

// Subscribe to buffer updates on specific register
int titan_bus_rx_buffer(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusBufferCallback callback, void* userdata);

// ─── Routing Logic ───

// Determine transport lane for given register
// Returns: DUAL_BUS_TYPE_UI / DATA (TCP) or DUAL_BUS_TYPE_MEDIA (UDP)
static inline uint8_t titan_bus_route_register(uint16_t reg) {
    // Media pipeline registers (0x0480-0x04FF, 0x0740-0x075F) route to UDP
    if ((reg >= 0x0480 && reg <= 0x04FF) || (reg >= 0x0740 && reg <= 0x075F)) {
        return DUAL_BUS_TYPE_MEDIA;
    }
    // All other registers route to TCP SISO
    return DUAL_BUS_TYPE_DATA;
}

// ─── Telemetry & Metrics ───

typedef struct {
    uint64_t tcp_bytes_sent;
    uint64_t tcp_bytes_recv;
    uint64_t udp_bytes_sent;
    uint64_t udp_bytes_recv;
    uint32_t udp_packets_sent;
    uint32_t udp_packets_recv;
    uint32_t udp_packets_lost;
    uint16_t rtt_ms;         // Round-trip time (from PING/PONG)
    uint16_t jitter_ms;      // Network jitter
} TitanBusMetrics;

// Get current metrics
int titan_bus_get_metrics(TitanUnifiedBus* bus, TitanBusMetrics* metrics);

#ifdef __cplusplus
}
#endif

#endif // TITAN_UNIFIED_BUS_H
