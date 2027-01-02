#ifndef TITAN_MEDIA_DISK_HPP
#define TITAN_MEDIA_DISK_HPP

#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <unordered_map>
#include <mutex>
#include <fstream>
#include <chrono>
#include <algorithm>
#include <cstdio>

namespace DanpheVDisk {

constexpr uint8_t MEDIA_MAGIC        = 0xBE;
constexpr uint8_t MEDIA_FLAG_ACTIVE  = 0x01;
constexpr uint8_t MEDIA_FLAG_DELETED = 0x02;
constexpr uint8_t MEDIA_FLAG_PUBLIC  = 0x04; // Shareable to friends/LAN/Relay
constexpr uint8_t MEDIA_FLAG_DIRECT  = 0x08; // Direct peer/group chat scope
constexpr uint8_t MEDIA_FLAG_DIRTY   = 0x10; // Pending offline-first SISO sync

constexpr uint8_t VIS_PRIVATE = 0; // Default Fail-Closed (never leaves device)
constexpr uint8_t VIS_PUBLIC  = 1; // Public profile / feed / SHAREit share
constexpr uint8_t VIS_DIRECT  = 2; // Direct peer / group chat

#pragma pack(push, 1)
struct MediaBlobHeader {
    uint8_t  magic;       // 0xBE
    uint8_t  checksum;    // XOR checksum of header + name + head of data
    uint8_t  flags;       // Bit 0: Active, Bit 1: Deleted, Bit 2: Public, Bit 3: Direct, Bit 4: Dirty
    uint8_t  reserved;    // 0
    uint32_t mediaId;     // Unique monotonically increasing media ID (>0)
    uint32_t timestamp;   // Creation/update Unix epoch seconds
    uint16_t nameLen;     // Byte length of asset name (1..65535)
    uint16_t pad;         // Alignment padding (0)
    uint32_t dataLen;     // Raw binary payload byte length
    uint32_t crcExt;      // Reserved for future CRC32 / flags (0)
};
#pragma pack(pop)

struct MediaEntryMeta {
    uint64_t offset;
    uint32_t mediaId;
    uint32_t dataLen;
    uint16_t nameLen;
    uint32_t timestamp;
    uint64_t lastAccessSeq;
    uint8_t  flags;
    std::string tail;
};

struct MediaTailItem {
    uint32_t mediaId;
    uint32_t dataLen;
    uint32_t timestamp;
    uint8_t  scope;
    std::string name;
    std::string tail;
};

struct MediaIndexStats {
    uint32_t totalCount = 0;
    uint32_t imageCount = 0;
    uint32_t videoCount = 0;
    uint32_t musicCount = 0;
    uint32_t otherCount = 0;
    uint32_t privateCount = 0;
    uint32_t publicCount = 0;
    uint32_t directCount = 0;
    uint32_t latestMediaId = 0;
    std::string latestName;
};

/**
 * Pure C++17 Single-File Packed Virtual Media Disk (media.vdisk).
 * Zero-JSON, Zero-SQL, O(1) RAM offset index, LRU Quota Eviction & Auto-Compaction.
 * Portable across Android NDK, Windows Desktop, Linux, and Embedded LVGL.
 */
class TitanMediaDisk {
public:
    bool init(const std::string& filePath, uint64_t maxQuotaBytes = 64ULL * 1024ULL * 1024ULL) {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_file.is_open()) m_file.close();
        m_filePath = filePath;
        m_maxQuotaBytes = maxQuotaBytes;
        m_nameIndex.clear();
        m_idToName.clear();
        m_activeBytes = 0;
        m_deadBytes = 0;
        m_fileSize = 0;
        m_nextMediaId = 1;
        m_accessSeq = 1;
        rebuildIndexInternal();
        ensureOpenInternal();
        return true;
    }

    ~TitanMediaDisk() {
        if (m_file.is_open()) m_file.close();
    }

    void setMaxQuotaBytes(uint64_t maxQuotaBytes) {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_maxQuotaBytes = maxQuotaBytes;
        evictLruIfNeededInternal("");
        maybeAutoCompactInternal();
    }

