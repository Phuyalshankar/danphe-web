#ifndef TITAN_DATA_IO_HPP
#define TITAN_DATA_IO_HPP

#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <unordered_map>
#include <mutex>
#include <fstream>
#include <chrono>
#include <algorithm>

namespace DanpheVDisk {

constexpr uint8_t DATAIO_MAGIC = 0xBD;
constexpr uint8_t FLAG_ACTIVE  = 0x01;
constexpr uint8_t FLAG_DELETED = 0x02;

#pragma pack(push, 1)
struct DataRecordHeader {
    uint8_t  magic;     // 0xBD
    uint8_t  checksum;  // XOR checksum of header + key + val
    uint16_t regId;     // 16-bit Titan register address
    uint8_t  slot;      // 8-bit slot
    uint8_t  flags;     // Bit 0: Active, Bit 1: Deleted
    uint32_t mediaId;   // Linked media ID (0 = pure text, >0 = media.vdisk link)
    uint32_t timestamp; // Unix epoch seconds
    uint16_t keyLen;    // Key byte length
    uint32_t valLen;    // Value byte length
};
#pragma pack(pop)

struct DataEntryMeta {
    uint64_t offset;
    uint16_t regId;
    uint8_t  slot;
    uint32_t mediaId;
    uint32_t timestamp;
};

/**
 * Pure C++17 Zero-JSON, Zero-SQL Key-Value & Form DataIO Engine.
 * Keeps only lightweight (key -> fileOffset) in RAM; reads values directly from disk.
 */
class TitanDataIO {
public:
    bool init(const std::string& filePath) {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_file.is_open()) m_file.close();
        m_filePath = filePath;
        m_index.clear();
        m_orderedKeys.clear();
        m_regRows.clear();
        m_nextRowId.clear();
        m_deadBytes = 0;
        m_fileSize = 0;
        rebuildIndexInternal();
        ensureFileOpenInternal();
        return true;
    }

    ~TitanDataIO() {
        if (m_file.is_open()) m_file.close();
    }

    void setAutoCompactThreshold(uint64_t minDeadBytes, uint8_t deadPercent = 40) {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_autoCompactMinDeadBytes = minDeadBytes;
        m_autoCompactPercent = deadPercent > 95 ? 95 : deadPercent;
    }

