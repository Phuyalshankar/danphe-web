#include "titan_udp_media.h"
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <errno.h>

// ═══════════════════════════════════════════════════════════════════
// ⚡ Titan UDP Media Lane Implementation
// ═══════════════════════════════════════════════════════════════════

struct TitanUdpContext {
    int sockfd;
    struct sockaddr_in local_addr;
    struct sockaddr_in remote_addr;
    int port;
};

TitanUdpContext* titan_udp_init(int port) {
    if (port <= 0) port = TITAN_UDP_DEFAULT_PORT;
    
    TitanUdpContext* ctx = calloc(1, sizeof(TitanUdpContext));
    if (!ctx) return NULL;
    
    ctx->sockfd = socket(AF_INET, SOCK_DGRAM, 0);
    if (ctx->sockfd < 0) {
        free(ctx);
        return NULL;
    }
    
    ctx->local_addr.sin_family = AF_INET;
    ctx->local_addr.sin_addr.s_addr = INADDR_ANY;
    ctx->local_addr.sin_port = htons(port);
    
    if (bind(ctx->sockfd, (struct sockaddr*)&ctx->local_addr, sizeof(ctx->local_addr)) < 0) {
        close(ctx->sockfd);
        free(ctx);
        return NULL;
    }
    
    ctx->port = port;
    return ctx;
}

static void serialize_udp_header(uint8_t* buf, const TitanUdpHeader* hdr) {
    titan_udp_write_u16_be(&buf[0], hdr->signature);
    buf[2] = hdr->version;
    buf[3] = hdr->packetType;
    titan_udp_write_i32_be(&buf[4], hdr->senderId);
    titan_udp_write_i32_be(&buf[8], hdr->targetId);
    titan_udp_write_u16_be(&buf[12], hdr->seqNo);
    buf[14] = hdr->flags;
    buf[15] = hdr->codecId;
}

static void deserialize_udp_header(TitanUdpHeader* hdr, const uint8_t* buf) {
    hdr->signature = titan_udp_read_u16_be(&buf[0]);
    hdr->version = buf[2];
    hdr->packetType = buf[3];
    hdr->senderId = titan_udp_read_i32_be(&buf[4]);
    hdr->targetId = titan_udp_read_i32_be(&buf[8]);
    hdr->seqNo = titan_udp_read_u16_be(&buf[12]);
    hdr->flags = buf[14];
    hdr->codecId = buf[15];
}

int titan_udp_send(TitanUdpContext* ctx, const TitanUdpHeader* hdr, const void* payload, size_t len) {
    if (!ctx || !hdr) return -1;
    
    // Build packet: [16B header] [payload]
    size_t total = TITAN_UDP_HEADER_SIZE + len;
    uint8_t* packet = malloc(total);
    if (!packet) return -1;
    
    serialize_udp_header(packet, hdr);
    if (payload && len > 0) {
        memcpy(packet + TITAN_UDP_HEADER_SIZE, payload, len);
    }
    
    ssize_t sent = sendto(ctx->sockfd, packet, total, 0,
                          (struct sockaddr*)&ctx->remote_addr, sizeof(ctx->remote_addr));
    free(packet);
    
    return sent > 0 ? (int)sent : -1;
}

int titan_udp_recv(TitanUdpContext* ctx, TitanUdpHeader* hdr, void* payload, size_t maxLen) {
    if (!ctx || !hdr || !payload) return -1;
    
    uint8_t buffer[65536];
    struct sockaddr_in from_addr;
    socklen_t from_len = sizeof(from_addr);
    
    ssize_t n = recvfrom(ctx->sockfd, buffer, sizeof(buffer), 0,
                         (struct sockaddr*)&from_addr, &from_len);
    if (n < TITAN_UDP_HEADER_SIZE) return -1;
    
    // Update remote address for future sends
    memcpy(&ctx->remote_addr, &from_addr, sizeof(from_addr));
    
    // Parse header
    deserialize_udp_header(hdr, buffer);
    
    // Validate signature
    if (hdr->signature != TITAN_UDP_SIGNATURE) return -1;
    
    // Copy payload
    size_t payloadLen = n - TITAN_UDP_HEADER_SIZE;
    if (payloadLen > maxLen) payloadLen = maxLen;
    
    if (payloadLen > 0) {
        memcpy(payload, buffer + TITAN_UDP_HEADER_SIZE, payloadLen);
    }
    
    return (int)payloadLen;
}

void titan_udp_cleanup(TitanUdpContext* ctx) {
    if (!ctx) return;
    
    if (ctx->sockfd >= 0) {
        close(ctx->sockfd);
    }
    
    free(ctx);
}
