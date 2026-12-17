/**
 * IntentNodeFactory.js
 * Danphe-Native Pro Intent Engine
 *
 * Factory for creating reactive, type-safe Android Intent and Action register nodes.
 * Aligned with 05_INTENTS_AND_SYSTEM_ACTIONS.md and Android SDK.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../bus/TitanDataBus');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const { TITAN_TYPE, castTypedValue } = require('../compiler/TitanTypeSystem');

const intentListeners = new Map(); // "reg:slot" -> Set of callbacks

function makeIntentNode(name, reg, slots, namespace = 'Intent') {
    const node = { _reg: reg, _name: name };
    for (const [slotName, slotIdx] of Object.entries(slots)) {
        const qualifiedName = `${namespace}.${name}.${slotName}`;
        const existing = globalSymbolTable.lookup(qualifiedName);
        const slotType = existing ? existing.type : TITAN_TYPE.STRING;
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
                const listeners = intentListeners.get(key);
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
                if (!intentListeners.has(key)) {
                    intentListeners.set(key, new Set());
                }
                intentListeners.get(key).add(callback);
                if (currentValue !== null) {
                    callback(currentValue);
                }
                return () => {
                    const set = intentListeners.get(key);
                    if (set) set.delete(callback);
                };
            }
        };
    }
    return node;
}

module.exports = {
    makeIntentNode,
    intentListeners
};
