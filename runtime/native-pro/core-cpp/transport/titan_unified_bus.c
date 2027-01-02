#include "titan_unified_bus.h"
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <unistd.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>

// ═══════════════════════════════════════════════════════════════════
// 🚀 Titan Unified Bus Implementation
// ═══════════════════════════════════════════════════════════════════
// File Length: Kept under 1000 lines per Rule-1

struct TitanUnifiedBus {
    TitanTcpSiso* tcp;
    TitanUdpContext* udp;
    TitanBusConfig config;
    TitanBusMetrics metrics;
    
    pthread_t tcp_thread;
    pthread_t udp_thread;
    int running;
    
    uint16_t udp_seq_no;  // Monotonic sequence number for UDP packets
};

// ─── Lifecycle ───

TitanUnifiedBus* titan_bus_init(const TitanBusConfig* config) {
    if (!config) return NULL;
    
    TitanUnifiedBus* bus = calloc(1, sizeof(TitanUnifiedBus));
    if (!bus) return NULL;
    
    memcpy(&bus->config, config, sizeof(TitanBusConfig));
    bus->udp_seq_no = 0;
    
    // Initialize TCP SISO lane
    if (config->tcp_host && config->tcp_port > 0) {
        bus->tcp = titan_tcp_init(config->tcp_host, config->tcp_port);
        if (!bus->tcp) {
            free(bus);
            return NULL;
        }
    }
    
    // Initialize UDP media lane (client ephemeral bind if udp_host is set)
    int udp_port = config->udp_port > 0 ? config->udp_port : TITAN_UDP_DEFAULT_PORT;
    int bind_port = (config->udp_host && config->udp_host[0]) ? 0 : udp_port;
    bus->udp = titan_udp_init(bind_port);
    if (!bus->udp) {
        if (bus->tcp) titan_tcp_cleanup(bus->tcp);
        free(bus);
        return NULL;
    }
    if (config->udp_host && config->udp_host[0]) {
        titan_udp_set_remote(bus->udp, config->udp_host, udp_port);
    }
    
    return bus;
}

static void* tcp_recv_thread(void* arg) {
    TitanUnifiedBus* bus = (TitanUnifiedBus*)arg;
    uint8_t recv_bus, opcode, slot;
    uint16_t reg;
    uint8_t buffer[65536];
    size_t actual_len;
    
    while (bus->running) {
        int ret = titan_tcp_recv(bus->tcp, &recv_bus, &opcode, &reg, &slot, 
                                 buffer, sizeof(buffer), &actual_len);
        if (ret < 0) {
            usleep(10000); // 10ms backoff on error
            continue;
        }
        
        bus->metrics.tcp_bytes_recv += actual_len;
        
        switch (opcode) {
            case SISO_OPCODE_WRITE_INT:
                if (actual_len >= 4 && bus->config.on_int) {
                    int32_t val = (int32_t)siso_read_u32_be(buffer);
                    bus->config.on_int(reg, slot, val, bus->config.userdata);
                }
                break;
            case SISO_OPCODE_WRITE_STRING:
                if (bus->config.on_string) {
                    buffer[actual_len] = '\0';  // Null-terminate
                    bus->config.on_string(reg, slot, (char*)buffer, bus->config.userdata);
                }
                break;
            case SISO_OPCODE_WRITE_BUFFER:
                if (bus->config.on_buffer) {
                    bus->config.on_buffer(reg, slot, buffer, actual_len, bus->config.userdata);
                }
                break;
        }
    }
    return NULL;
}

static void* udp_recv_thread(void* arg) {
    TitanUnifiedBus* bus = (TitanUnifiedBus*)arg;
    TitanUdpHeader hdr;
    uint8_t payload[65536];
    
    while (bus->running) {
        int ret = titan_udp_recv(bus->udp, &hdr, payload, sizeof(payload));
        if (ret < 0) {
            usleep(1000); // 1ms backoff on error
            continue;
        }
        
        bus->metrics.udp_bytes_recv += ret;
        bus->metrics.udp_packets_recv++;
        
        if (bus->config.on_media) {
            bus->config.on_media(&hdr, payload, ret, bus->config.userdata);
        }
        
        // Handle PING/PONG for RTT calculation
        if (hdr.packetType == TITAN_UDP_PONG && ret >= 8) {
            // Simple RTT calculation (timestamp roundtrip)
            // TODO: Implement proper timestamp-based RTT
        }
    }
    return NULL;
}

