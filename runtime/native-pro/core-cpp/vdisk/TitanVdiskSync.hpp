#ifndef TITAN_VDISK_SYNC_HPP
#define TITAN_VDISK_SYNC_HPP

#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <unordered_map>
#include <fstream>
#include <mutex>
#include <cstdio>
#include "TitanMediaDisk.hpp"

namespace DanpheVDisk {

constexpr uint8_t VS_MAGIC_0      = 'V';
constexpr uint8_t VS_MAGIC_1      = 'S';
constexpr uint8_t VS_DELTA_HEAD   = 0x01; // Peer advertises (scope, maxMediaId, tail)
constexpr uint8_t VS_CHUNK_REQ    = 0x02; // Peer requests (mediaId, offset, chunkSize)
constexpr uint8_t VS_CHUNK_DATA   = 0x03; // Peer streams 64KB raw binary chunk
constexpr uint8_t VS_CHUNK_ACK    = 0x04; // Peer acknowledges (mediaId, nextOffset, done)
constexpr uint32_t VS_CHUNK_BYTES = 65536; // 64 KB SHAREit-style raw chunk

struct VdiskSyncRxResult {
    bool handled = false;
    bool completed = false;
    uint32_t remoteMediaId = 0;
    uint32_t localMediaId = 0;
    uint32_t nextOffset = 0;
    std::string completedName;
    std::vector<uint8_t> replyFrame; // Optional immediate reply frame (e.g. VS_CHUNK_DATA or VS_CHUNK_ACK)
};

/**
 * Pure C++17 SHAREit-Fast 64 KB Binary SISO VDisk Streamer.
 * - Zero-JSON, Zero-Base64, Constant <= 128 KB RAM even for 100 MB videos.
 * - Fail-Closed C++ Privacy Firewall: VIS_PRIVATE blobs are NEVER advertised or served.
 * - Supports Delta-Only Sync & Auto-Resume on Wi-Fi drop.
 */
class TitanVdiskSync {
public:
    void init(const std::string& tempDir) {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_tempDir = tempDir;
    }

    /**
     * Build a compact Delta-Head beacon frame for a given tail (only public/direct blobs).
     */
    static std::vector<uint8_t> buildDeltaHeadFrame(const TitanMediaDisk& disk, const std::string& rawTail,
                                                    bool includeDirect = false) {
        std::string tail = TitanMediaDisk::sanitizeToken(rawTail);
        auto items = disk.listSyncable(tail, 0, includeDirect);
        uint32_t maxId = items.empty() ? 0 : items.back().mediaId;
        uint8_t scope = items.empty() ? VIS_PUBLIC : items.back().scope;

        std::vector<uint8_t> f;
        f.reserve(10 + tail.size());
        f.push_back(VS_MAGIC_0);
        f.push_back(VS_MAGIC_1);
        f.push_back(VS_DELTA_HEAD);
        f.push_back(scope);
        appendU32(f, maxId);
        appendU16(f, static_cast<uint16_t>(tail.size()));
        f.insert(f.end(), tail.begin(), tail.end());
        return f;
    }

    /**
     * Build a Chunk Request frame (supports resume from any offset).
     */
    static std::vector<uint8_t> buildChunkReqFrame(uint32_t mediaId, uint32_t offset, uint32_t chunkSize = VS_CHUNK_BYTES) {
        std::vector<uint8_t> f;
        f.reserve(16);
        f.push_back(VS_MAGIC_0);
        f.push_back(VS_MAGIC_1);
        f.push_back(VS_CHUNK_REQ);
        f.push_back(0);
        appendU32(f, mediaId);
        appendU32(f, offset);
        appendU32(f, chunkSize);
        return f;
    }

