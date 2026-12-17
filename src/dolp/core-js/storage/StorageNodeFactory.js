/**
 * StorageNodeFactory.js
 * Danphe-Native Pro Storage Engine
 *
 * Factory for creating reactive, type-safe Storage and File I/O register nodes.
 * Aligned with 07_LOCAL_STORAGE_AND_WAL.md.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../bus/TitanDataBus');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const { TITAN_TYPE, castTypedValue } = require('../compiler/TitanTypeSystem');

const storageListeners = new Map(); // "reg:slot" -> Set of callbacks

function makeStorageNode(name, reg, slots, namespace = 'Storage') {
    const node = { _reg: reg, _name: name };
    for (const [slotName, slotIdx] of Object.entries(slots)) {
        const qualifiedName = `${namespace}.${name}.${slotName}`;
        const existing = globalSymbolTable.lookup(qualifiedName);
        const slotType = existing ? existing.type : TITAN_TYPE.RAW;
        globalSymbolTable.register(qualifiedName, reg, slotIdx, slotType);

        const key = `${reg}:${slotIdx}`;
        let currentValue = null;

        node[slotName] = {
            reg,
            slot: slotIdx,
            type: slotType,
            get value() { return currentValue; },
            tx: (value) => {
                const safeValue = castTypedValue(slotType, value);
                currentValue = safeValue;
                const listeners = storageListeners.get(key);
                if (listeners) {
                    for (const cb of listeners) {
                        try { cb(safeValue); } catch (_) {}
                    }
                }
                try {
                    dataBus.tx(reg, slotIdx, safeValue);
                } catch (_) {}
            },
            rx: (callback) => {
                if (!storageListeners.has(key)) {
                    storageListeners.set(key, new Set());
                }
                storageListeners.get(key).add(callback);
                if (currentValue !== null) {
                    callback(currentValue);
                }
                return () => {
                    const set = storageListeners.get(key);
                    if (set) set.delete(callback);
                };
            }
        };
    }
    return node;
}

module.exports = {
    makeStorageNode,
    storageListeners
};
