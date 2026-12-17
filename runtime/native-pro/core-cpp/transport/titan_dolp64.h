#ifndef TITAN_DOLP64_H
#define TITAN_DOLP64_H

#include <stdint.h>
#include <stddef.h>
#include <string.h>

#ifdef __cplusplus
extern "C" {
#endif

/* 32-byte .dolp64 C11/C++ codec matching dolphin-server TitanOpcode64 */
#define DOLP64_PACKET_SIZE  32u
#define DOLP64_MAX_PAYLOAD  20u

#define DOLP64_CMD_READ     0x01u
#define DOLP64_CMD_WRITE    0x02u
#define DOLP64_CMD_STREAM   0x03u
#define DOLP64_CMD_PING     0x04u
#define DOLP64_CMD_ACK      0x05u
#define DOLP64_CMD_DELTA    0x10u
#define DOLP64_CMD_AUTH     0x11u
#define DOLP64_CMD_ERR      0xFFu

#define DOLP64_FLAG_SESSION 0x01u
#define DOLP64_FLAG_CTRL    0x02u
#define DOLP64_FLAG_ACK_REQ 0x04u
#define DOLP64_FLAG_INT64   0x08u

static inline void dolp64_write_u16_le(uint8_t* d, uint16_t v) {
    d[0] = (uint8_t)(v & 0xFFu);
    d[1] = (uint8_t)((v >> 8) & 0xFFu);
}

static inline void dolp64_write_u32_le(uint8_t* d, uint32_t v) {
    d[0] = (uint8_t)(v & 0xFFu);
    d[1] = (uint8_t)((v >> 8) & 0xFFu);
    d[2] = (uint8_t)((v >> 16) & 0xFFu);
    d[3] = (uint8_t)((v >> 24) & 0xFFu);
}

static inline void dolp64_encode_text(uint8_t out32[32], uint8_t cmd, uint8_t flags,
                                      uint32_t domain, uint16_t parent, uint8_t sub,
                                      uint8_t slot, const char* text) {
    size_t len = text ? strlen(text) : 0u;
    if (len > DOLP64_MAX_PAYLOAD) len = DOLP64_MAX_PAYLOAD;
    memset(out32, 0, DOLP64_PACKET_SIZE);
    out32[0] = cmd;
    out32[1] = (uint8_t)(flags & ~DOLP64_FLAG_INT64);
    dolp64_write_u16_le(out32 + 2, (uint16_t)len);
    dolp64_write_u32_le(out32 + 4, domain);
    dolp64_write_u16_le(out32 + 8, parent);
    out32[10] = sub;
    out32[11] = slot;
    if (len > 0u) memcpy(out32 + 12, text, len);
}

static inline void dolp64_encode_auth(uint8_t out32[32], const char* token) {
    dolp64_encode_text(out32, DOLP64_CMD_AUTH, DOLP64_FLAG_ACK_REQ, 0u, 0u, 0u, 0u, token);
}

static inline void dolp64_encode_int64(uint8_t out32[32], uint32_t domain, uint16_t parent,
                                       uint8_t sub, uint8_t slot, int64_t val, uint8_t flags) {
    uint64_t u = (uint64_t)val;
    memset(out32, 0, DOLP64_PACKET_SIZE);
    out32[0] = DOLP64_CMD_WRITE;
    out32[1] = (uint8_t)(flags | DOLP64_FLAG_INT64);
    dolp64_write_u16_le(out32 + 2, 8u);
    dolp64_write_u32_le(out32 + 4, domain);
    dolp64_write_u16_le(out32 + 8, parent);
    out32[10] = sub;
    out32[11] = slot;
    for (size_t i = 0; i < 8u; ++i) {
        out32[12u + i] = (uint8_t)((u >> (i * 8u)) & 0xFFu);
    }
}

#ifdef __cplusplus
}
#endif
#endif