    void setAutoCompactThreshold(uint64_t minDeadBytes, uint8_t deadPercent = 40) {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_autoCompactMinDeadBytes = minDeadBytes;
        m_autoCompactPercent = deadPercent > 95 ? 95 : deadPercent;
    }

    uint32_t putBlob(const std::string& name, const uint8_t* data, size_t len, uint8_t scope = VIS_PRIVATE) {
        if (name.empty() || name.size() > 65535 || !data || len == 0) return 0;
        std::lock_guard<std::mutex> lock(m_mutex);
        return putBlobLocked(name, data, len, scope, extractTailFromName(name));
    }

    /**
     * Auto-names as <scope>/<ownerId>/<type>-<id>-<tail>.<ext> (e.g. public/094b7d18ac9563ae/image-5-profile.jpg)
     * when ownerId is provided (collision-free across devices), falling back to <scope>/<type>-<id>-<tail>.<ext>.
     * Default scope is VIS_PRIVATE (fail-closed). Returns monotonic mediaId (>0).
     */
    uint32_t putWithTail(const std::string& mediaType, const std::string& rawTail, const std::string& ext,
                         const uint8_t* data, size_t len, uint8_t scope = VIS_PRIVATE,
                         std::string* outFullName = nullptr, const std::string& rawOwnerId = "",
                         bool replaceExisting = false) {
        if (!data || len == 0) return 0;
        std::lock_guard<std::mutex> lock(m_mutex);
        std::string safeType  = sanitizeToken(mediaType.empty() ? "image" : mediaType);
        std::string safeTail  = sanitizeToken(rawTail.empty() ? "media" : rawTail);
        std::string safeExt   = sanitizeToken(ext);
        std::string safeOwner = rawOwnerId.empty() ? "" : sanitizeToken(rawOwnerId);
        uint32_t nextId = m_nextMediaId;
        std::string ownerSeg = safeOwner.empty() ? "" : (safeOwner + "/");
        if (replaceExisting && !safeOwner.empty()) {
            std::string matchSeg = "/" + ownerSeg;
            for (auto it = m_nameIndex.begin(); it != m_nameIndex.end(); ) {
                if (it->second.tail == safeTail && it->first.find(matchSeg) != std::string::npos) {
                    uint64_t oldRec = markDeletedAtOffset(it->second.offset);
                    m_deadBytes += oldRec;
                    if (m_activeBytes >= oldRec) m_activeBytes -= oldRec;
                    m_idToName.erase(it->second.mediaId);
                    it = m_nameIndex.erase(it);
                } else {
                    ++it;
                }
            }
        }
        std::string fullName = std::string(scopePrefix(scope)) + "/" + ownerSeg + safeType + "-" +
                               std::to_string(nextId) + "-" + safeTail +
                               (safeExt.empty() ? "" : ("." + safeExt));
        uint32_t id = putBlobLocked(fullName, data, len, scope, safeTail);
        if (id > 0 && outFullName) *outFullName = fullName;
        return id;
    }

