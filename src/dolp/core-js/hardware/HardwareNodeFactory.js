/**
 * HardwareNodeFactory.js
 * Danphe-Native Pro Hardware Engine
 *
 * Factory for creating reactive, type-safe hardware and sensor register proxies.
 * Aligned with 04_HARDWARE_DEV_REGISTERS.md and Android SDK.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../bus/TitanDataBus');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const { TITAN_TYPE, castTypedValue } = require('../compiler/TitanTypeSystem');

const hardwareListeners = new Map(); // "reg:slot" -> Set of callbacks

function makeHardwareNode(name, reg, slots, namespace = 'Hardware') {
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
                const listeners = hardwareListeners.get(key);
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
                if (!hardwareListeners.has(key)) {
                    hardwareListeners.set(key, new Set());
                }
                hardwareListeners.get(key).add(callback);
                if (currentValue !== null) {
                    callback(currentValue);
                }
                return () => {
                    const set = hardwareListeners.get(key);
                    if (set) set.delete(callback);
                };
            }
        };
    }
    return node;
}

module.exports = {
    makeHardwareNode,
    hardwareListeners
};