    /**
     * Build a raw 64 KB Chunk Data frame directly from disk.
     * Enforces Fail-Closed Privacy Firewall: returns empty vector if blob is VIS_PRIVATE!
     */
    static std::vector<uint8_t> buildChunkDataFrame(TitanMediaDisk& disk, uint32_t mediaId,
                                                    uint32_t offset, uint32_t maxChunk = VS_CHUNK_BYTES) {
        std::vector<uint8_t> chunkBuf(maxChunk > VS_CHUNK_BYTES ? VS_CHUNK_BYTES : maxChunk);
        uint32_t totalSize = 0;
        uint8_t scope = VIS_PRIVATE;
        std::string name;
        size_t got = disk.readChunkById(mediaId, offset, chunkBuf.data(), chunkBuf.size(),
                                        false /* allowPrivate = FALSE: C++ firewall! */,
                                        &totalSize, &scope, &name);
        if (got == 0 || scope == VIS_PRIVATE) return {};

        std::vector<uint8_t> f;
        f.reserve(24 + name.size() + got);
        f.push_back(VS_MAGIC_0);
        f.push_back(VS_MAGIC_1);
        f.push_back(VS_CHUNK_DATA);
        f.push_back(scope);
        appendU32(f, mediaId);
        appendU32(f, totalSize);
        appendU32(f, offset);
        appendU32(f, static_cast<uint32_t>(got));
        appendU16(f, static_cast<uint16_t>(name.size()));
        f.insert(f.end(), name.begin(), name.end());
        f.insert(f.end(), chunkBuf.begin(), chunkBuf.begin() + static_cast<long>(got));
        uint8_t csum = computeXor(f.data(), f.size());
        f.push_back(csum);
        return f;
    }

    /**
     * Process an incoming 'VS' binary frame from a LAN peer or Relay server.
     * - On VS_CHUNK_REQ: reads next 64KB chunk (if non-private) and sets replyFrame = VS_CHUNK_DATA.
     * - On VS_CHUNK_DATA: writes chunk to temp .part file (supporting resume), commits to media.vdisk when complete,
     *   and sets replyFrame = VS_CHUNK_ACK (or next VS_CHUNK_REQ).
     */
    VdiskSyncRxResult handleFrame(TitanMediaDisk& disk, const uint8_t* frame, size_t len) {
        VdiskSyncRxResult res;
        if (!frame || len < 8 || frame[0] != VS_MAGIC_0 || frame[1] != VS_MAGIC_1) return res;
        uint8_t type = frame[2];

        if (type == VS_CHUNK_REQ && len >= 16) {
            uint32_t mediaId   = readU32(frame + 4);
            uint32_t offset    = readU32(frame + 8);
            uint32_t chunkSize = readU32(frame + 12);
            res.handled = true;
            res.remoteMediaId = mediaId;
            res.replyFrame = buildChunkDataFrame(disk, mediaId, offset, chunkSize);
            return res;
        }

        if (type == VS_CHUNK_DATA && len >= 23) {
            // Verify trailing XOR checksum
            uint8_t expected = frame[len - 1];
            uint8_t actual = computeXor(frame, len - 1);
            if (expected != actual) return res;

            uint8_t  scope     = frame[3];
            uint32_t mediaId   = readU32(frame + 4);
            uint32_t totalSize = readU32(frame + 8);
            uint32_t offset    = readU32(frame + 12);
            uint32_t chunkLen  = readU32(frame + 16);
            uint16_t nameLen   = readU16(frame + 20);
            if (22ULL + nameLen + chunkLen + 1ULL > len) return res;

            std::string name(reinterpret_cast<const char*>(frame + 22), nameLen);
            const uint8_t* payload = frame + 22 + nameLen;

            std::lock_guard<std::mutex> lock(m_mutex);
            std::string partPath = (m_tempDir.empty() ? "." : m_tempDir) + "/vs_rx_" + std::to_string(mediaId) + ".part";
            std::fstream part;
            if (offset == 0) {
                part.open(partPath, std::ios::binary | std::ios::out | std::ios::trunc);
            } else {
                part.open(partPath, std::ios::binary | std::ios::in | std::ios::out);
                if (!part.is_open()) {
                    part.open(partPath, std::ios::binary | std::ios::out);
                }
            }
            if (!part.is_open()) return res;
            part.seekp(static_cast<std::streamoff>(offset));
            part.write(reinterpret_cast<const char*>(payload), static_cast<std::streamsize>(chunkLen));
            part.flush();
            part.close();

            uint32_t nextOff = offset + chunkLen;
            m_rxOffsets[mediaId] = nextOff;
            res.handled = true;
            res.remoteMediaId = mediaId;
            res.nextOffset = nextOff;

            if (nextOff >= totalSize) {
                uint32_t localId = disk.putFromTempFile(name, partPath, scope == VIS_PRIVATE ? VIS_PUBLIC : scope);
                std::remove(partPath.c_str());
                m_rxOffsets.erase(mediaId);
                res.completed = (localId > 0);
                res.localMediaId = localId;
                res.completedName = name;
                res.replyFrame = buildAckFrame(mediaId, nextOff, 1);
            } else {
                res.replyFrame = buildChunkReqFrame(mediaId, nextOff, VS_CHUNK_BYTES);
            }
            return res;
        }

        if (type == VS_DELTA_HEAD && len >= 10) {
            uint8_t scope = frame[3];
            if (scope == VIS_PRIVATE) return res;
            uint32_t remoteMaxId = readU32(frame + 4);
            uint16_t tailLen = readU16(frame + 8);
            if (remoteMaxId == 0 || 10ULL + tailLen > len) return res;
            std::string tail(reinterpret_cast<const char*>(frame + 10), tailLen);
            std::string localName;
            uint32_t localMaxId = 0;
            bool hasLocal = disk.getLatestByTail(tail, localName, localMaxId, -1);
            res.handled = true;
            res.remoteMediaId = remoteMaxId;
            if (!hasLocal || remoteMaxId > localMaxId) {
                uint32_t resumeOff = getResumeOffset(remoteMaxId);
                res.replyFrame = buildChunkReqFrame(remoteMaxId, resumeOff, VS_CHUNK_BYTES);
            }
            return res;
        }

        return res;
    }