    /**
     * Zero-RAM streaming commit from a temp file (64 KB buffer) into media.vdisk.
     */
    uint32_t putFromTempFile(const std::string& name, const std::string& tempFilePath, uint8_t scope = VIS_PUBLIC) {
        if (name.empty() || name.size() > 65535 || tempFilePath.empty()) return 0;
        std::ifstream src(tempFilePath, std::ios::binary | std::ios::ate);
        if (!src.is_open()) return 0;
        std::streamsize total = src.tellg();
        if (total <= 0) return 0;
        src.seekg(0, std::ios::beg);

        std::lock_guard<std::mutex> lock(m_mutex);
        if (!ensureOpenInternal()) return 0;

        auto it = m_nameIndex.find(name);
        if (it != m_nameIndex.end()) {
            uint64_t oldRec = markDeletedAtOffset(it->second.offset);
            m_deadBytes += oldRec;
            if (m_activeBytes >= oldRec) m_activeBytes -= oldRec;
            m_idToName.erase(it->second.mediaId);
            m_nameIndex.erase(it);
        }

        uint64_t newRecBytes = sizeof(MediaBlobHeader) + name.size() + static_cast<uint64_t>(total);
        if (m_maxQuotaBytes > 0 && newRecBytes < m_maxQuotaBytes) {
            evictLruIfNeededInternal(name, newRecBytes);
        }

        uint8_t headSample[64]{};
        src.read(reinterpret_cast<char*>(headSample), std::min<std::streamsize>(64, total));
        std::streamsize headRead = src.gcount();
        src.clear();
        src.seekg(0, std::ios::beg);

        m_file.clear();
        m_file.seekp(0, std::ios::end);
        uint64_t writeOffset = static_cast<uint64_t>(m_file.tellp());

        uint32_t id = m_nextMediaId++;
        uint8_t flags = scopeToFlags(scope) | MEDIA_FLAG_ACTIVE;
        MediaBlobHeader hdr{};
        hdr.magic = MEDIA_MAGIC;
        hdr.flags = flags;
        hdr.mediaId = id;
        hdr.timestamp = currentEpoch();
        hdr.nameLen = static_cast<uint16_t>(name.size());
        hdr.dataLen = static_cast<uint32_t>(total);
        hdr.checksum = computeChecksum(hdr, name, headSample, static_cast<size_t>(headRead));

        m_file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
        m_file.write(name.data(), hdr.nameLen);
        std::vector<char> chunk(65536);
        while (src) {
            src.read(chunk.data(), static_cast<std::streamsize>(chunk.size()));
            std::streamsize got = src.gcount();
            if (got > 0) m_file.write(chunk.data(), got);
        }
        m_file.flush();

        m_fileSize = writeOffset + newRecBytes;
        m_activeBytes += newRecBytes;
        m_nameIndex[name] = MediaEntryMeta{
            writeOffset, id, hdr.dataLen, hdr.nameLen, hdr.timestamp, ++m_accessSeq, flags, extractTailFromName(name)
        };
        m_idToName[id] = name;
        maybeAutoCompactInternal();
        return id;
    }

    bool setScopeById(uint32_t mediaId, uint8_t newScope) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto idIt = m_idToName.find(mediaId);
        if (idIt == m_idToName.end()) return false;
        auto it = m_nameIndex.find(idIt->second);
        if (it == m_nameIndex.end() || !ensureOpenInternal()) return false;