int titan_bus_start(TitanUnifiedBus* bus, int blocking) {
    if (!bus || bus->running) return -1;
    
    bus->running = 1;
    
    // Start TCP receiver thread
    if (bus->tcp) {
        pthread_create(&bus->tcp_thread, NULL, tcp_recv_thread, bus);
    }
    
    // Start UDP receiver thread
    if (bus->udp) {
        pthread_create(&bus->udp_thread, NULL, udp_recv_thread, bus);
    }
    
    if (blocking) {
        // Block until stopped
        if (bus->tcp) pthread_join(bus->tcp_thread, NULL);
        if (bus->udp) pthread_join(bus->udp_thread, NULL);
    }
    
    return 0;
}

void titan_bus_stop(TitanUnifiedBus* bus) {
    if (!bus) return;
    bus->running = 0;
    
    if (bus->tcp) pthread_join(bus->tcp_thread, NULL);
    if (bus->udp) pthread_join(bus->udp_thread, NULL);
}

void titan_bus_cleanup(TitanUnifiedBus* bus) {
    if (!bus) return;
    
    titan_bus_stop(bus);
    
    if (bus->tcp) titan_tcp_cleanup(bus->tcp);
    if (bus->udp) titan_udp_cleanup(bus->udp);
    
    free(bus);
}

// ─── Transmit (Auto-routed) ───

int titan_bus_tx_int(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, int32_t value) {
    if (!bus) return -1;
    
    uint8_t transport = titan_bus_route_register(reg);
    
    if (transport == DUAL_BUS_TYPE_MEDIA && bus->udp) {
        // Route to UDP 'TU' lane using SISO_FAST packet type
        TitanUdpHeader hdr = {
            .signature = TITAN_UDP_SIGNATURE,
            .version = TITAN_UDP_VERSION,
            .packetType = TITAN_UDP_SISO_FAST,
            .senderId = 0,
            .targetId = 0,
            .seqNo = bus->udp_seq_no++,
            .flags = 0,
            .codecId = 0
        };
        
        uint8_t payload[7];
        siso_write_u16_be(payload, reg);
        payload[2] = slot;
        payload[3] = (uint8_t)(value >> 24);
        payload[4] = (uint8_t)(value >> 16);
        payload[5] = (uint8_t)(value >> 8);
        payload[6] = (uint8_t)(value);
        
        int ret = titan_udp_send(bus->udp, &hdr, payload, 7);
        if (ret >= 0) bus->metrics.udp_bytes_sent += ret;
        return ret;
    } else if (bus->tcp) {
        // Route to TCP SISO lane
        int ret = titan_tcp_send_int(bus->tcp, DUAL_BUS_TYPE_DATA, reg, slot, value);
        if (ret >= 0) bus->metrics.tcp_bytes_sent += ret;
        return ret;
    }
    
    return -1;
}

int titan_bus_tx_string(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, const char* str) {
    if (!bus || !str) return -1;
    
    uint8_t transport = titan_bus_route_register(reg);
    
    if (transport == DUAL_BUS_TYPE_MEDIA && bus->udp) {
        // String over UDP is rare but supported via SISO_FAST
        return -1; // Not implemented for simplicity (use TCP for strings)
    } else if (bus->tcp) {
        int ret = titan_tcp_send_string(bus->tcp, DUAL_BUS_TYPE_DATA, reg, slot, str);
        if (ret >= 0) bus->metrics.tcp_bytes_sent += ret;
        return ret;
    }
    
    return -1;
}

int titan_bus_tx_buffer(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, const void* data, size_t len) {
    if (!bus || !data) return -1;
    
    uint8_t transport = titan_bus_route_register(reg);
    
    if (transport == DUAL_BUS_TYPE_MEDIA && bus->udp) {
        // Raw buffer over UDP (use for video/audio frames)
        return -1; // Use direct UDP media API instead
    } else if (bus->tcp) {
        int ret = titan_tcp_send_buffer(bus->tcp, DUAL_BUS_TYPE_DATA, reg, slot, data, len);
        if (ret >= 0) bus->metrics.tcp_bytes_sent += ret;
        return ret;
    }
    
    return -1;
}

// ─── Direct UDP Media Lane ───

int titan_bus_send_udp_media(TitanUnifiedBus* bus, const TitanUdpHeader* hdr, const void* payload, size_t len) {
    if (!bus || !bus->udp || !hdr) return -1;
    TitanUdpHeader outHdr = *hdr;
    outHdr.seqNo = bus->udp_seq_no++;
    int ret = titan_udp_send(bus->udp, &outHdr, payload, len);
    if (ret >= 0) {
        bus->metrics.udp_bytes_sent += ret;
        bus->metrics.udp_packets_sent++;
    }
    return ret;
}

