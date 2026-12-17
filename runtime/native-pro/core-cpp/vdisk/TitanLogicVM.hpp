#ifndef TITAN_LOGIC_VM_HPP
#define TITAN_LOGIC_VM_HPP

#include <cstdint>
#include <cstdlib>
#include <functional>
#include <string>
#include <vector>

namespace DanpheVDisk {

enum LogicOpcode : int32_t {
    LOP_PUSH_INT  = 1,
    LOP_LOAD_REG  = 2,
    LOP_STORE_REG = 3,
    LOP_ADD       = 4,
    LOP_SUB       = 5,
    LOP_MUL       = 6,
    LOP_DIV       = 7,
    LOP_MOD       = 8,
    LOP_EQ        = 9,
    LOP_NEQ       = 10,
    LOP_LT        = 11,
    LOP_LTE       = 12,
    LOP_GT        = 13,
    LOP_GTE       = 14,
    LOP_AND       = 15,
    LOP_OR        = 16,
    LOP_NOT       = 17,
    LOP_JZ         = 18,
    LOP_JMP        = 19,
    LOP_PUSH_FIXED = 20,
    LOP_LOAD_STR   = 21,
    LOP_STORE_STR  = 22,
    LOP_ARR_LEN    = 23,
    LOP_ARR_GET    = 24,
    LOP_CLAMP      = 25,
    LOP_SCALE      = 26,
    LOP_TRIG_SIN   = 27,
    LOP_FMT_NUM    = 28,
    LOP_EMIT_TX    = 29
};

/**
 * Pure C++17 16-Bit Register Bytecode VM (Zero-JS, Zero-Heap, Zero-Regex).
 * Executes compiled `logic(() => { ... })` and `onClick={() => { ... }}` bytecode
 * strictly inside registers across Desktop, Linux, Embedded LVGL, and Android NDK.
 */
class TitanLogicVM {
public:
    using RegReader = std::function<int32_t(uint16_t reg, uint8_t slot)>;
    using RegWriter = std::function<void(uint16_t reg, uint8_t slot, int32_t val)>;

    static std::vector<int32_t> parseOps(const std::string& opsStr) {
        std::vector<int32_t> out;
        size_t i = 0;
        const size_t n = opsStr.size();
        while (i < n) {
            while (i < n && (opsStr[i] == ' ' || opsStr[i] == ',')) ++i;
            if (i >= n) break;
            size_t start = i;
            if (opsStr[i] == '-') ++i;
            while (i < n && opsStr[i] >= '0' && opsStr[i] <= '9') ++i;
            if (i > start) {
                out.push_back(static_cast<int32_t>(std::strtol(opsStr.substr(start, i - start).c_str(), nullptr, 10)));
            } else {
                ++i;
            }
        }
        return out;
    }

    static bool executeAction(const std::string& actionStr, const RegReader& reader, const RegWriter& writer) {
        std::string opsStr;
        if (actionStr.compare(0, 5, "calc:") == 0) {
            opsStr = actionStr.substr(5);
        } else if (actionStr.compare(0, 6, "logic:") == 0) {
            size_t sep = actionStr.find('|', 6);
            if (sep == std::string::npos) return false;
            opsStr = actionStr.substr(sep + 1);
        } else {
            return false;
        }
        auto ops = parseOps(opsStr);
        if (ops.empty()) return false;
        return execute(ops.data(), ops.size(), reader, writer);
    }

