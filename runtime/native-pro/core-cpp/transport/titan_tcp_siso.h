#ifndef TITAN_TCP_SISO_H
#define TITAN_TCP_SISO_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// ═══════════════════════════════════════════════════════════════════
// 🔄 Titan TCP SISO Lane ('SI' / 'SS' - Reliable Stream)
// ═══════════════════════════════════════════════════════════════════
// Zero-JSON, Binary Register Update Protocol

#define SISO_SIGNATURE_SI      0x5349  // 'SI' (Stream In)
#define SISO_SIGNATURE_SS      0x5353  // 'SS' (Stream Sync)
#define SISO_HEADER_SIZE_SMALL 7       // Small update: 7 bytes
#define SISO_HEADER_SIZE_FRAME 11      // Framed payload: 11 bytes

// Opcodes
#define SISO_OPCODE_WRITE_INT    0x01
#define SISO_OPCODE_WRITE_STRING 0x02
#define SISO_OPCODE_WRITE_BUFFER 0x03
#define SISO_OPCODE_PING         0x10
#define SISO_OPCODE_PONG         0x11

// Small Packet (7 bytes): [Bus(1B)] [Opcode(1B)] [Reg(2B BE)] [Slot(1B)] [PayloadLen(2B BE)]
// Framed Packet (11 bytes): [Sig(2B)] [Opcode(1B)] [Reg(2B BE)] [Slot(1B)] [PayloadLen(4B BE)] [Payload...]

#pragma pack(push, 1)
typedef struct {
    uint8_t  bus;         // DUAL_BUS_TYPE_UI / DATA / MEDIA
    uint8_t  opcode;      // SISO_OPCODE_*
    uint16_t reg;         // Big-Endian register address
    uint8_t  slot;        // Slot number (0-255)
    uint16_t payloadLen;  // Big-Endian payload length
} SisoSmallPacket;

typedef struct {
    uint16_t signature;   // 0x5349 ('SI') or 0x5353 ('SS')
    uint8_t  opcode;      // SISO_OPCODE_*
    uint16_t reg;         // Big-Endian register address
    uint8_t  slot;        // Slot number (0-255)
    uint32_t payloadLen;  // Big-Endian payload length (up to 4GB)
} SisoFramedHeader;
#pragma pack(pop)

// ─── Helper Functions ───

static inline uint16_t siso_read_u16_be(const uint8_t* b) {
    return (uint16_t)(((uint16_t)b[0] << 8) | (uint16_t)b[1]);
}

static inline void siso_write_u16_be(uint8_t* b, uint16_t v) {
    b[0] = (uint8_t)((v >> 8) & 0xFF);
    b[1] = (uint8_t)(v & 0xFF);
}

static inline uint32_t siso_read_u32_be(const uint8_t* b) {
    return ((uint32_t)b[0] << 24) | ((uint32_t)b[1] << 16) |
           ((uint32_t)b[2] << 8)  | (uint32_t)b[3];
}

static inline void siso_write_u32_be(uint8_t* b, uint32_t v) {
    b[0] = (uint8_t)((v >> 24) & 0xFF);
    b[1] = (uint8_t)((v >> 16) & 0xFF);
    b[2] = (uint8_t)((v >> 8) & 0xFF);
    b[3] = (uint8_t)(v & 0xFF);
}

// ─── Public API ───

typedef struct TitanTcpSiso TitanTcpSiso;

// Initialize TCP SISO connection
TitanTcpSiso* titan_tcp_init(const char* host, int port);

// Send integer update
int titan_tcp_send_int(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, int32_t value);

// Send string update
int titan_tcp_send_string(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, const char* str);

// Send raw buffer update
int titan_tcp_send_buffer(TitanTcpSiso* ctx, uint8_t bus, uint16_t reg, uint8_t slot, const void* data, size_t len);

// Receive and parse incoming packet
int titan_tcp_recv(TitanTcpSiso* ctx, uint8_t* bus, uint8_t* opcode, uint16_t* reg, uint8_t* slot, 
                   void* payload, size_t maxLen, size_t* actualLen);

// Cleanup
void titan_tcp_cleanup(TitanTcpSiso* ctx);

#ifdef __cplusplus
}
#endif

#endif // TITAN_TCP_SISO_H
