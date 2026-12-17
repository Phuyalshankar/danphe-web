/**
 * TitanMemoryAllocator.js
 * Danphe-Native Pro Compiler
 *
 * Deterministic 16-Bit Register Memory Allocator and Arena Partition Manager.
 * Governs Fixed Framework (0x0000 - 0x7FFF) vs Dynamic User Space (0x8000 - 0xFFFF).
 * Implements Scoped Arenas for Instant O(1) Screen-Level Memory Reset.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

/**
 * Official Memory Bank Partitions from register-plan/00_MASTER_REGISTER_MAP.md
 */
const MEMORY_BANKS = Object.freeze({
    SYSTEM_TELEMETRY:   { start: 0x0000, end: 0x00FF, name: 'System Telemetry & Router (10)', isFixed: true },
    HARDWARE_SENSORS:   { start: 0x0100, end: 0x017F, name: 'Native Hardware & Sensors', isFixed: true },
    ANDROID_INTENTS:    { start: 0x0180, end: 0x018F, name: 'Android Intents & Actions', isFixed: true },
    PERMISSIONS:        { start: 0x0200, end: 0x021F, name: 'Runtime Permissions', isFixed: true },
    DISK_STORAGE_WAL:   { start: 0x0300, end: 0x03FF, name: 'Disk Storage, WAL & Keystore', isFixed: true },
    NETWORKING_STREAMS: { start: 0x0400, end: 0x04FF, name: 'Networking & Media Streams', isFixed: true },
    NAVIGATION:         { start: 0x0500, end: 0x05FF, name: 'Navigation & Routing', isFixed: true },
    NOTIFICATIONS:      { start: 0x0600, end: 0x06FF, name: 'Notifications & FG Services', isFixed: true },
    THORVG_VECTOR:      { start: 0x0700, end: 0x073F, name: 'ThorVG Vector Graphics Bank', isFixed: true },
    CPP_MEDIA_PIPELINE: { start: 0x0740, end: 0x075F, name: 'C++ Realtime Media Pipeline', isFixed: true },
    HTML_DOM:           { start: 0x1000, end: 0x10FF, name: 'HTML5 Semantic DOM Bank', isFixed: true },
    TAILWIND_CSS:       { start: 0x2000, end: 0x200B, name: 'Tailwind CSS 12-Bank', isFixed: true },
    COMPONENT_TREE:     { start: 0x3000, end: 0x30FF, name: 'Parent-Child Hierarchy', isFixed: true },
    ANALOG_CHANNELS:    { start: 0x4000, end: 0x44FF, name: 'Analog DSP & Compositing Channels', isFixed: true },
    STUDIO_ANIMATION:   { start: 0x4700, end: 0x471F, name: 'Studio Motion & Animation', isFixed: true },
    HARDWARE_TIMERS:    { start: 0x5000, end: 0x501F, name: 'Hardware Monostable Pulse Timers', isFixed: true },
    HARDWARE_COUNTERS:  { start: 0x5100, end: 0x511F, name: 'Hardware Up/Down Counters', isFixed: true },
    ACTIVE_UI:          { start: 0x6000, end: 0x7FFF, name: 'Active UI Components', isFixed: false },
    USER_FORMS:         { start: 0x8000, end: 0x8FFF, name: 'User Forms & State', isFixed: false },
    LIST_COLLECTIONS:   { start: 0x9000, end: 0x9FFF, name: 'List & Collection Buffers', isFixed: false },
    REMOTE_CACHE:       { start: 0xA000, end: 0xAFFF, name: 'Dynamic Remote API Cache', isFixed: false },
    MEDIA_STREAMS:      { start: 0xB000, end: 0xBFFF, name: 'Media & Stream Buffers', isFixed: false },
    USER_HEAP:          { start: 0xC000, end: 0xFFFF, name: 'Application Free Space', isFixed: false }
});

/**
 * Metadata Control Slots inside Dynamic Registers (Slots 240 - 255)
 */
const METADATA_SLOTS = Object.freeze({
    ENTITY_HASH:  240, // 32-bit FNV-1a hash of entity name
    FIELD_COUNT:  241, // Total declared fields (0 - 239)
    DIRTY_FLAGS:  242, // Bitmask of modified fields
    WAL_SYNC:     243, // 0 = Clean, 1 = Dirty, 2 = Flushed
    REVISION_ID:  255  // Incrementing version counter
});

/**
 * Compute deterministic 32-bit FNV-1a hash without regex or string parsing.
 * @param {string} str
 * @returns {number} 32-bit unsigned integer
 */
function fnv1a32(str) {
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash;
}

