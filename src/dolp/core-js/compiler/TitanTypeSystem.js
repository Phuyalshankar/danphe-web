/**
 * TitanTypeSystem.js
 * Danphe-Native Pro Compiler
 *
 * Universal 16-Bit Register Type Contracts (UI to Hardware).
 * 100% REGEX-FREE, 100% ZERO-JSON.
 * Implements register-plan/13_TITAN_TYPE_SYSTEM.md
 */

'use strict';

const TITAN_TYPE = Object.freeze({
    RAW:      0x00, // Dynamic / Unconstrained (UI state, open payloads)
    INT16:    0x01, // 16-Bit Signed Integer (-32768 to 32767) [Sensors, Coords]
    UINT8:    0x02, // 8-Bit Unsigned Analog Byte (0 to 255) [Volume, Opacity, PWM]
    INT8:     0x03, // 8-Bit Signed DSP Byte (-128 to 127) [Relative Delta, EQ]
    BOOL:     0x04, // 1-Bit Discrete Boolean (0 or 1) [Torch, Relays, Mute]
    UINT16:   0x05, // 16-Bit Unsigned Word (0 to 65535) [Timers, Reg Pointers]
    STRING:   0x06, // Variable Length UTF-8 Text [Usernames, Keypad, Paths]
    STREAM:   0x07, // Multi-Record Binary Stream [PCM Audio, Video NAL]
    ACTION:   0x08, // Target Directive Action [Save, Delete, Toggle, Pulse]
    FLOAT32:  0x09, // 32-Bit IEEE 754 Floating Point [GPS, Currency, Ratings]
    INT32:    0x0A  // 32-Bit Signed Integer [Timestamps, Cumulative Counters]
});

/**
 * Character-by-character type resolver (100% ZERO REGEX).
 * @param {string} typeName
 * @returns {number} TITAN_TYPE enum value
 */
function resolveTypeName(typeName) {
    if (!typeName || typeof typeName !== 'string') return TITAN_TYPE.RAW;
    const lower = typeName.toLowerCase().trim();

    if (lower === 'string' || lower === 'str' || lower === 'text') return TITAN_TYPE.STRING;
    if (lower === 'bool' || lower === 'boolean') return TITAN_TYPE.BOOL;
    if (lower === 'uint8' || lower === 'byte' || lower === 'analog') return TITAN_TYPE.UINT8;
    if (lower === 'int' || lower === 'int16' || lower === 'short') return TITAN_TYPE.INT16;
    if (lower === 'int32' || lower === 'long') return TITAN_TYPE.INT32;
    if (lower === 'int8') return TITAN_TYPE.INT8;
    if (lower === 'uint16' || lower === 'word') return TITAN_TYPE.UINT16;
    if (lower === 'float' || lower === 'float32' || lower === 'decimal' || lower === 'currency') return TITAN_TYPE.FLOAT32;
    if (lower === 'stream' || lower === 'buffer') return TITAN_TYPE.STREAM;
    if (lower === 'action' || lower === 'directive') return TITAN_TYPE.ACTION;

    return TITAN_TYPE.RAW;
}

/**
 * Type-safe value casting and clamping without JSON or Regex.
 * @param {number} type - TITAN_TYPE enum
 * @param {*} value - Incoming value
 * @returns {*} Clamped, type-accurate value
 */
function castTypedValue(type, value) {
    if (value === null || value === undefined) return value;
    if (type === TITAN_TYPE.RAW) return value;

    switch (type) {
        case TITAN_TYPE.BOOL:
            return (value === true || value === 1 || value === '1' || value === 'on' || value === 'true') ? 1 : 0;

        case TITAN_TYPE.UINT8: {
            const n = Number(value);
            if (isNaN(n)) return 0;
            return Math.max(0, Math.min(255, Math.round(n)));
        }

        case TITAN_TYPE.INT8: {
            const n = Number(value);
            if (isNaN(n)) return 0;
            return Math.max(-128, Math.min(127, Math.round(n)));
        }

        case TITAN_TYPE.UINT16: {
            const n = Number(value);
            if (isNaN(n)) return 0;
            return Math.max(0, Math.min(65535, Math.round(n)));
        }

        case TITAN_TYPE.INT16: {
            if (typeof value === 'string' && isNaN(Number(value)) && value.trim() !== '') {
                return value;
            }
            const n = Number(value);
            if (isNaN(n)) return 0;
            return Math.max(-32768, Math.min(32767, Math.trunc(n)));
        }

        case TITAN_TYPE.INT32: {
            const n = Number(value);
            if (isNaN(n)) return 0;
            return Math.trunc(n);
        }

        case TITAN_TYPE.FLOAT32: {
            const n = Number(value);
            if (isNaN(n)) return 0.0;
            return Math.fround(n);
        }

        case TITAN_TYPE.STRING:
            return typeof value === 'string' ? value : String(value);

        default:
            return value;
    }
}

module.exports = {
    TITAN_TYPE,
    resolveTypeName,
    castTypedValue
};