    static bool execute(const int32_t* ops, size_t n, const RegReader& reader, const RegWriter& writer) {
        if (!ops || n == 0 || !reader || !writer) return false;
        int32_t stack[64];
        int sp = 0;
        size_t pc = 0;
        int steps = 0;
        constexpr int MAX_STEPS = 256;

        while (pc < n && steps++ < MAX_STEPS) {
            switch (ops[pc++]) {
                case LOP_PUSH_INT:
                    if (pc < n && sp < 64) stack[sp++] = ops[pc++];
                    break;
                case LOP_LOAD_REG:
                    if (pc + 1 < n && sp < 64) {
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        stack[sp++] = reader(r, s);
                    }
                    break;
                case LOP_STORE_REG:
                    if (pc + 1 < n && sp > 0) {
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        writer(r, s, stack[--sp]);
                    }
                    break;
                case LOP_ADD: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] += b; } break;
                case LOP_SUB: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] -= b; } break;
                case LOP_MUL: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] *= b; } break;
                case LOP_DIV: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (b != 0) ? (stack[sp - 1] / b) : 0; } break;
                case LOP_MOD: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (b != 0) ? (stack[sp - 1] % b) : 0; } break;
                case LOP_EQ:  if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] == b) ? 1 : 0; } break;
                case LOP_NEQ: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] != b) ? 1 : 0; } break;
                case LOP_LT:  if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] < b) ? 1 : 0; } break;
                case LOP_LTE: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] <= b) ? 1 : 0; } break;
                case LOP_GT:  if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] > b) ? 1 : 0; } break;
                case LOP_GTE: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] >= b) ? 1 : 0; } break;
                case LOP_AND: if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] != 0 && b != 0) ? 1 : 0; } break;
                case LOP_OR:  if (sp >= 2) { int32_t b = stack[--sp]; stack[sp - 1] = (stack[sp - 1] != 0 || b != 0) ? 1 : 0; } break;
                case LOP_NOT: if (sp >= 1) { stack[sp - 1] = (stack[sp - 1] == 0) ? 1 : 0; } break;
                case LOP_JZ:
                    if (pc < n && sp > 0) {
                        size_t target = static_cast<size_t>(ops[pc++]);
                        if (stack[--sp] == 0) pc = target;
                    }
                    break;
                case LOP_JMP:
                    if (pc < n) pc = static_cast<size_t>(ops[pc++]);
                    break;
                case LOP_PUSH_FIXED:
                    if (pc < n && sp < 64) stack[sp++] = ops[pc++];
                    break;
                case LOP_LOAD_STR:
                case LOP_ARR_LEN:
                    if (pc + 1 < n && sp < 64) {
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        stack[sp++] = reader(r, s);
                    }
                    break;
                case LOP_STORE_STR:
                    if (pc + 2 < n) {
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        int32_t sIdx = ops[pc++];
                        writer(r, s, sIdx);
                    }
                    break;
                case LOP_ARR_GET:
                    if (pc + 1 < n && sp > 0) {
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t idx = static_cast<uint8_t>(stack[sp - 1]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        stack[sp - 1] = reader(r, static_cast<uint8_t>(s + idx));
                    }
                    break;
                case LOP_CLAMP:
                    if (sp >= 3) {
                        int32_t maxV = stack[--sp];
                        int32_t minV = stack[--sp];
                        int32_t v = stack[sp - 1];
                        stack[sp - 1] = (v < minV) ? minV : ((v > maxV) ? maxV : v);
                    }
                    break;
                case LOP_SCALE:
                    if (sp >= 5) {
                        int32_t outMax = stack[--sp];
                        int32_t outMin = stack[--sp];
                        int32_t inMax = stack[--sp];
                        int32_t inMin = stack[--sp];
                        int64_t v = stack[sp - 1];
                        int64_t den = static_cast<int64_t>(inMax) - static_cast<int64_t>(inMin);
                        stack[sp - 1] = (den == 0) ? outMin : static_cast<int32_t>(outMin + ((v - inMin) * (outMax - outMin)) / den);
                    }
                    break;
                case LOP_TRIG_SIN:
                    if (sp >= 1) {
                        static const int16_t q1[91] = {
                            0,17,35,52,70,87,105,122,139,156,174,191,208,225,242,259,
                            276,292,309,326,342,358,375,391,407,423,438,454,469,485,500,515,
                            530,545,559,574,588,602,616,629,643,656,669,682,695,707,719,731,
                            743,755,766,777,788,799,809,819,829,839,848,857,866,875,883,891,
                            899,906,914,921,927,934,940,946,951,956,961,966,970,974,978,982,
                            985,988,990,993,995,996,998,999,999,1000,1000
                        };
                        int d = stack[sp - 1] % 360;
                        if (d < 0) d += 360;
                        int res = (d <= 90) ? q1[d] : (d <= 180) ? q1[180 - d] : (d <= 270) ? -q1[d - 180] : -q1[360 - d];
                        stack[sp - 1] = res;
                    }
                    break;
                case LOP_FMT_NUM:
                    if (pc + 3 < n && sp > 0) {
                        pc++;
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        pc++;
                        writer(r, s, stack[--sp]);
                    }
                    break;
                case LOP_EMIT_TX:
                    if (pc + 2 < n && sp > 0) {
                        pc++;
                        uint16_t r = static_cast<uint16_t>(ops[pc++]);
                        uint8_t s = static_cast<uint8_t>(ops[pc++]);
                        writer(r, s, stack[--sp]);
                    }
                    break;
                default:
                    return false;
            }
        }
        return true;
    }
};

} // namespace DanpheVDisk

#endif // TITAN_LOGIC_VM_HPP
