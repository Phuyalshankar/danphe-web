#ifndef TITAN_DEVICE_FINDER_H
#define TITAN_DEVICE_FINDER_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// Zero-JSON Binary Peer Discovery Protocol ('DF')
#define TITAN_FINDER_MAGIC_0      0x44 // 'D'
#define TITAN_FINDER_MAGIC_1      0x46 // 'F'
#define TITAN_FINDER_DEFAULT_PORT 9094
#define TITAN_FINDER_MCAST_GROUP  "239.255.77.88"

#define TITAN_FINDER_KIND_PROBE    1
#define TITAN_FINDER_KIND_ANNOUNCE 2

#define TITAN_FINDER_FLAG_TCP      0x01
#define TITAN_FINDER_FLAG_UDP      0x02
#define TITAN_FINDER_FLAG_SERVER   0x04

#define TITAN_FINDER_HEADER_SIZE   11
#define TITAN_FINDER_MAX_PEERS     64

typedef struct {
    uint8_t  kind;
    uint8_t  flags;
    uint16_t tcp_port;
    uint16_t udp_port;
    char     peer_id[64];
    char     peer_name[64];
    char     ip[48];
    uint64_t last_seen_ms;
} TitanDiscoveredPeer;

// Pure binary encode/decode (no JSON, no regex)
int titan_finder_encode(
    uint8_t kind, uint8_t flags, uint16_t tcp_port, uint16_t udp_port,
    const char* peer_id, const char* peer_name, const char* ip,
    uint8_t* out_buf, size_t max_len
);

int titan_finder_decode(
    const uint8_t* buf, size_t len,
    TitanDiscoveredPeer* out_peer
);

// Start UDP listener/responder on port (default 9094)
int titan_finder_start(
    int listen_port, uint8_t flags, uint16_t tcp_port, uint16_t udp_port,
    const char* self_id, const char* self_name, const char* self_ip
);

// Broadcast + multicast a PROBE (and self ANNOUNCE) to discover peers
int titan_finder_probe(int port);

// Copy discovered peers into out_peers (returns count)
int titan_finder_get_peers(TitanDiscoveredPeer* out_peers, int max_peers);

// Clear peer cache
void titan_finder_clear(void);

// Stop background listener thread & close socket
void titan_finder_stop(void);

#ifdef __cplusplus
}
#endif

#endif // TITAN_DEVICE_FINDER_H