    uint64_t deadBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_deadBytes;
    }

    bool put(const std::string& key, const std::string& value,
             uint16_t regId = 0, uint8_t slot = 0, uint32_t mediaId = 0) {
        if (key.empty() || key.size() > 65535) return false;
        std::lock_guard<std::mutex> lock(m_mutex);
        if (!ensureFileOpenInternal()) return false;

        // If key already existed, mark old record deleted on disk
        auto it = m_index.find(key);
        if (it != m_index.end()) {
            m_deadBytes += markDeletedAtOffset(m_file, it->second.offset);
        } else {
            m_orderedKeys.push_back(key);
        }

        m_file.clear();
        m_file.seekp(0, std::ios::end);
        uint64_t writeOffset = static_cast<uint64_t>(m_file.tellp());

        DataRecordHeader hdr{};
        hdr.magic = DATAIO_MAGIC;
        hdr.regId = regId;
        hdr.slot = slot;
        hdr.flags = FLAG_ACTIVE;
        hdr.mediaId = mediaId;
        hdr.timestamp = currentEpoch();
        hdr.keyLen = static_cast<uint16_t>(key.size());
        hdr.valLen = static_cast<uint32_t>(value.size());
        hdr.checksum = computeChecksum(hdr, key, value);

        m_file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
        m_file.write(key.data(), hdr.keyLen);
        if (hdr.valLen > 0) {
            m_file.write(value.data(), hdr.valLen);
        }
        m_file.flush();
        m_fileSize = writeOffset + sizeof(hdr) + hdr.keyLen + hdr.valLen;

        m_index[key] = DataEntryMeta{writeOffset, regId, slot, mediaId, hdr.timestamp};
        maybeAutoCompactInternal();
        return true;
    }

    bool get(const std::string& key, std::string& outValue, DataEntryMeta* outMeta = nullptr) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_index.find(key);
        if (it == m_index.end()) return false;
        if (!ensureFileOpenInternal()) return false;

        m_file.clear();
        m_file.seekg(static_cast<std::streamoff>(it->second.offset));
        DataRecordHeader hdr{};
        if (!m_file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) return false;
        if (hdr.magic != DATAIO_MAGIC || (hdr.flags & FLAG_DELETED)) return false;

        m_file.seekg(hdr.keyLen, std::ios::cur);
        outValue.resize(hdr.valLen);
        if (hdr.valLen > 0) {
            if (!m_file.read(&outValue[0], hdr.valLen)) return false;
        }
        if (outMeta) *outMeta = it->second;
        return true;
    }

    bool remove(const std::string& key) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_index.find(key);
        if (it == m_index.end()) return false;
        if (!ensureFileOpenInternal()) return false;

        m_deadBytes += markDeletedAtOffset(m_file, it->second.offset);
        m_file.flush();
        m_index.erase(it);
        for (size_t i = 0; i < m_orderedKeys.size(); ++i) {
            if (m_orderedKeys[i] == key) {
                m_orderedKeys.erase(m_orderedKeys.begin() + static_cast<long>(i));
                break;
            }
        }
        maybeAutoCompactInternal();
        return true;
    }

    std::vector<std::pair<std::string, std::string>> search(const std::string& query, size_t limit = 50) {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::vector<std::pair<std::string, std::string>> results;
        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return results;

        for (const auto& k : m_orderedKeys) {
            if (results.size() >= limit) break;
            auto it = m_index.find(k);
            if (it == m_index.end()) continue;

            std::string val;
            if (!readValAt(file, it->second.offset, val)) continue;

            if (query.empty() || k.find(query) != std::string::npos || val.find(query) != std::string::npos) {
                results.emplace_back(k, val);
            }
        }
        return results;
    }

    // --- Multi-Row Virtual Store (O(1) RAM index, 100,000+ rows per register) ---

    size_t getRowCount(uint16_t regId) {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_regRows.find(regId);
        return (it != m_regRows.end()) ? it->second.size() : 0;
    }

    uint32_t appendRow(uint16_t regId, const std::vector<std::pair<std::string, std::string>>& fields) {
        uint32_t rowId = 0;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            rowId = m_nextRowId[regId]++;
        }
        std::string key = makeRowKey(regId, rowId);
        std::string packed = packFields(fields);
        if (put(key, packed, regId, 0, 0)) {
            std::lock_guard<std::mutex> lock(m_mutex);
            m_regRows[regId].push_back(rowId);
        }
        return rowId;
    }

    std::vector<std::pair<std::string, std::string>> getRow(uint16_t regId, size_t position) {
        uint32_t rowId = 0;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto it = m_regRows.find(regId);
            if (it == m_regRows.end() || position >= it->second.size()) return {};
            rowId = it->second[position];
        }
        std::string packed;
        if (!get(makeRowKey(regId, rowId), packed)) return {};
        return unpackFields(packed);
    }

    bool updateRowField(uint16_t regId, size_t position, const std::string& fieldKey, const std::string& fieldVal) {
        uint32_t rowId = 0;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto it = m_regRows.find(regId);
            if (it == m_regRows.end() || position >= it->second.size()) return false;
            rowId = it->second[position];
        }
        std::string key = makeRowKey(regId, rowId);
        std::string packed;
        auto fields = get(key, packed) ? unpackFields(packed) : std::vector<std::pair<std::string, std::string>>{};
        bool updated = false;
        for (auto& kv : fields) {
            if (kv.first == fieldKey) {
                kv.second = fieldVal;
                updated = true;
                break;
            }
        }
        if (!updated) fields.emplace_back(fieldKey, fieldVal);
        return put(key, packFields(fields), regId, 0, 0);
    }

    bool deleteRow(uint16_t regId, size_t position) {
        uint32_t rowId = 0;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto it = m_regRows.find(regId);
            if (it == m_regRows.end() || position >= it->second.size()) return false;
            rowId = it->second[position];
            it->second.erase(it->second.begin() + static_cast<long>(position));
        }
        return remove(makeRowKey(regId, rowId));
    }

    bool clearRows(uint16_t regId) {
        std::vector<uint32_t> toRemove;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto it = m_regRows.find(regId);
            if (it == m_regRows.end()) return true;
            toRemove = std::move(it->second);
            m_regRows.erase(it);
            m_nextRowId[regId] = 0;
        }
        for (uint32_t rowId : toRemove) {
            remove(makeRowKey(regId, rowId));
        }
        return true;
    }

    std::vector<std::pair<std::string, std::string>> getRange(size_t startIdx, size_t count) {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::vector<std::pair<std::string, std::string>> results;
        if (startIdx >= m_orderedKeys.size() || count == 0) return results;

        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return results;

        size_t endIdx = startIdx + count;
        if (endIdx > m_orderedKeys.size()) endIdx = m_orderedKeys.size();

        for (size_t i = startIdx; i < endIdx; ++i) {
            const std::string& k = m_orderedKeys[i];
            auto it = m_index.find(k);
            if (it == m_index.end()) continue;
            std::string val;
            if (readValAt(file, it->second.offset, val)) {
                results.emplace_back(k, val);
            }
        }
        return results;
    }

    /**
     * Filter records belonging to a specific 16-bit register (O(1) RAM index scan).
     */
    std::vector<std::pair<std::string, std::string>> getByReg(uint16_t regId, size_t limit = 100) {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::vector<std::pair<std::string, std::string>> results;
        if (limit == 0) return results;

        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return results;

        for (size_t i = 0; i < m_orderedKeys.size(); ++i) {
            const std::string& k = m_orderedKeys[i];
            auto it = m_index.find(k);
            if (it == m_index.end() || it->second.regId != regId) continue;
            std::string val;
            if (readValAt(file, it->second.offset, val)) {
                results.emplace_back(k, val);
                if (results.size() >= limit) break;
            }
        }
        return results;
    }

    /**
     * Return records sorted by timestamp (regId == 0 matches all registers).
     */
    std::vector<std::pair<std::string, std::string>> getSortedByTime(
            uint16_t regId = 0, bool ascending = false, size_t limit = 100) {
        std::lock_guard<std::mutex> lock(m_mutex);
        std::vector<std::pair<std::string, std::string>> results;
        if (limit == 0) return results;

        struct SortItem {
            std::string key;
            uint64_t offset;
            uint32_t timestamp;
            size_t order;
        };
        std::vector<SortItem> items;
        items.reserve(m_orderedKeys.size());
        for (size_t i = 0; i < m_orderedKeys.size(); ++i) {
            const std::string& k = m_orderedKeys[i];
            auto it = m_index.find(k);
            if (it == m_index.end()) continue;
            if (regId != 0 && it->second.regId != regId) continue;
            items.push_back({k, it->second.offset, it->second.timestamp, i});
        }

        std::sort(items.begin(), items.end(), [ascending](const SortItem& a, const SortItem& b) {
            if (a.timestamp != b.timestamp) {
                return ascending ? (a.timestamp < b.timestamp) : (a.timestamp > b.timestamp);
            }
            return ascending ? (a.order < b.order) : (a.order > b.order);
        });

        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return results;

        size_t n = std::min(limit, items.size());
        for (size_t i = 0; i < n; ++i) {
            std::string val;
            if (readValAt(file, items[i].offset, val)) {
                results.emplace_back(items[i].key, val);
            }
        }
        return results;
    }

    bool compact() {
        std::lock_guard<std::mutex> lock(m_mutex);
        return compactInternal();
    }

    size_t count() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_index.size();
    }

    uint64_t fileSizeBytes() const {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_fileSize > 0) return m_fileSize;
        std::ifstream f(m_filePath, std::ios::binary | std::ios::ate);
        if (!f.is_open()) return 0;
        return static_cast<uint64_t>(f.tellg());
    }

