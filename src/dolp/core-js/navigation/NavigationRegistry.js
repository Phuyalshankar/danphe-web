/**
 * NavigationRegistry.js
 * Danphe-Native Pro Navigation Engine
 *
 * Master Registry and Coordinator for Navigation Stack & Screen Routing (0x0500 - 0x05FF).
 * Aligned with 10_NAVIGATION_AND_ROUTING.md.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../bus/TitanDataBus');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const { TITAN_TYPE, castTypedValue } = require('../compiler/TitanTypeSystem');

const navListeners = new Map();

function makeNavNode(name, reg, slots) {
    const node = { _reg: reg, _name: name };
    for (const [slotName, slotIdx] of Object.entries(slots)) {
        const qualifiedName = `Nav.${name}.${slotName}`;
        const slotType = TITAN_TYPE.UINT16;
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
                const listeners = navListeners.get(key);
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
                if (!navListeners.has(key)) {
                    navListeners.set(key, new Set());
                }
                navListeners.get(key).add(callback);
                if (currentValue !== null) {
                    callback(currentValue);
                }
                return () => {
                    const set = navListeners.get(key);
                    if (set) set.delete(callback);
                };
            }
        };
    }
    return node;
}

const CtrlNode = makeNavNode('Ctrl', 0x0500, {
    cmd: 0,       // 1=Push, 2=Pop, 3=Replace, 4=Reset
    targetId: 1   // 16-bit Target Screen Register Address
});

const StateNode = makeNavNode('State', 0x0501, {
    current: 0,   // Active screen register ID
    depth: 1      // Current navigation stack depth
});

const Navigation = {
    _reg: 0x0500,
    _name: 'Navigation',
    Ctrl: CtrlNode,
    State: StateNode,

    // Direct Ergonomic Navigation Shortcuts
    push: (screenReg) => {
        CtrlNode.targetId.tx(screenReg);
        CtrlNode.cmd.tx(1); // CMD_PUSH
    },
    pop: () => {
        CtrlNode.cmd.tx(2); // CMD_POP
    },
    replace: (screenReg) => {
        CtrlNode.targetId.tx(screenReg);
        CtrlNode.cmd.tx(3); // CMD_REPLACE
    },
    reset: () => {
        CtrlNode.cmd.tx(4); // CMD_RESET
    }
};

Navigation.Navigation = Navigation;
Object.freeze(Navigation);

class NavigationRegistry {
    static get Navigation() { return Navigation; }
}

module.exports = {
    NavigationRegistry,
    Navigation
};
