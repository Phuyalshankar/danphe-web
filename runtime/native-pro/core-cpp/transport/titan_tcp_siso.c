#include "titan_tcp_siso.h"
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <errno.h>

// ═══════════════════════════════════════════════════════════════════
// 🔄 Titan TCP SISO Lane Implementation
// ═══════════════════════════════════════════════════════════════════

struct TitanTcpSiso {
    int sockfd;
    struct sockaddr_in server_addr;
    int connected;
};

TitanTcpSiso* titan_tcp_init(const char* host, int port) {
    if (!host || port <= 0) return NULL;
    
    TitanTcpSiso* ctx = calloc(1, sizeof(TitanTcpSiso));
    if (!ctx) return NULL;
    
    ctx->sockfd = socket(AF_INET, SOCK_STREAM, 0);
    if (ctx->sockfd < 0) {
        free(ctx);
        return NULL;
    }
    
    ctx->server_addr.sin_family = AF_INET;
    ctx->server_addr.sin_port = htons(port);
    
    if (inet_pton(AF_INET, host, &ctx->server_addr.sin_addr) <= 0) {
        close(ctx->sockfd);
        free(ctx);
        return NULL;
    }
    
    if (connect(ctx->sockfd, (struct sockaddr*)&ctx->server_addr, sizeof(ctx->server_addr)) < 0) {
        close(ctx->sockfd);
        free(ctx);
        return NULL;
    }
    
    ctx->connected = 1;
    return ctx;
}

int titan_tcp_send_int(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, int32_t value) {
    if (!ctx || !ctx->connected) return -1;
    
    // Build small packet: [Bus(1B)] [Opcode(1B)] [Reg(2B BE)] [Slot(1B)] [PayloadLen(2B BE)] [Payload(4B)]
    uint8_t packet[7 + 4];
    packet[0] = bus;
    packet[1] = SISO_OPCODE_WRITE_INT;
    siso_write_u16_be(&packet[2], reg);
    packet[4] = slot;
    siso_write_u16_be(&packet[5], 4);  // Payload length = 4 bytes
    siso_write_u32_be(&packet[7], (uint32_t)value);
    
    ssize_t sent = send(ctx->sockfd, packet, sizeof(packet), 0);
    return sent == sizeof(packet) ? 0 : -1;
}

int titan_tcp_send_string(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, const char* str) {
    if (!ctx || !ctx->connected || !str) return -1;
    
    size_t len = strlen(str);
    if (len > 65535) len = 65535;  // Max payload size for small packet
    
    // Build packet: [Bus(1B)] [Opcode(1B)] [Reg(2B BE)] [Slot(1B)] [PayloadLen(2B BE)] [Payload]
    size_t total = 7 + len;
    uint8_t* packet = malloc(total);
    if (!packet) return -1;
    
    packet[0] = bus;
    packet[1] = SISO_OPCODE_WRITE_STRING;
    siso_write_u16_be(&packet[2], reg);
    packet[4] = slot;
    siso_write_u16_be(&packet[5], (uint16_t)len);
    memcpy(&packet[7], str, len);
    
    ssize_t sent = send(ctx->sockfd, packet, total, 0);
    free(packet);
    
    return sent == (ssize_t)total ? 0 : -1;
}

int titan_tcp_send_buffer(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, const void* data, size_t len) {
    if (!ctx || !ctx->connected || !data) return -1;
    
    if (len > 65535) {
        // Use framed packet for large payloads
        // TODO: Implement framed packet support
        return -1;
    }
    
    size_t total = 7 + len;
    uint8_t* packet = malloc(total);
    if (!packet) return -1;
    
    packet[0] = bus;
    packet[1] = SISO_OPCODE_WRITE_BUFFER;
    siso_write_u16_be(&packet[2], reg);
    packet[4] = slot;
    siso_write_u16_be(&packet[5], (uint16_t)len);
    memcpy(&packet[7], data, len);
    
    ssize_t sent = send(ctx->sockfd, packet, total, 0);
    free(packet);
    
    return sent == (ssize_t)total ? 0 : -1;
}

int titan_tcp_recv(TitanTcpSiso* ctx, uint8_t* bus, uint8_t* opcode, uint16_t* reg, uint8_t* slot,
                   void* payload, size_t maxLen, size_t* actualLen) {
    if (!ctx || !ctx->connected) return -1;
    
    // Read header (7 bytes)
    uint8_t header[7];
    ssize_t n = recv(ctx->sockfd, header, 7, MSG_WAITALL);
    if (n != 7) return -1;
    
    *bus = header[0];
    *opcode = header[1];
    *reg = siso_read_u16_be(&header[2]);
    *slot = header[4];
    uint16_t payloadLen = siso_read_u16_be(&header[5]);
    
    if (payloadLen > maxLen) {
        // Payload too large for buffer
        return -1;
    }
    
    if (payloadLen > 0) {
        n = recv(ctx->sockfd, payload, payloadLen, MSG_WAITALL);
        if (n != payloadLen) return -1;
    }
    
    *actualLen = payloadLen;
    return 0;
}

void titan_tcp_cleanup(TitanTcpSiso* ctx) {
    if (!ctx) return;
    
    if (ctx->sockfd >= 0) {
        close(ctx->sockfd);
    }
    
    free(ctx);
}