private:
    std::string m_filePath;
    mutable std::fstream m_file;
    std::unordered_map<std::string, DataEntryMeta> m_index;
    std::vector<std::string> m_orderedKeys;
    uint64_t m_deadBytes = 0;
    uint64_t m_fileSize = 0;
    uint64_t m_autoCompactMinDeadBytes = 65536; // 64 KB default
    uint8_t  m_autoCompactPercent = 40;         // >= 40% dead space triggers auto-compact
    mutable std::mutex m_mutex;

    bool ensureFileOpenInternal() {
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
            ensureFileOpenInternal();
            return false;
        }

        std::ofstream outFile(tmpPath, std::ios::binary | std::ios::trunc);
        if (!outFile.is_open()) {
            inFile.close();
            ensureFileOpenInternal();
            return false;
        }

        std::unordered_map<std::string, DataEntryMeta> newIndex;
        uint64_t writtenBytes = 0;
        for (const auto& k : m_orderedKeys) {
            auto it = m_index.find(k);
            if (it == m_index.end()) continue;

            inFile.seekg(static_cast<std::streamoff>(it->second.offset));
            DataRecordHeader hdr{};
            if (!inFile.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) continue;
            if (hdr.magic != DATAIO_MAGIC || (hdr.flags & FLAG_DELETED)) continue;

            inFile.seekg(hdr.keyLen, std::ios::cur);
            std::string val(hdr.valLen, '\0');
            if (hdr.valLen > 0 && !inFile.read(&val[0], hdr.valLen)) continue;

            uint64_t newOffset = static_cast<uint64_t>(outFile.tellp());
            outFile.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
            outFile.write(k.data(), hdr.keyLen);
            if (hdr.valLen > 0) outFile.write(val.data(), hdr.valLen);
            writtenBytes += sizeof(hdr) + hdr.keyLen + hdr.valLen;

            DataEntryMeta meta = it->second;
            meta.offset = newOffset;
            newIndex[k] = meta;
        }

        inFile.close();
        outFile.flush();
        outFile.close();

        std::remove(m_filePath.c_str());
        std::rename(tmpPath.c_str(), m_filePath.c_str());
        m_index = std::move(newIndex);
        m_deadBytes = 0;
        m_fileSize = writtenBytes;
        ensureFileOpenInternal();
        return true;
    }

    void rebuildIndexInternal() {
        std::ifstream file(m_filePath, std::ios::binary);
        if (!file.is_open()) return;

        while (true) {
            uint64_t offset = static_cast<uint64_t>(file.tellg());
            DataRecordHeader hdr{};
            if (!file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) break;
            if (hdr.magic != DATAIO_MAGIC) break;

            uint64_t recBytes = sizeof(hdr) + hdr.keyLen + hdr.valLen;
            std::string key(hdr.keyLen, '\0');
            if (hdr.keyLen > 0 && !file.read(&key[0], hdr.keyLen)) break;
            file.seekg(hdr.valLen, std::ios::cur);
            m_fileSize = offset + recBytes;

            if ((hdr.flags & FLAG_ACTIVE) && !(hdr.flags & FLAG_DELETED)) {
                if (m_index.find(key) == m_index.end()) {
                    m_orderedKeys.push_back(key);
                    if (key.size() > 2 && key[0] == 'R' && key[1] == ':') {
                        size_t c2 = key.find(':', 2);
                        if (c2 != std::string::npos) {
                            uint16_t rId = static_cast<uint16_t>(std::atoi(key.substr(2, c2 - 2).c_str()));
                            uint32_t rowId = static_cast<uint32_t>(std::strtoul(key.substr(c2 + 1).c_str(), nullptr, 10));
                            m_regRows[rId].push_back(rowId);
                            if (rowId >= m_nextRowId[rId]) m_nextRowId[rId] = rowId + 1;
                        }
                    }
                }
                m_index[key] = DataEntryMeta{offset, hdr.regId, hdr.slot, hdr.mediaId, hdr.timestamp};
            } else {
                m_deadBytes += recBytes;
            }
        }
    }

    bool readValAt(std::ifstream& file, uint64_t offset, std::string& outVal) {
        file.seekg(static_cast<std::streamoff>(offset));
        DataRecordHeader hdr{};
        if (!file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr))) return false;
        if (hdr.magic != DATAIO_MAGIC || (hdr.flags & FLAG_DELETED)) return false;
        file.seekg(hdr.keyLen, std::ios::cur);
        outVal.resize(hdr.valLen);
        if (hdr.valLen > 0 && !file.read(&outVal[0], hdr.valLen)) return false;
        return true;
    }

    uint64_t markDeletedAtOffset(std::fstream& file, uint64_t offset) {
        file.clear();
        file.seekg(static_cast<std::streamoff>(offset));
        DataRecordHeader hdr{};
        if (file.read(reinterpret_cast<char*>(&hdr), sizeof(hdr)) && hdr.magic == DATAIO_MAGIC) {
            hdr.flags = (hdr.flags & ~FLAG_ACTIVE) | FLAG_DELETED;
            file.seekp(static_cast<std::streamoff>(offset));
            file.write(reinterpret_cast<const char*>(&hdr), sizeof(hdr));
            return sizeof(hdr) + hdr.keyLen + hdr.valLen;
        }
        return 0;
    }

    static uint8_t computeChecksum(const DataRecordHeader& h, const std::string& k, const std::string& v) {
        uint8_t sum = static_cast<uint8_t>(h.magic ^ (h.regId & 0xFF) ^ (h.regId >> 8) ^ h.slot ^ h.keyLen ^ (h.valLen & 0xFF));
        for (char c : k) sum ^= static_cast<uint8_t>(c);
        for (size_t i = 0; i < v.size() && i < 32; ++i) sum ^= static_cast<uint8_t>(v[i]);
        return sum;
    }

    static uint32_t currentEpoch() {
        return static_cast<uint32_t>(std::chrono::duration_cast<std::chrono::seconds>(
            std::chrono::system_clock::now().time_since_epoch()).count());
    }

    static std::string makeRowKey(uint16_t regId, uint32_t rowId) {
        return "R:" + std::to_string(regId) + ":" + std::to_string(rowId);
    }

    static std::string packFields(const std::vector<std::pair<std::string, std::string>>& fields) {
        std::string out;
        uint16_t cnt = static_cast<uint16_t>(fields.size());
        out.append(reinterpret_cast<const char*>(&cnt), sizeof(cnt));
        for (const auto& kv : fields) {
            uint16_t kLen = static_cast<uint16_t>(kv.first.size());
            uint32_t vLen = static_cast<uint32_t>(kv.second.size());
            out.append(reinterpret_cast<const char*>(&kLen), sizeof(kLen));
            out.append(kv.first.data(), kLen);
            out.append(reinterpret_cast<const char*>(&vLen), sizeof(vLen));
            out.append(kv.second.data(), vLen);
        }
        return out;
    }

    static std::vector<std::pair<std::string, std::string>> unpackFields(const std::string& data) {
        std::vector<std::pair<std::string, std::string>> out;
        if (data.size() < sizeof(uint16_t)) return out;
        size_t pos = 0;
        uint16_t cnt = 0;
        std::memcpy(&cnt, data.data() + pos, sizeof(cnt));
        pos += sizeof(cnt);
        out.reserve(cnt);
        for (uint16_t i = 0; i < cnt && pos + sizeof(uint16_t) <= data.size(); ++i) {
            uint16_t kLen = 0;
            std::memcpy(&kLen, data.data() + pos, sizeof(kLen));
            pos += sizeof(kLen);
            if (pos + kLen + sizeof(uint32_t) > data.size()) break;
            std::string k = data.substr(pos, kLen);
            pos += kLen;
            uint32_t vLen = 0;
            std::memcpy(&vLen, data.data() + pos, sizeof(vLen));
            pos += sizeof(vLen);
            if (pos + vLen > data.size()) break;
            std::string v = data.substr(pos, vLen);
            pos += vLen;
            out.emplace_back(std::move(k), std::move(v));
        }
        return out;
    }

    std::unordered_map<uint16_t, std::vector<uint32_t>> m_regRows;
    std::unordered_map<uint16_t, uint32_t> m_nextRowId;
};

} // namespace DanpheVDisk

#endif // TITAN_DATA_IO_HPP
