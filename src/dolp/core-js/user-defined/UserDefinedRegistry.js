/**
 * UserDefinedRegistry.js
 * Danphe-Native Pro User-Defined Memory Engine
 *
 * Master Registry and Coordinator for Dynamic User State, Forms, Collections, and Arenas.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const UserDynamicAllocator = require('./modules/UserDynamicAllocator');
const ScopedArenaPool      = require('./modules/ScopedArenaPool');
const TypeClampingEngine   = require('./modules/TypeClampingEngine');

const globalUserAllocator = new UserDynamicAllocator();

class UserDefinedRegistry {
    static get allocator() { return globalUserAllocator; }
    static get TypeClamper() { return TypeClampingEngine; }
    static get ScopedArenaPool() { return ScopedArenaPool; }

    static allocate(name, partition = 'USER_FORMS', fields = 0) {
        return globalUserAllocator.allocate(name, partition, fields);
    }

    static getEntity(name) {
        return globalUserAllocator.getEntity(name);
    }

    static reset() {
        globalUserAllocator.reset();
    }
}

module.exports = {
    UserDefinedRegistry,
    UserDynamicAllocator,
    ScopedArenaPool,
    TypeClampingEngine
};