class TitanMemoryAllocator {
    constructor() {
        // Partition pointer tracking
        this.partitionPointers = new Map();
        for (const [key, bank] of Object.entries(MEMORY_BANKS)) {
            if (!bank.isFixed) {
                this.partitionPointers.set(key, bank.start);
            }
        }

        // Active allocations: entityName -> { reg, partition, fieldCount, hash }
        this.allocatedEntities = new Map();

        // Screen / Component Scoped Arenas: scopeName -> { baseAddr, currentAddr, maxRegs }
        this.scopes = new Map();
    }

    /**
     * Allocate a 16-bit register for an entity within a given partition.
     * @param {string} entityName - e.g. "user", "cart", "profile"
     * @param {string} [partitionKey='USER_FORMS'] - Target dynamic partition
     * @param {number} [fieldCount=0]
     * @returns {number} 16-bit register address
     */
    allocate(entityName, partitionKey = 'USER_FORMS', fieldCount = 0) {
        const bank = MEMORY_BANKS[partitionKey];
        if (!bank) {
            throw new Error(`[TitanMemoryAllocator] Unknown partition: ${partitionKey}`);
        }
        if (bank.isFixed) {
            throw new Error(`[TitanMemoryAllocator] Cannot dynamically allocate in fixed bank: ${partitionKey}`);
        }

        const current = this.partitionPointers.get(partitionKey);
        if (current > bank.end) {
            throw new Error(`[TitanMemoryAllocator] Out of Memory in partition ${partitionKey} (exhausted 0x${bank.start.toString(16)} - 0x${bank.end.toString(16)})`);
        }

        const allocatedReg = current;
        this.partitionPointers.set(partitionKey, current + 1);

        const entityInfo = {
            reg: allocatedReg,
            partition: partitionKey,
            fieldCount,
            hash: fnv1a32(entityName)
        };
        this.allocatedEntities.set(`${entityName}_${allocatedReg}`, entityInfo);

        return allocatedReg;
    }

    /**
     * Query memory bank metadata for an arbitrary 16-bit register address.
     * @param {number} regAddress
     * @returns {object} Bank specification
     */
    getBank(regAddress) {
        for (const [key, bank] of Object.entries(MEMORY_BANKS)) {
            if (regAddress >= bank.start && regAddress <= bank.end) {
                return { key, ...bank };
            }
        }
        return { key: 'UNKNOWN', start: regAddress, end: regAddress, name: 'Unknown Space', isFixed: false };
    }

    /**
     * Check if address is in Dynamic User Space (0x8000 - 0xFFFF).
     * @param {number} regAddress
     * @returns {boolean}
     */
    isDynamic(regAddress) {
        return regAddress >= 0x8000 && regAddress <= 0xFFFF;
    }

    /**
     * Create a scoped arena for a Screen or Component.
     * Allows O(1) mass-reset when screen is popped from navigation stack.
     * @param {string} scopeName - e.g. "Screen_Checkout"
     * @param {number} [maxRegs=64]
     * @returns {{ baseAddr: number, maxRegs: number }}
     */
    createScope(scopeName, maxRegs = 64) {
        const baseAddr = this.allocate(`_scope_${scopeName}`, 'USER_FORMS');
        this.partitionPointers.set('USER_FORMS', baseAddr + maxRegs);
        const scope = {
            baseAddr,
            currentAddr: baseAddr,
            maxRegs
        };
        this.scopes.set(scopeName, scope);
        return scope;
    }

    /**
     * Reset a scoped arena instantly (O(1) Garbage Collection).
     * @param {string} scopeName
     */
    resetScope(scopeName) {
        const scope = this.scopes.get(scopeName);
        if (scope) {
            scope.currentAddr = scope.baseAddr;
            this.partitionPointers.set('USER_FORMS', scope.baseAddr);
        }
    }

    /**
     * Reset an entire partition back to its starting address.
     * @param {string} partitionKey
     */
    resetPartition(partitionKey) {
        const bank = MEMORY_BANKS[partitionKey];
        if (bank && !bank.isFixed) {
            this.partitionPointers.set(partitionKey, bank.start);
            // Remove allocated entities belonging to this partition
            for (const [name, info] of this.allocatedEntities.entries()) {
                if (info.partition === partitionKey) {
                    this.allocatedEntities.delete(name);
                }
            }
        }
    }

    /**
     * Full memory allocator reset for clean test environments.
     */
    resetAll() {
        for (const [key, bank] of Object.entries(MEMORY_BANKS)) {
            if (!bank.isFixed) {
                this.partitionPointers.set(key, bank.start);
            }
        }
        this.allocatedEntities.clear();
        this.scopes.clear();
    }
}

// Global shared singleton allocator
const memoryAllocator = new TitanMemoryAllocator();

module.exports = {
    MEMORY_BANKS,
    METADATA_SLOTS,
    TitanMemoryAllocator,
    memoryAllocator,
    fnv1a32
};
