#ifndef TITAN_MICRO_BUS_ARDUINO_H
#define TITAN_MICRO_BUS_ARDUINO_H

#include <stdint.h>
#include <stdbool.h>
#include <string.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TITAN_SIG_HI 0x54
#define TITAN_SIG_LO 0x42
#define TITAN_SISO_HI 0x53
#define TITAN_SISO_LO 0x49
#define TITAN_DISK_HI 0x54
#define TITAN_DISK_LO 0x44
#define TITAN_REG_HI  0x54
#define TITAN_REG_LO  0x52
#define TITAN_VER    0x02
#define TITAN_HDR_SZ 24
#define TITAN_SISO_SZ 6
#define TITAN_DISK_HDR_SZ 16
#define TITAN_RING_SZ 256

typedef void (*TitanCmdCallback)(uint8_t cmd, uint32_t senderId, const uint8_t* payload, uint16_t len);
typedef void (*TitanSisoCallback)(uint16_t reg, int16_t value);
typedef void (*TitanStreamCallback)(uint8_t channel, uint16_t streamId, const uint8_t* payload, uint16_t len);

typedef struct {
    uint32_t myNodeId;
    TitanCmdCallback callbacks[64]; // Fast array jump table for opcodes 0x00 to 0x3F
    TitanSisoCallback sisoCallback; // 6-byte SISO Register Handler
    TitanStreamCallback streamCallback; // 16-byte Multi-Channel Stream Handler
    uint8_t rxBuffer[TITAN_RING_SZ];
    uint16_t rxHead;
    uint32_t seqNo;
} TitanArduinoBus;

static inline void TitanArduino_Init(TitanArduinoBus* bus, uint32_t nodeId) {
    bus->myNodeId = nodeId;
    bus->rxHead = 0;
    bus->seqNo = 1;
    bus->sisoCallback = NULL;
    bus->streamCallback = NULL;
    memset(bus->callbacks, 0, sizeof(bus->callbacks));
}

static inline void TitanArduino_On(TitanArduinoBus* bus, uint8_t cmd, TitanCmdCallback cb) {
    if (cmd < 64) {
        bus->callbacks[cmd] = cb;
    }
}

/**
 * 🎯 Direct Atomic Bitmask Filter for MCU GPIO / Relays (1 Clock Cycle Bitwise Operation)
 */
static inline uint16_t TitanArduino_ApplyBitmask(uint16_t current, uint16_t mask, uint16_t value) {
    return (current & ~mask) | (value & mask);
}

static inline void TitanArduino_OnSISO(TitanArduinoBus* bus, TitanSisoCallback cb) {
    bus->sisoCallback = cb;
}

static inline void TitanArduino_OnStream(TitanArduinoBus* bus, TitanStreamCallback cb) {
    bus->streamCallback = cb;
}

/**
 * ⚡ Ultra-fast 6-byte SISO packet packing for NodeMCU-to-MCU / PC-to-MCU direct pin control
 */
static inline uint16_t TitanArduino_PackSISO(uint16_t reg, int16_t value, uint8_t* outBuf) {
    outBuf[0] = TITAN_SISO_HI; // 'S'
    outBuf[1] = TITAN_SISO_LO; // 'I'
    outBuf[2] = (reg >> 8) & 0xFF;
    outBuf[3] = reg & 0xFF;
    outBuf[4] = (value >> 8) & 0xFF;
    outBuf[5] = value & 0xFF;
    return TITAN_SISO_SZ;
}

/**
 * 🔗 Outbound 4-byte NAT Registration Ticket for remote MCU peer discovery
 */
static inline uint16_t TitanArduino_PackRegister(TitanArduinoBus* bus, uint8_t* outBuf) {
    outBuf[0] = TITAN_REG_HI; // 'T'
    outBuf[1] = TITAN_REG_LO; // 'R'
    outBuf[2] = (bus->myNodeId >> 8) & 0xFF;
    outBuf[3] = bus->myNodeId & 0xFF;
    return 4;
}

static inline uint16_t TitanArduino_Pack(TitanArduinoBus* bus, uint32_t targetId, uint8_t cmd, const uint8_t* payload, uint16_t len, uint8_t* outBuf) {
    outBuf[0] = TITAN_SIG_HI;
    outBuf[1] = TITAN_SIG_LO;
    outBuf[2] = TITAN_VER;
    outBuf[3] = cmd;

    // Sender ID (Big Endian)
    outBuf[4] = (bus->myNodeId >> 24) & 0xFF;
    outBuf[5] = (bus->myNodeId >> 16) & 0xFF;
    outBuf[6] = (bus->myNodeId >> 8) & 0xFF;
    outBuf[7] = bus->myNodeId & 0xFF;

    // Target ID (Big Endian)
    outBuf[8] = (targetId >> 24) & 0xFF;
    outBuf[9] = (targetId >> 16) & 0xFF;
    outBuf[10] = (targetId >> 8) & 0xFF;
    outBuf[11] = targetId & 0xFF;

    // Payload Len
    outBuf[12] = (len >> 24) & 0xFF;
    outBuf[13] = (len >> 16) & 0xFF;
    outBuf[14] = (len >> 8) & 0xFF;
    outBuf[15] = len & 0xFF;

    // Seq No
    outBuf[16] = (bus->seqNo >> 24) & 0xFF;
    outBuf[17] = (bus->seqNo >> 16) & 0xFF;
    outBuf[18] = (bus->seqNo >> 8) & 0xFF;
    outBuf[19] = bus->seqNo++ & 0xFF;

    outBuf[20] = 0; // Session ID Hi
    outBuf[21] = 0; // Session ID Lo
    outBuf[22] = 0; // Flags
    outBuf[23] = 0xAA; // Checksum

    if (payload != NULL && len > 0) {
        memcpy(&outBuf[TITAN_HDR_SZ], payload, len);
    }
    return TITAN_HDR_SZ + len;
}

