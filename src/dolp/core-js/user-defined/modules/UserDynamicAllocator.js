/**
 * UserDynamicAllocator.js
 * Danphe-Native Pro User-Defined Memory Engine
 *
 * Deterministic Dynamic Memory Allocator for User Forms, Lists, Remote Cache, and Media Buffers (0x8000 - 0xFFFF).
 * Aligned with 00_MASTER_REGISTER_MAP.md.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { MEMORY_BANKS, fnv1a32 } = require('../../compiler/TitanMemoryAllocator');
const ScopedArenaPool = require('./ScopedArenaPool');

class UserDynamicAllocator {
    constructor() {
        this.partitionPointers = new Map();
        for (const [key, bank] of Object.entries(MEMORY_BANKS)) {
            if (!bank.isFixed) {
                this.partitionPointers.set(key, bank.start);
            }
        }
        this.allocatedEntities = new Map();
        this.arenaPool = new ScopedArenaPool();
    }

    allocate(entityName, partitionKey = 'USER_FORMS', fieldCount = 0) {
        const bank = MEMORY_BANKS[partitionKey];
        if (!bank) throw new Error(`[UserDynamicAllocator] Unknown partition: ${partitionKey}`);
        if (bank.isFixed) throw new Error(`[UserDynamicAllocator] Cannot allocate in fixed bank: ${partitionKey}`);

        const current = this.partitionPointers.get(partitionKey);
        if (current > bank.end) {
            throw new Error(`[UserDynamicAllocator] Out of Memory in partition ${partitionKey}`);
        }

        const regAddress = current;
        this.partitionPointers.set(partitionKey, current + 1);

        const entityHash = fnv1a32(entityName);
        this.allocatedEntities.set(entityName, {
            reg: regAddress,
            partition: partitionKey,
            fieldCount,
            hash: entityHash
        });

        return regAddress;
    }

    createScope(scopeName, maxRegs = 256) {
        const baseAddr = this.partitionPointers.get('USER_FORMS');
        return this.arenaPool.createScope(scopeName, baseAddr, maxRegs);
    }

    resetScope(scopeName) {
        return this.arenaPool.resetScope(scopeName);
    }

    getEntity(name) {
        return this.allocatedEntities.get(name) || null;
    }

    reset() {
        for (const [key, bank] of Object.entries(MEMORY_BANKS)) {
            if (!bank.isFixed) {
                this.partitionPointers.set(key, bank.start);
            }
        }
        this.allocatedEntities.clear();
    }
}

module.exports = UserDynamicAllocator;
