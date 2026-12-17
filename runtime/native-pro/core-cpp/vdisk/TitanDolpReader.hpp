#ifndef TITAN_DOLP_READER_HPP
#define TITAN_DOLP_READER_HPP

#include <cstdint>
#include <cstring>
#include <vector>

namespace DanpheVDisk {

struct DolpCapsule {
    uint16_t version = 0;
    uint16_t flags = 0;
    uint16_t componentCount = 0;
    std::vector<uint8_t> layoutBytes;
    std::vector<uint8_t> metaBytes;
    bool valid = false;
};

/**
 * Pure C++17 Universal .dolp (v3) Capsule Reader.
 * Portable across Android, iOS, Desktop (ThorVG), and Embedded/LVGL.
 */
class TitanDolpReader {
public:
    static inline uint16_t readU16LE(const uint8_t* p) {
        return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
    }

    static inline uint32_t readU32LE(const uint8_t* p) {
        return static_cast<uint32_t>(p[0]) |
               (static_cast<uint32_t>(p[1]) << 8) |
               (static_cast<uint32_t>(p[2]) << 16) |
               (static_cast<uint32_t>(p[3]) << 24);
    }

    static DolpCapsule parse(const uint8_t* data, size_t len) {
        DolpCapsule cap;
        if (!data || len < 28) return cap; // 24B header + 4B checksum minimum

        if (data[0] != 'D' || data[1] != 'O' || data[2] != 'L' || data[3] != 'P') {
            return cap;
        }

        const uint16_t ver = readU16LE(data + 4);
        // v3.0 = 33-byte meta tail, v3.1 = 48-byte meta tail. Both are valid
        // capsules; the meta section length is authoritative for the byte count.
        if (ver != 0x0300 && ver != 0x0301) return cap;

        // Verify XOR32 checksum over [0 .. len-4)
        const size_t payloadLen = len - 4;
        uint32_t checksum = 0;
        for (size_t i = 0; i + 4 <= payloadLen; i += 4) {
            checksum ^= readU32LE(data + i);
        }
        const uint32_t expectedChecksum = readU32LE(data + payloadLen);
        if (checksum != expectedChecksum) return cap;

        const uint16_t flags = readU16LE(data + 6);
        const uint16_t compCount = readU16LE(data + 8);
        const uint32_t layoutOffset = readU32LE(data + 10);
        const uint32_t metaOffset = readU32LE(data + 14);
        const uint32_t metaLen = readU32LE(data + 18);

        const size_t layoutLen = static_cast<size_t>(compCount) * 24;
        if (layoutOffset < 24 || static_cast<size_t>(layoutOffset) + layoutLen > payloadLen) {
            return cap;
        }
        if (static_cast<size_t>(metaOffset) + static_cast<size_t>(metaLen) > payloadLen) {
            return cap;
        }

        cap.version = ver;
        cap.flags = flags;
        cap.componentCount = compCount;
        cap.layoutBytes.assign(data + layoutOffset, data + layoutOffset + layoutLen);
        cap.metaBytes.assign(data + metaOffset, data + metaOffset + metaLen);
        cap.valid = true;
        return cap;
    }
};

} // namespace DanpheVDisk

#endif // TITAN_DOLP_READER_HPP