    uint32_t getResumeOffset(uint32_t remoteMediaId) const {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_rxOffsets.find(remoteMediaId);
        return (it == m_rxOffsets.end()) ? 0 : it->second;
    }

private:
    std::string m_tempDir;
    std::unordered_map<uint32_t, uint32_t> m_rxOffsets;
    mutable std::mutex m_mutex;

    static std::vector<uint8_t> buildAckFrame(uint32_t mediaId, uint32_t nextOffset, uint8_t doneFlag) {
        std::vector<uint8_t> f;
        f.reserve(12);
        f.push_back(VS_MAGIC_0);
        f.push_back(VS_MAGIC_1);
        f.push_back(VS_CHUNK_ACK);
        f.push_back(doneFlag);
        appendU32(f, mediaId);
        appendU32(f, nextOffset);
        return f;
    }

    static void appendU16(std::vector<uint8_t>& v, uint16_t x) {
        v.push_back(static_cast<uint8_t>(x & 0xFF));
        v.push_back(static_cast<uint8_t>((x >> 8) & 0xFF));
    }

    static void appendU32(std::vector<uint8_t>& v, uint32_t x) {
        v.push_back(static_cast<uint8_t>(x & 0xFF));
        v.push_back(static_cast<uint8_t>((x >> 8) & 0xFF));
        v.push_back(static_cast<uint8_t>((x >> 16) & 0xFF));
        v.push_back(static_cast<uint8_t>((x >> 24) & 0xFF));
    }

    static uint16_t readU16(const uint8_t* p) {
        return static_cast<uint16_t>(p[0] | (static_cast<uint16_t>(p[1]) << 8));
    }

    static uint32_t readU32(const uint8_t* p) {
        return static_cast<uint32_t>(p[0]) |
               (static_cast<uint32_t>(p[1]) << 8) |
               (static_cast<uint32_t>(p[2]) << 16) |
               (static_cast<uint32_t>(p[3]) << 24);
    }

    static uint8_t computeXor(const uint8_t* p, size_t n) {
        uint8_t s = 0x5A;
        for (size_t i = 0; i < n; ++i) s ^= p[i];
        return s;
    }
};

} // namespace DanpheVDisk

#endif // TITAN_VDISK_SYNC_HPP
