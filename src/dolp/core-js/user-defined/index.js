/**
 * index.js
 * Danphe-Native Pro User-Defined Memory Package
 *
 * Modular exports for dynamic user registers, arenas, and type clamping.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const {
    UserDefinedRegistry,
    UserDynamicAllocator,
    ScopedArenaPool,
    TypeClampingEngine
} = require('./UserDefinedRegistry');

module.exports = {
    UserDefinedRegistry,
    UserDynamicAllocator,
    ScopedArenaPool,
    TypeClampingEngine
};
