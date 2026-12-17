/**
 * TypeClampingEngine.js
 * Danphe-Native Pro User-Defined Memory Engine
 *
 * Deterministic binary type casting and numeric clamping for user registers.
 * Aligned with 02_DATA_TYPES_AND_SLOT_PACKING.md.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { TITAN_TYPE, castTypedValue, getTypeByteSize, getTypeName } = require('../../compiler/TitanTypeSystem');

class TypeClampingEngine {
    static get TITAN_TYPE() { return TITAN_TYPE; }

    static clamp(type, value) {
        return castTypedValue(type, value);
    }

    static getByteSize(type) {
        return getTypeByteSize(type);
    }

    static getName(type) {
        return getTypeName(type);
    }
}

module.exports = TypeClampingEngine;