        uint8_t newFlags = (it->second.flags & ~(MEDIA_FLAG_PUBLIC | MEDIA_FLAG_DIRECT)) | scopeToFlags(newScope);
        if (newScope != VIS_PRIVATE) newFlags |= MEDIA_FLAG_DIRTY;
        m_file.clear();
        m_file.seekg(static_cast<std::streamoff>(it->second.offset));
        MediaBlobHeader hdr{};
        if (!m_file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr)) || hdr.magic != MEDIA_MAGIC) return false;
        hdr.flags = newFlags;
        m_file.seekp(static_cast<std::streamoff>(it->second.offset));
        m_file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
        m_file.flush();
        it->second.flags = newFlags;
        return true;
    }

    bool getLatestByTail(const std::string& rawTail, std::string& outName, uint32_t& outMediaId,
                         int scopeFilter = -1, const std::string& rawOwnerFilter = "") const {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::string tail = sanitizeToken(rawTail);
        std::string ownerSeg = rawOwnerFilter.empty() ? "" : ("/" + sanitizeToken(rawOwnerFilter) + "/");
        uint32_t bestId = 0;
        std::string bestName;
        for (const auto& kv : m_nameIndex) {
            if (kv.second.tail != tail) continue;
            if (!ownerSeg.empty() && kv.first.find(ownerSeg) == std::string::npos) continue;
            if (scopeFilter >= 0 && flagsToScope(kv.second.flags) != static_cast<uint8_t>(scopeFilter)) continue;
            if (kv.second.mediaId > bestId) {
                bestId = kv.second.mediaId;
                bestName = kv.first;
            }
        }
        if (bestId == 0) return false;
        outMediaId = bestId;
        outName = bestName;
        return true;
    }

    std::vector<MediaTailItem> listByTail(const std::string& rawTail, size_t limit = 50, int scopeFilter = -1) const {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::string tail = sanitizeToken(rawTail);
        std::vector<MediaTailItem> out;
        for (const auto& kv : m_nameIndex) {
            if (!tail.empty() && kv.second.tail != tail) continue;
            uint8_t sc = flagsToScope(kv.second.flags);
            if (scopeFilter >= 0 && sc != static_cast<uint8_t>(scopeFilter)) continue;
            out.push_back(MediaTailItem{kv.second.mediaId, kv.second.dataLen, kv.second.timestamp, sc, kv.first, kv.second.tail});
        }
        std::sort(out.begin(), out.end(), [](const MediaTailItem& a, const MediaTailItem& b) {
            return a.mediaId > b.mediaId; // Newest first
        });
        if (limit > 0 && out.size() > limit) out.resize(limit);
        return out;
    }

    bool removeBlobById(uint32_t mediaId) {
        std::string name;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto it = m_idToName.find(mediaId);
            if (it == m_idToName.end()) return false;
            name = it->second;
        }
        return removeBlob(name);
    }

    /**
     * Zero-RAM 64 KB chunk reader with Fail-Closed Privacy Firewall.
     * Refuses VIS_PRIVATE blobs unless allowPrivate == true (local-only caller).
     */
    size_t readChunkById(uint32_t mediaId, uint32_t offset, uint8_t* outBuf, size_t maxLen,
                         bool allowPrivate = false, uint32_t* outTotalSize = nullptr,
                         uint8_t* outScope = nullptr, std::string* outName = nullptr) {
        if (!outBuf || maxLen == 0) return 0;
        std::lock_guard<std::mutex> lock(m_mutex);
        auto idIt = m_idToName.find(mediaId);
        if (idIt == m_idToName.end()) return 0;
        auto it = m_nameIndex.find(idIt->second);
        if (it == m_nameIndex.end()) return 0;
        uint8_t sc = flagsToScope(it->second.flags);
        if (sc == VIS_PRIVATE && !allowPrivate) return 0; // C++ Privacy Firewall!
        if (offset >= it->second.dataLen) return 0;
        if (!ensureOpenInternal()) return 0;

        uint32_t remaining = it->second.dataLen - offset;
        size_t toRead = std::min<size_t>(maxLen, remaining);
        uint64_t diskPos = it->second.offset + sizeof(MediaBlobHeader) + it->second.nameLen + offset;
        m_file.clear();
        m_file.seekg(static_cast<std::streamoff>(diskPos));
        if (!m_file.read(reinterpret_cast<char*>(outBuf), static_cast<std::streamsize>(toRead))) return 0;
        it->second.lastAccessSeq = ++m_accessSeq;
        if (outTotalSize) *outTotalSize = it->second.dataLen;
        if (outScope) *outScope = sc;
        if (outName) *outName = idIt->second;
        return static_cast<size_t>(m_file.gcount());
    }

    /**
     * Lists ONLY network-syncable blobs (VIS_PUBLIC or VIS_DIRECT) with mediaId > minMediaId.
     * VIS_PRIVATE blobs are strictly excluded by C++ firewall.
     */
    std::vector<MediaTailItem> listSyncable(const std::string& rawTail, uint32_t minMediaId = 0, bool includeDirect = false) const {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::string tail = sanitizeToken(rawTail);
        std::vector<MediaTailItem> out;
        for (const auto& kv : m_nameIndex) {
            uint8_t sc = flagsToScope(kv.second.flags);
            if (sc == VIS_PRIVATE) continue;
            if (sc == VIS_DIRECT && !includeDirect) continue;
            if (kv.second.mediaId <= minMediaId) continue;
            if (!tail.empty() && kv.second.tail != tail) continue;
            out.push_back(MediaTailItem{kv.second.mediaId, kv.second.dataLen, kv.second.timestamp, sc, kv.first, kv.second.tail});
        }
        std::sort(out.begin(), out.end(), [](const MediaTailItem& a, const MediaTailItem& b) {
            return a.mediaId < b.mediaId; // Oldest missing first for ordered sync
        });
        return out;
    }

    static std::string extractTailFromName(const std::string& fullName) {
        size_t slash = fullName.find_last_of('/');
        std::string base = (slash == std::string::npos) ? fullName : fullName.substr(slash + 1);
        size_t dot = base.find_last_of('.');
        if (dot != std::string::npos) base = base.substr(0, dot);
        size_t dash1 = base.find('-');
        if (dash1 == std::string::npos) return base;
        size_t dash2 = base.find('-', dash1 + 1);
        if (dash2 == std::string::npos) return base;
        return base.substr(dash2 + 1);
    }

    static std::string sanitizeToken(const std::string& raw) {
        std::string out;
        out.reserve(raw.size());
        for (char c : raw) {
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                (c >= '0' && c <= '9') || c == '_') {
                out.push_back(c);
            } else if (c == '-' || c == ' ') {
                out.push_back('_');
            }
        }
        return out;
    }

    static uint8_t scopeToFlags(uint8_t scope) {
        if (scope == VIS_PUBLIC) return MEDIA_FLAG_PUBLIC;
        if (scope == VIS_DIRECT) return MEDIA_FLAG_DIRECT;
        return 0;
    }

    static uint8_t flagsToScope(uint8_t flags) {
        if (flags & MEDIA_FLAG_PUBLIC) return VIS_PUBLIC;
        if (flags & MEDIA_FLAG_DIRECT) return VIS_DIRECT;
        return VIS_PRIVATE;
    }

    static const char* scopePrefix(uint8_t scope) {
        if (scope == VIS_PUBLIC) return "public";
        if (scope == VIS_DIRECT) return "direct";
        return "private";
    }

    bool getBlobByName(const std::string& name, std::vector<uint8_t>& outData, uint32_t* outMediaId = nullptr) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_nameIndex.find(name);
        if (it == m_nameIndex.end()) return false;
        if (!readBlobAtInternal(it->second.offset, outData)) return false;
        it->second.lastAccessSeq = ++m_accessSeq;
        if (outMediaId) *outMediaId = it->second.mediaId;
        return true;
    }

    bool getBlobById(uint32_t mediaId, std::vector<uint8_t>& outData, std::string* outName = nullptr) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto idIt = m_idToName.find(mediaId);
        if (idIt == m_idToName.end()) return false;
        auto it = m_nameIndex.find(idIt->second);
        if (it == m_nameIndex.end()) return false;
        if (!readBlobAtInternal(it->second.offset, outData)) return false;
        it->second.lastAccessSeq = ++m_accessSeq;
        if (outName) *outName = idIt->second;
        return true;
    }

    bool hasBlob(const std::string& name) const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_nameIndex.find(name) != m_nameIndex.end();
    }

    bool removeBlob(const std::string& name) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_nameIndex.find(name);
        if (it == m_nameIndex.end()) return false;
        if (!ensureOpenInternal()) return false;

        uint64_t recBytes = markDeletedAtOffset(it->second.offset);
        m_file.flush();
        m_deadBytes += recBytes;
        if (m_activeBytes >= recBytes) m_activeBytes -= recBytes;
        m_idToName.erase(it->second.mediaId);
        m_nameIndex.erase(it);
        maybeAutoCompactInternal();
        return true;
    }

    bool compact() {
        std::lock_guard<std::mutex> lock(m_mutex);
        return compactInternal();
    }

    size_t count() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_nameIndex.size();
    }

    uint64_t activeBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_activeBytes;
    }

    uint64_t deadBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_deadBytes;
    }

    uint64_t fileSizeBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_fileSize;
    }

    uint64_t maxQuotaBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_maxQuotaBytes;
    }

    MediaIndexStats getIndexStats() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        MediaIndexStats s;
        s.totalCount = static_cast<uint32_t>(m_nameIndex.size());
        for (const auto& kv : m_nameIndex) {
            const std::string& name = kv.first;
            const MediaEntryMeta& meta = kv.second;
            uint8_t sc = flagsToScope(meta.flags);
            if (sc == VIS_PUBLIC) ++s.publicCount;
            else if (sc == VIS_DIRECT) ++s.directCount;
            else ++s.privateCount;

            std::string t = extractTypeFromName(name);
            if (t == "image" || t == "img" || t == "photo") ++s.imageCount;
            else if (t == "video" || t == "vid") ++s.videoCount;
            else if (t == "music" || t == "audio" || t == "voice") ++s.musicCount;
            else ++s.otherCount;

            if (meta.mediaId > s.latestMediaId) {
                s.latestMediaId = meta.mediaId;
                s.latestName = name;
            }
        }
        return s;
    }

    static std::string extractTypeFromName(const std::string& fullName) {
        size_t slash = fullName.find_last_of('/');
        std::string base = (slash == std::string::npos) ? fullName : fullName.substr(slash + 1);
        size_t dash = base.find('-');
        if (dash == std::string::npos) return "other";
        return base.substr(0, dash);
    }

