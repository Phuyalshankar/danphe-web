/**
 * ScopedArenaPool.js
 * Danphe-Native Pro User-Defined Memory Engine
 *
 * Fast O(1) Scoped Arena Allocator and Instant Screen-Level Garbage Collector.
 * Enables zero-fragmentation screen and modal lifecycle transitions.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

class ScopedArenaPool {
    constructor() {
        this.scopes = new Map();
    }

    createScope(scopeName, baseAddr, maxRegs = 256) {
        const scope = {
            baseAddr,
            currentAddr: baseAddr,
            maxRegs,
            limit: baseAddr + maxRegs - 1,
            allocatedCount: 0
        };
        this.scopes.set(scopeName, scope);
        return scope;
    }

    allocateInScope(scopeName) {
        const scope = this.scopes.get(scopeName);
        if (!scope) {
            throw new Error(`[ScopedArenaPool] Scope "${scopeName}" does not exist`);
        }
        if (scope.currentAddr > scope.limit) {
            throw new Error(`[ScopedArenaPool] Scope "${scopeName}" exceeded maximum register allocation (${scope.maxRegs})`);
        }
        const assigned = scope.currentAddr++;
        scope.allocatedCount++;
        return assigned;
    }

    resetScope(scopeName) {
        const scope = this.scopes.get(scopeName);
        if (scope) {
            scope.currentAddr = scope.baseAddr;
            scope.allocatedCount = 0;
            return true;
        }
        return false;
    }

    destroyScope(scopeName) {
        return this.scopes.delete(scopeName);
    }

    getScope(scopeName) {
        return this.scopes.get(scopeName) || null;
    }
}

module.exports = ScopedArenaPool;