static inline void TitanArduino_Feed(TitanArduinoBus* bus, const uint8_t* bytes, uint16_t len) {
    for (uint16_t i = 0; i < len; i++) {
        if (bus->rxHead >= TITAN_RING_SZ) bus->rxHead = 0;
        bus->rxBuffer[bus->rxHead++] = bytes[i];

        // 1. Fast 6-Byte SISO packet detection ('SI' = 0x53, 0x49)
        if (bus->rxHead >= TITAN_SISO_SZ && bus->rxBuffer[0] == TITAN_SISO_HI && bus->rxBuffer[1] == TITAN_SISO_LO) {
            uint16_t reg = ((uint16_t)bus->rxBuffer[2] << 8) | (uint16_t)bus->rxBuffer[3];
            int16_t val = (int16_t)(((uint16_t)bus->rxBuffer[4] << 8) | (uint16_t)bus->rxBuffer[5]);
            if (bus->sisoCallback != NULL) {
                bus->sisoCallback(reg, val);
            }
            bus->rxHead = 0;
            continue;
        }

        // 2. 16-Byte Multi-Channel Stream packet detection ('TD' = 0x54, 0x44)
        if (bus->rxHead >= TITAN_DISK_HDR_SZ && bus->rxBuffer[0] == TITAN_DISK_HI && bus->rxBuffer[1] == TITAN_DISK_LO) {
            uint8_t channel = bus->rxBuffer[2];
            uint16_t sId = ((uint16_t)bus->rxBuffer[8] << 8) | (uint16_t)bus->rxBuffer[9];
            uint16_t pLen = ((uint16_t)bus->rxBuffer[10] << 8) | (uint16_t)bus->rxBuffer[11];
            uint16_t total = TITAN_DISK_HDR_SZ + pLen;
            if (bus->rxHead >= total) {
                if (bus->streamCallback != NULL) {
                    bus->streamCallback(channel, sId, &bus->rxBuffer[TITAN_DISK_HDR_SZ], pLen);
                }
                bus->rxHead = 0;
                continue;
            }
        }

        // 3. 24-Byte Macro packet detection ('TB' = 0x54, 0x42)
        if (bus->rxHead >= TITAN_HDR_SZ && bus->rxBuffer[0] == TITAN_SIG_HI && bus->rxBuffer[1] == TITAN_SIG_LO) {
            uint8_t cmd = bus->rxBuffer[3];
            uint16_t pLen = (bus->rxBuffer[14] << 8) | bus->rxBuffer[15];
            uint16_t total = TITAN_HDR_SZ + pLen;

            if (bus->rxHead >= total) {
                uint32_t sender = ((uint32_t)bus->rxBuffer[4] << 24) |
                                  ((uint32_t)bus->rxBuffer[5] << 16) |
                                  ((uint32_t)bus->rxBuffer[6] << 8) |
                                  (uint32_t)bus->rxBuffer[7];

                if (cmd < 32 && bus->callbacks[cmd] != NULL) {
                    bus->callbacks[cmd](cmd, sender, &bus->rxBuffer[TITAN_HDR_SZ], pLen);
                }
                bus->rxHead = 0; // Reset after packet
                continue;
            }
        }

        // Resync if leading bytes don't match any known signature
        if (bus->rxHead >= 2) {
            bool isSiso = (bus->rxBuffer[0] == TITAN_SISO_HI && bus->rxBuffer[1] == TITAN_SISO_LO);
            bool isMacro = (bus->rxBuffer[0] == TITAN_SIG_HI && bus->rxBuffer[1] == TITAN_SIG_LO);
            bool isDisk = (bus->rxBuffer[0] == TITAN_DISK_HI && bus->rxBuffer[1] == TITAN_DISK_LO);
            if (!isSiso && !isMacro && !isDisk) {
                bus->rxHead = 0; // Resync
            }
        }
    }
}

static inline uint16_t TitanArduino_ReportError(TitanArduinoBus* bus, uint16_t errorCode, uint8_t severity, uint8_t* outBuf) {
    // Pure 24-byte zero-allocation error packet!
    // targetId holds numeric errorCode, cmd is 0xFF (TITAN_CMD_ERROR)
    return TitanArduino_Pack(bus, (uint32_t)errorCode, 0xFF, NULL, 0, outBuf);
}

#ifdef __cplusplus
}
#endif

#endif // TITAN_MICRO_BUS_ARDUINO_H
