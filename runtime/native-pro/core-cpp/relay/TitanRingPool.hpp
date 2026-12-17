#ifndef TITAN_RING_POOL_HPP
#define TITAN_RING_POOL_HPP

#include <cstdint>
#include <cstring>
#include <vector>
#include <mutex>

namespace DanpheRelay {

/**
 * Pure C++17 Zero-GC Circular Ring Buffer (0x040A).
 * Supports high-frequency 100Hz-1000Hz Solar/ESP32/CAN telemetry & audio/media frames.
 * Uses drop-oldest policy on overflow so live pipelines never stall.
 */
class TitanRingPool {
public:
    explicit TitanRingPool(size_t capacityBytes = 65536)
        : m_buffer(capacityBytes, 0), m_capacity(capacityBytes),
          m_writeIdx(0), m_readIdx(0), m_usedBytes(0), m_drops(0) {}

    void reset() {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_writeIdx = 0;
        m_readIdx = 0;
        m_usedBytes = 0;
        m_drops = 0;
    }

    /**
     * Push a length-prefixed frame [4B len LE][payload...] into the ring.
     * If insufficient space, drops oldest frame(s) to guarantee zero-stall real-time ingestion.
     */
    bool pushFrame(const uint8_t* data, uint32_t len) {
        if (!data || len == 0 || len + 4 > m_capacity) return false;
        std::lock_guard<std::mutex> lock(m_mutex);

        const size_t needed = static_cast<size_t>(len) + 4;
        while (m_capacity - m_usedBytes < needed) {
            if (!dropOldestInternal()) break;
            m_drops++;
        }

        if (m_capacity - m_usedBytes < needed) return false;

        uint8_t lenHdr[4] = {
            static_cast<uint8_t>(len & 0xFF),
            static_cast<uint8_t>((len >> 8) & 0xFF),
            static_cast<uint8_t>((len >> 16) & 0xFF),
            static_cast<uint8_t>((len >> 24) & 0xFF)
        };
        writeRaw(lenHdr, 4);
        writeRaw(data, len);
        return true;
    }

    /**
     * Pop next length-prefixed frame from the ring into outFrame.
     */
    bool popFrame(std::vector<uint8_t>& outFrame) {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_usedBytes < 4) return false;

        uint8_t lenHdr[4];
        readRaw(lenHdr, 4);
        uint32_t len = static_cast<uint32_t>(lenHdr[0]) |
                       (static_cast<uint32_t>(lenHdr[1]) << 8) |
                       (static_cast<uint32_t>(lenHdr[2]) << 16) |
                       (static_cast<uint32_t>(lenHdr[3]) << 24);

        if (len == 0 || len > m_usedBytes) {
            m_writeIdx = 0;
            m_readIdx = 0;
            m_usedBytes = 0;
            return false;
        }

        outFrame.resize(len);
        readRaw(outFrame.data(), len);
        return true;
    }

    size_t writeIndex() const { std::lock_guard<std::mutex> lock(m_mutex); return m_writeIdx; }
    size_t readIndex() const { std::lock_guard<std::mutex> lock(m_mutex); return m_readIdx; }
    size_t usedBytes() const { std::lock_guard<std::mutex> lock(m_mutex); return m_usedBytes; }
    size_t capacityBytes() const { return m_capacity; }
    uint32_t drops() const { std::lock_guard<std::mutex> lock(m_mutex); return m_drops; }

private:
    std::vector<uint8_t> m_buffer;
    size_t m_capacity;
    size_t m_writeIdx;
    size_t m_readIdx;
    size_t m_usedBytes;
    uint32_t m_drops;
    mutable std::mutex m_mutex;

    void writeRaw(const uint8_t* src, size_t n) {
        size_t first = m_capacity - m_writeIdx;
        if (first > n) first = n;
        std::memcpy(m_buffer.data() + m_writeIdx, src, first);
        if (n > first) {
            std::memcpy(m_buffer.data(), src + first, n - first);
        }
        m_writeIdx = (m_writeIdx + n) % m_capacity;
        m_usedBytes += n;
    }

    void readRaw(uint8_t* dst, size_t n) {
        size_t first = m_capacity - m_readIdx;
        if (first > n) first = n;
        std::memcpy(dst, m_buffer.data() + m_readIdx, first);
        if (n > first) {
            std::memcpy(dst + first, m_buffer.data(), n - first);
        }
        m_readIdx = (m_readIdx + n) % m_capacity;
        m_usedBytes -= n;
    }

    bool dropOldestInternal() {
        if (m_usedBytes < 4) {
            m_writeIdx = m_readIdx = m_usedBytes = 0;
            return false;
        }
        uint8_t lenHdr[4];
        readRaw(lenHdr, 4);
        uint32_t len = static_cast<uint32_t>(lenHdr[0]) |
                       (static_cast<uint32_t>(lenHdr[1]) << 8) |
                       (static_cast<uint32_t>(lenHdr[2]) << 16) |
                       (static_cast<uint32_t>(lenHdr[3]) << 24);
        if (len > m_usedBytes) {
            m_writeIdx = m_readIdx = m_usedBytes = 0;
            return false;
        }
        m_readIdx = (m_readIdx + len) % m_capacity;
        m_usedBytes -= len;
        return true;
    }
};

} // namespace DanpheRelay

#endif // TITAN_RING_POOL_HPP