int titan_bus_send_audio_fec(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId,
                              const void* audioData, size_t audioLen,
                              const void* fecData, size_t fecLen,
                              uint8_t codecId) {
    if (!bus || !bus->udp || !audioData) return -1;
    
    TitanUdpHeader hdr = {
        .signature = TITAN_UDP_SIGNATURE,
        .version = TITAN_UDP_VERSION,
        .packetType = TITAN_UDP_AUDIO,
        .senderId = senderId,
        .targetId = targetId,
        .seqNo = bus->udp_seq_no++,
        .flags = fecData ? TITAN_UDP_FLAG_FEC_PIGGYBACK : 0,
        .codecId = codecId
    };
    
    if (fecData && fecLen > 0) {
        // Build FEC piggyback payload: [2B primaryLen BE][primary][prevFec]
        size_t totalLen = 2 + audioLen + fecLen;
        uint8_t* payload = malloc(totalLen);
        if (!payload) return -1;
        
        siso_write_u16_be(payload, (uint16_t)audioLen);
        memcpy(payload + 2, audioData, audioLen);
        memcpy(payload + 2 + audioLen, fecData, fecLen);
        
        int ret = titan_udp_send(bus->udp, &hdr, payload, totalLen);
        free(payload);
        
        if (ret >= 0) {
            bus->metrics.udp_bytes_sent += ret;
            bus->metrics.udp_packets_sent++;
        }
        return ret;
    } else {
        // Simple audio packet without FEC
        int ret = titan_udp_send(bus->udp, &hdr, audioData, audioLen);
        if (ret >= 0) {
            bus->metrics.udp_bytes_sent += ret;
            bus->metrics.udp_packets_sent++;
        }
        return ret;
    }
}

int titan_bus_send_video_chunk(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId,
                                const void* videoData, size_t videoLen,
                                uint8_t codecId, int isKeyframe) {
    if (!bus || !bus->udp || !videoData) return -1;
    
    TitanUdpHeader hdr = {
        .signature = TITAN_UDP_SIGNATURE,
        .version = TITAN_UDP_VERSION,
        .packetType = TITAN_UDP_VIDEO,
        .senderId = senderId,
        .targetId = targetId,
        .seqNo = bus->udp_seq_no++,
        .flags = isKeyframe ? TITAN_UDP_FLAG_KEYFRAME : 0,
        .codecId = codecId
    };
    
    int ret = titan_udp_send(bus->udp, &hdr, videoData, videoLen);
    if (ret >= 0) {
        bus->metrics.udp_bytes_sent += ret;
        bus->metrics.udp_packets_sent++;
    }
    return ret;
}

int titan_bus_request_keyframe(TitanUnifiedBus* bus, int32_t senderId, int32_t targetId) {
    if (!bus || !bus->udp) return -1;
    
    TitanUdpHeader hdr = {
        .signature = TITAN_UDP_SIGNATURE,
        .version = TITAN_UDP_VERSION,
        .packetType = TITAN_UDP_KEYFRAME_REQ,
        .senderId = senderId,
        .targetId = targetId,
        .seqNo = bus->udp_seq_no++,
        .flags = 0,
        .codecId = 0
    };
    
    int ret = titan_udp_send(bus->udp, &hdr, NULL, 0);
    if (ret >= 0) {
        bus->metrics.udp_bytes_sent += ret;
        bus->metrics.udp_packets_sent++;
    }
    return ret;
}

// ─── Metrics ───

int titan_bus_get_metrics(TitanUnifiedBus* bus, TitanBusMetrics* metrics) {
    if (!bus || !metrics) return -1;
    memcpy(metrics, &bus->metrics, sizeof(TitanBusMetrics));
    return 0;
}

// ─── Subscription (TODO: Implement callback registration) ───

int titan_bus_rx_int(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusIntCallback callback, void* userdata) {
    // TODO: Store callbacks in hash table for per-register dispatch
    return -1; // Not yet implemented
}

int titan_bus_rx_string(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusStringCallback callback, void* userdata) {
    return -1; // Not yet implemented
}

int titan_bus_rx_buffer(TitanUnifiedBus* bus, uint16_t reg, uint8_t slot, TitanBusBufferCallback callback, void* userdata) {
    return -1; // Not yet implemented
}
