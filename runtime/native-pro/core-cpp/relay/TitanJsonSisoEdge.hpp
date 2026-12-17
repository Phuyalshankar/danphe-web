#ifndef TITAN_JSON_SISO_EDGE_HPP
#define TITAN_JSON_SISO_EDGE_HPP

#include <cstdint>
#include <cctype>
#include <cstdlib>
#include <string>
#include <vector>

namespace DanpheRelay {

struct SisoConvertedField {
    uint16_t regId;
    uint8_t  slot;
    bool     isString;
    int32_t  intVal;
    std::string strVal;
    std::string keyName;
};

/**
 * Pure C++17 Edge JSON-to-SISO Translator (0x0407).
 * Converts inbound REST/IoT JSON payloads into pure Zero-JSON SISO frames at the C++ edge,
 * so Kotlin, JS, JSX, and LVGL never parse JSON.
 * Zero external libraries, zero regex.
 */
class TitanJsonSisoEdge {
public:
    static std::vector<SisoConvertedField> convert(const std::string& json, uint16_t baseReg = 0x0410) {
        std::vector<SisoConvertedField> out;
        size_t i = 0;
        skipWhitespace(json, i);
        const bool isArrayRoot = (i < json.size() && json[i] == '[');
        uint16_t itemIdx = 0;
        int objDepth = 0;
        int arrayDepth = 0;
        bool seenFirstItem = false;
        uint8_t slotCounter = 0;
        uint8_t nestedSlotCounter = 32;
        std::string nestedParentKey;

        while (i < json.size()) {
            skipWhitespace(json, i);
            if (i >= json.size()) break;

            if (json[i] == '[') {
                arrayDepth++;
                i++;
                continue;
            }
            if (json[i] == ']') {
                if (arrayDepth > 0) arrayDepth--;
                i++;
                continue;
            }

            if (json[i] == '{') {
                if ((isArrayRoot && objDepth == 0) || (!isArrayRoot && arrayDepth >= 1 && objDepth == 1)) {
                    if (seenFirstItem || !isArrayRoot) {
                        itemIdx++;
                        slotCounter = 0;
                        nestedSlotCounter = 32;
                        nestedParentKey.clear();
                    }
                    seenFirstItem = true;
                }
                objDepth++;
                i++;
                continue;
            }
            if (json[i] == '}') {
                if (objDepth > 0) objDepth--;
                if (objDepth <= 1) nestedParentKey.clear();
                i++;
                continue;
            }

            if (json[i] == '"') {
                std::string key = readJsonString(json, i);
                skipWhitespace(json, i);
                if (i < json.size() && json[i] == ':') {
                    i++; // consume ':'
                    skipWhitespace(json, i);
                    if (i >= json.size()) break;

                    char vc = json[i];
                    if (vc == '{' || vc == '[') {
                        if (vc == '{') {
                            if (objDepth == 1) nestedParentKey = key;
                            objDepth++;
                            i++;
                        } else {
                            size_t pk = i + 1;
                            skipWhitespace(json, pk);
                            if (pk < json.size() && json[pk] == '"') {
                                // String array (e.g. "modules": ["dashboard", "students:read"]) -> comma-joined SISO string
                                std::string joined;
                                size_t cur = pk;
                                while (cur < json.size()) {
                                    skipWhitespace(json, cur);
                                    if (cur >= json.size() || json[cur] == ']') break;
                                    if (json[cur] == '"') {
                                        if (!joined.empty()) joined.push_back(',');
                                        joined += readJsonString(json, cur);
                                    } else {
                                        cur++;
                                    }
                                }
                                if (cur < json.size() && json[cur] == ']') cur++;
                                SisoConvertedField sf{};
                                sf.regId = static_cast<uint16_t>(baseReg + itemIdx);
                                sf.slot = (objDepth <= 1) ? slotCounter++ : nestedSlotCounter++;
                                sf.keyName = (objDepth > 1 && !nestedParentKey.empty()) ? (nestedParentKey + "." + key) : key;
                                sf.isString = true;
                                sf.strVal = joined;
                                sf.intVal = 0;
                                out.push_back(std::move(sf));
                                i = cur;
                            } else {
                                arrayDepth++;
                                i++;
                            }
                        }
                        continue;
                    }

                    SisoConvertedField f{};
                    f.regId = static_cast<uint16_t>(baseReg + itemIdx);
                    f.slot = (objDepth <= 1) ? slotCounter++ : nestedSlotCounter++;
                    f.keyName = (objDepth > 1 && !nestedParentKey.empty()) ? (nestedParentKey + "." + key) : key;

                    if (vc == '"') {
                        f.isString = true;
                        f.strVal = readJsonString(json, i);
                        f.intVal = 0;
                    } else if (vc == 't' || vc == 'f') {
                        f.isString = false;
                        f.intVal = (vc == 't') ? 1 : 0;
                        f.strVal = (vc == 't') ? "true" : "false";
                        skipToken(json, i);
                    } else if (vc == 'n') {
                        f.isString = false;
                        f.intVal = 0;
                        f.strVal = "null";
                        skipToken(json, i);
                    } else if (std::isdigit(static_cast<unsigned char>(vc)) || vc == '-') {
                        f.isString = false;
                        std::string numStr = readNumberToken(json, i);
                        f.strVal = numStr;
                        if (numStr.find('.') != std::string::npos) {
                            f.intVal = static_cast<int32_t>(std::atof(numStr.c_str()) * 100.0);
                        } else {
                            f.intVal = static_cast<int32_t>(std::atoi(numStr.c_str()));
                        }
                    } else {
                        i++;
                        continue;
                    }

                    out.push_back(std::move(f));
                    continue;
                }
            } else {
                i++;
            }
        }
        return out;
    }

private:
    static void skipWhitespace(const std::string& s, size_t& i) {
        while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) {
            i++;
        }
    }

    static std::string readJsonString(const std::string& s, size_t& i) {
        std::string res;
        if (i >= s.size() || s[i] != '"') return res;
        i++; // skip opening quote
        while (i < s.size()) {
            char c = s[i++];
            if (c == '\\' && i < s.size()) {
                char esc = s[i++];
                if (esc == 'n') res.push_back('\n');
                else if (esc == 't') res.push_back('\t');
                else res.push_back(esc);
            } else if (c == '"') {
                break;
            } else {
                res.push_back(c);
            }
        }
        return res;
    }

    static void skipToken(const std::string& s, size_t& i) {
        while (i < s.size() && std::isalpha(static_cast<unsigned char>(s[i]))) i++;
    }

    static std::string readNumberToken(const std::string& s, size_t& i) {
        std::string num;
        while (i < s.size()) {
            char c = s[i];
            if (std::isdigit(static_cast<unsigned char>(c)) || c == '-' || c == '+' || c == '.') {
                num.push_back(c);
                i++;
            } else {
                break;
            }
        }
        return num;
    }
};

} // namespace DanpheRelay

#endif // TITAN_JSON_SISO_EDGE_HPP