private:
    std::string m_filePath;
    mutable std::fstream m_file;
    std::unordered_map<std::string, MediaEntryMeta> m_nameIndex;
    std::unordered_map<uint32_t, std::string> m_idToName;
    uint64_t m_maxQuotaBytes = 64ULL * 1024ULL * 1024ULL;
    uint64_t m_activeBytes = 0;
    uint64_t m_deadBytes = 0;
    uint64_t m_fileSize = 0;
    uint64_t m_autoCompactMinDeadBytes = 131072; // 128 KB default
    uint8_t  m_autoCompactPercent = 40;
    uint32_t m_nextMediaId = 1;
    uint64_t m_accessSeq = 1;
    mutable std::mutex m_mutex;

    bool ensureOpenInternal() {
        if (m_file.is_open()) return true;
        if (m_filePath.empty()) return false;
        m_file.open(m_filePath, std::ios::binary | std::ios::in | std::ios::out);
        if (!m_file.is_open()) {
            std::ofstream create(m_filePath, std::ios::binary | std::ios::out);
            if (!create.is_open()) return false;
            create.close();
            m_file.open(m_filePath, std::ios::binary | std::ios::in | std::ios::out);
        }
        return m_file.is_open();
    }

    bool readBlobAtInternal(uint64_t offset, std::vector<uint8_t>& outData) {
        if (!ensureOpenInternal()) return false;
        m_file.clear();
        m_file.seekg(static_cast<std::streamoff>(offset));
        MediaBlobHeader hdr{};
        if (!m_file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) return false;
        if (hdr.magic != MEDIA_MAGIC || (hdr.flags & MEDIA_FLAG_DELETED)) return false;

        m_file.seekg(hdr.nameLen, std::ios::cur);
        outData.resize(hdr.dataLen);
        if (hdr.dataLen > 0) {
            if (!m_file.read(reinterpret_cast<char*>(outData.data()), static_cast<std::streamsize>(hdr.dataLen))) {
                return false;
            }
        }
        return true;
    }

    uint64_t markDeletedAtOffset(uint64_t offset) {
        m_file.clear();
        m_file.seekg(static_cast<std::streamoff>(offset));
        MediaBlobHeader hdr{};
        if (m_file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr)) && hdr.magic == MEDIA_MAGIC) {
            hdr.flags = (hdr.flags & ~MEDIA_FLAG_ACTIVE) | MEDIA_FLAG_DELETED;
            m_file.seekp(static_cast<std::streamoff>(offset));
            m_file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
            return sizeof(hdr) + hdr.nameLen + hdr.dataLen;
        }
        return 0;
    }

    void evictLruIfNeededInternal(const std::string& protectName, uint64_t incomingBytes = 0) {
        if (m_maxQuotaBytes == 0) return;
        while (m_activeBytes + incomingBytes > m_maxQuotaBytes && !m_nameIndex.empty()) {
            std::string victimName;
            uint64_t oldestSeq = UINT64_MAX;
            for (const auto& kv : m_nameIndex) {
                if (kv.first == protectName) continue;
                if (kv.second.lastAccessSeq < oldestSeq) {
                    oldestSeq = kv.second.lastAccessSeq;
                    victimName = kv.first;
                }
            }
            if (victimName.empty()) break;
            auto it = m_nameIndex.find(victimName);
            if (it == m_nameIndex.end()) break;
            uint64_t recBytes = markDeletedAtOffset(it->second.offset);
            m_deadBytes += recBytes;
            if (m_activeBytes >= recBytes) m_activeBytes -= recBytes;
            m_idToName.erase(it->second.mediaId);
            m_nameIndex.erase(it);
        }
        if (m_file.is_open()) m_file.flush();
    }

    void maybeAutoCompactInternal() {
        if (m_autoCompactMinDeadBytes == 0 || m_fileSize == 0) return;
        if (m_deadBytes >= m_autoCompactMinDeadBytes &&
            (m_deadBytes * 100 >= m_fileSize * static_cast<uint64_t>(m_autoCompactPercent))) {
            compactInternal();
        }
    }

    bool compactInternal() {
        if (m_file.is_open()) {
            m_file.flush();
            m_file.close();
        }
        std::string tmpPath = m_filePath + ".tmp";
        std::ifstream inFile(m_filePath, std::ios::binary);
        if (!inFile.is_open()) {
            ensureOpenInternal();
            return false;
        }
        std::ofstream outFile(tmpPath, std::ios::binary | std::ios::trunc);
        if (!outFile.is_open()) {
            inFile.close();
            ensureOpenInternal();
            return false;
        }

        std::unordered_map<std::string, MediaEntryMeta> newIndex;
        uint64_t writtenBytes = 0;
        for (const auto& kv : m_nameIndex) {
            const std::string& name = kv.first;
            const MediaEntryMeta& meta = kv.second;
            inFile.seekg(static_cast<std::streamoff>(meta.offset));
            MediaBlobHeader hdr{};
            if (!inFile.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) continue;
            if (hdr.magic != MEDIA_MAGIC || (hdr.flags & MEDIA_FLAG_DELETED)) continue;

            inFile.seekg(hdr.nameLen, std::ios::cur);
            std::vector<uint8_t> data(hdr.dataLen);
            if (hdr.dataLen > 0 && !inFile.read(reinterpret_cast<char*>(data.data()), hdr.dataLen)) continue;

            uint64_t newOffset = static_cast<uint64_t>(outFile.tellp());
            outFile.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
            outFile.write(name.data(), hdr.nameLen);
            if (hdr.dataLen > 0) outFile.write(reinterpret_cast<const char*>(data.data()), hdr.dataLen);

            uint64_t recBytes = sizeof(hdr) + hdr.nameLen + hdr.dataLen;
            writtenBytes += recBytes;
            MediaEntryMeta updated = meta;
            updated.offset = newOffset;
            newIndex[name] = updated;
        }

        inFile.close();
        outFile.flush();
        outFile.close();

        std::remove(m_filePath.c_str());
        std::rename(tmpPath.c_str(), m_filePath.c_str());
        m_nameIndex = std::move(newIndex);
        m_activeBytes = writtenBytes;
        m_deadBytes = 0;
        m_fileSize = writtenBytes;
        ensureOpenInternal();
        return true;
    }

    uint32_t putBlobLocked(const std::string& name, const uint8_t* data, size_t len, uint8_t scope, const std::string& tail) {
        if (!ensureOpenInternal()) return 0;

        auto it = m_nameIndex.find(name);
        if (it != m_nameIndex.end()) {
            uint64_t oldRec = markDeletedAtOffset(it->second.offset);
            m_deadBytes += oldRec;
            if (m_activeBytes >= oldRec) m_activeBytes -= oldRec;
            m_idToName.erase(it->second.mediaId);
            m_nameIndex.erase(it);
        }

        uint64_t newRecBytes = sizeof(MediaBlobHeader) + name.size() + len;
        if (m_maxQuotaBytes > 0 && newRecBytes < m_maxQuotaBytes) {
            evictLruIfNeededInternal(name, newRecBytes);
        }

        m_file.clear();
        m_file.seekp(0, std::ios::end);
        uint64_t writeOffset = static_cast<uint64_t>(m_file.tellp());

        uint32_t id = m_nextMediaId++;
        uint8_t flags = MEDIA_FLAG_ACTIVE | scopeToFlags(scope);
        if (scope != VIS_PRIVATE) flags |= MEDIA_FLAG_DIRTY;
        MediaBlobHeader hdr{};
        hdr.magic = MEDIA_MAGIC;
        hdr.flags = flags;
        hdr.reserved = 0;
        hdr.mediaId = id;
        hdr.timestamp = currentEpoch();
        hdr.nameLen = static_cast<uint16_t>(name.size());
        hdr.pad = 0;
        hdr.dataLen = static_cast<uint32_t>(len);
        hdr.crcExt = 0;
        hdr.checksum = computeChecksum(hdr, name, data, len);

        m_file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
        m_file.write(name.data(), hdr.nameLen);
        m_file.write(reinterpret_cast<const char*>(data), static_cast<std::streamsize>(len));
        m_file.flush();

        m_fileSize = writeOffset + newRecBytes;
        m_activeBytes += newRecBytes;
        m_nameIndex[name] = MediaEntryMeta{writeOffset, id, hdr.dataLen, hdr.nameLen, hdr.timestamp, ++m_accessSeq, flags, tail};
        m_idToName[id] = name;

        maybeAutoCompactInternal();
        return id;
    }

    void rebuildIndexInternal() {
        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return;

        while (true) {
            uint64_t offset = static_cast<uint64_t>(file.tellg());
            MediaBlobHeader hdr{};
            if (!file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) break;
            if (hdr.magic != MEDIA_MAGIC) break;

            uint64_t recBytes = sizeof(hdr) + hdr.nameLen + hdr.dataLen;
            std::string name(hdr.nameLen, '\0');
            if (hdr.nameLen > 0 && !file.read(&name[0], hdr.nameLen)) break;
            file.seekg(hdr.dataLen, std::ios::cur);
            m_fileSize = offset + recBytes;

            if (hdr.mediaId >= m_nextMediaId) m_nextMediaId = hdr.mediaId + 1;

            if ((hdr.flags & MEDIA_FLAG_ACTIVE) && !(hdr.flags & MEDIA_FLAG_DELETED)) {
                auto prev = m_nameIndex.find(name);
                if (prev != m_nameIndex.end()) {
                    uint64_t prevBytes = sizeof(MediaBlobHeader) + prev->second.nameLen + prev->second.dataLen;
                    if (m_activeBytes >= prevBytes) m_activeBytes -= prevBytes;
                    m_deadBytes += prevBytes;
                    m_idToName.erase(prev->second.mediaId);
                }
                m_nameIndex[name] = MediaEntryMeta{
                    offset, hdr.mediaId, hdr.dataLen, hdr.nameLen, hdr.timestamp, ++m_accessSeq,
                    hdr.flags, extractTailFromName(name)
                };
                m_idToName[hdr.mediaId] = name;
                m_activeBytes += recBytes;
            } else {
                m_deadBytes += recBytes;
            }
        }
    }

    static uint8_t computeChecksum(const MediaBlobHeader& h, const std::string& name, const uint8_t* data, size_t len) {
        uint8_t sum = static_cast<uint8_t>(h.magic ^ (h.mediaId & 0xFF) ^ h.nameLen ^ (h.dataLen & 0xFF));
        for (char c : name) sum ^= static_cast<uint8_t>(c);
        for (size_t i = 0; i < len && i < 64; ++i) sum ^= data[i];
        return sum;
    }

    static uint32_t currentEpoch() {
        return static_cast<uint32_t>(std::chrono::duration_cast<std::chrono::seconds>(
            std::chrono::system_clock::now().time_since_epoch()).count());
    }
};

} // namespace DanpheVDisk

#endif // TITAN_MEDIA_DISK_HPP
