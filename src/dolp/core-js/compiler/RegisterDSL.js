/**
 * RegisterDSL.js
 * Danphe-Native Pro Compiler
 *
 * Universal Declarative 16-Bit Register DSL & Dynamic Memory Allocator.
 * 100% PURE DYNAMIC ENTITY ALLOCATION: Zero hardcoded user/form models.
 * Automatically allocates 16-bit register addresses (0x8000+) and 8-bit slots (1..255)
 * for ANY arbitrary user entity on the fly:
 *
 * Examples:
 *   const userForm = reg('user { name: string, email: string }');
 *   const product  = reg('product { title: string, price: float }');
 *   const cart     = reg.cart('count: int', 'total: float');
 *   const order    = reg.order({ id: 'int', total: 'float' });
 *   const torch    = reg.torch;
 *   const file     = reg.file;
 *
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { TitanParser, RegisterGroupNode, RegisterSlotNode } = require('./TitanParser');
const { globalSymbolTable } = require('./TitanSymbolTable');
const { TITAN_TYPE, castTypedValue, resolveTypeName } = require('./TitanTypeSystem');
const { memoryAllocator } = require('./TitanMemoryAllocator');
const { dataBus } = require('../bus/TitanDataBus');
const Hardware = require('../hardware/HardwareSymbols');
const { Sensor } = Hardware;
const Storage = require('../system/StorageSymbols');
const Intent = require('../system/IntentSymbols');
const Permission = require('../system/PermissionSymbols');
const Navigation = require('../system/NavigationSymbols');

// In-memory bus event listeners for reactive JS binding
const rxListeners = new Map(); // "reg:slot" -> Set of callbacks

/**
 * RegisterCell represents a first-class named, type-safe register slot.
 */
class RegisterCell {
    /**
     * @param {string} name - Field name
     * @param {number} reg - 16-bit register address
     * @param {number} slot - 8-bit slot index
     * @param {string} qualifiedName - Fully qualified symbol name
     * @param {number} [type=TITAN_TYPE.RAW] - TITAN_TYPE enum
     */
    constructor(name, reg, slot, qualifiedName, type = TITAN_TYPE.RAW) {
        this.name = name;
        this.reg = reg;
        this.slot = slot;
        this.qualifiedName = qualifiedName;
        this.type = type;
        this._currentValue = null;
    }

    /**
     * Transmit value directly to the 16-bit register coordinate with type-safety.
     * @param {*} value - Primitive value or TypedArray buffer
     */
    tx(value) {
        const safeValue = castTypedValue(this.type, value);
        this._currentValue = safeValue;

        // 1. Dispatch over reactive JS highway
        const key = `${this.reg}:${this.slot}`;
        const listeners = rxListeners.get(key);
        if (listeners) {
            for (const cb of listeners) {
                try {
                    cb(safeValue);
                } catch (err) {
                    console.error(`[RegisterCell Error in ${this.qualifiedName}]`, err);
                }
            }
        }

        // 2. Dispatch to TitanDataBus (binary highway)
        try {
            dataBus.tx(this.reg, this.slot, safeValue);
        } catch (_) {
            // Safe in test/standalone environments
        }

        return this;
    }

    /**
     * Listen for incoming updates on this register coordinate.
     * @param {function(value: *): void} callback
     * @returns {function(): void} Unsubscribe function
     */
    rx(callback) {
        const key = `${this.reg}:${this.slot}`;
        if (!rxListeners.has(key)) {
            rxListeners.set(key, new Set());
        }
        rxListeners.get(key).add(callback);

        if (this._currentValue !== null) {
            callback(this._currentValue);
        }

        return () => {
            const set = rxListeners.get(key);
            if (set) set.delete(callback);
        };
    }

    get value() {
        return this._currentValue;
    }

    set value(v) {
        this.tx(v);
    }

    toString() {
        return `RegisterCell(${this.qualifiedName} @ 0x${this.reg.toString(16).padStart(4, '0')}:${this.slot} [Type: ${this.type}])`;
    }
}

/**
 * Build a JavaScript proxy/object tree from AST Node.
 * @param {import('./TitanParser').RegisterGroupNode} groupNode
 * @param {string} [prefix=""]
 * @returns {object}
 */
function buildProxyTree(groupNode, prefix = "") {
    const targetObj = {
        _reg: groupNode.baseReg,
        _name: groupNode.name
    };

    const currentPrefix = prefix ? `${prefix}.${groupNode.name}` : groupNode.name;
    globalSymbolTable.register(currentPrefix, groupNode.baseReg, 0, TITAN_TYPE.ACTION);

    for (const [fieldName, fieldNode] of groupNode.fields) {
        const qualifiedName = `${currentPrefix}.${fieldName}`;

        if (fieldNode.type === 'RegisterGroup') {
            targetObj[fieldName] = buildProxyTree(fieldNode, currentPrefix);
        } else {
            const cell = new RegisterCell(
                fieldName,
                fieldNode.reg,
                fieldNode.slot,
                qualifiedName,
                fieldNode.dataType || TITAN_TYPE.RAW
            );
            globalSymbolTable.register(qualifiedName, fieldNode.reg, fieldNode.slot, fieldNode.dataType || TITAN_TYPE.RAW);
            targetObj[fieldName] = cell;
        }
    }

    return targetObj;
}

/**
 * Helper to parse a field argument without regex.
 * Supports: "name: string", "name", or { name: "string", age: "int" }
 */
function parseFieldArgument(arg, fieldList) {
    if (typeof arg === 'string') {
        const colIdx = arg.indexOf(':');
        if (colIdx !== -1) {
            const fieldName = arg.slice(0, colIdx).trim();
            const typeStr = arg.slice(colIdx + 1).trim();
            fieldList.push({ name: fieldName, type: resolveTypeName(typeStr) });
        } else {
            fieldList.push({ name: arg.trim(), type: TITAN_TYPE.RAW });
        }
    } else if (typeof arg === 'object' && arg !== null) {
        for (const [k, v] of Object.entries(arg)) {
            const fieldType = typeof v === 'number' ? v : resolveTypeName(String(v));
            fieldList.push({ name: k.trim(), type: fieldType });
        }
    }
}

/**
 * Primary Declarative Core Function:
 * Dynamically assigns next 16-bit register address from TitanMemoryAllocator (0x8000+).
 *
 * @param {string|object} input - DSL string, Entity Descriptor, or Hardware/Storage Node
 * @param {number} [baseAddressOverride] - Optional base address override
 * @returns {object}
 */
function regCore(input, baseAddressOverride) {
    // 0. Register-backed Dynamic Array: const data = reg([...])
    if (Array.isArray(input)) {
        const list = input.slice();
        const baseAddr = baseAddressOverride !== undefined
            ? baseAddressOverride
            : memoryAllocator.allocate('list_' + Math.random().toString(36).slice(2, 6), 'USER_FORMS', Math.max(1, list.length));
        return {
            _isRegList: true,
            reg: baseAddr,
            slot: 0,
            items: list,
            get length() { return list.length; },
            map(fn) { return list.map(fn); },
            push(item) { list.push(item); return list.length; },
            set(idx, item) { if (idx >= 0 && idx < list.length) list[idx] = item; return this; },
            del(idx) { if (idx >= 0 && idx < list.length) list.splice(idx, 1); return this; },
            clear() { list.length = 0; return this; }
        };
    }

    // 1. Direct Hardware/Sensor/Storage node pass-through
    if (input && typeof input === 'object' && input._reg !== undefined) {
        return input;
    }

    // 2. Dynamic Entity Descriptor: reg.anyName('field: type', ...)
    if (input && typeof input === 'object' && input._isDescriptor === true) {
        const entityName = input.name;
        const fieldList = [];
        for (const arg of input.args) {
            parseFieldArgument(arg, fieldList);
        }

        const baseAddr = baseAddressOverride !== undefined
            ? baseAddressOverride
            : memoryAllocator.allocate(entityName, 'USER_FORMS', fieldList.length);

        const groupNode = new RegisterGroupNode(entityName, baseAddr);
        let slotIdx = 1;
        for (const field of fieldList) {
            groupNode.addField(new RegisterSlotNode(field.name, baseAddr, slotIdx++, field.type));
        }

        return buildProxyTree(groupNode);
    }

    // 3. String DSL: reg('user { name: string, email: string }') or reg('cart(total: float)')
    if (typeof input === 'string') {
        const trimmed = input.trim();

        // Shorthand keywords for Fixed OS banks
        const lower = trimmed.toLowerCase();
        if (lower === 'torch' || lower === 'hardware.torch') return Hardware.Torch;
        if (lower === 'camera' || lower === 'hardware.camera') return Hardware.Camera;
        if (lower === 'audio' || lower === 'hardware.audio') return Hardware.Audio;
        if (lower === 'battery' || lower === 'hardware.battery') return Hardware.Battery;
        if (lower === 'location' || lower === 'hardware.location') return Hardware.Location;
        if (lower === 'accelerometer' || lower === 'sensor.accelerometer' || lower === 'hardware.accelerometer') return Sensor.Accelerometer;
        if (lower === 'gyroscope' || lower === 'sensor.gyroscope' || lower === 'hardware.gyroscope') return Sensor.Gyroscope;
        if (lower === 'stepcounter' || lower === 'sensor.stepcounter' || lower === 'hardware.stepcounter') return Sensor.StepCounter;
        if (lower === 'light' || lower === 'sensor.light' || lower === 'hardware.light') return Sensor.Light;
        if (lower === 'proximity' || lower === 'sensor.proximity' || lower === 'hardware.proximity') return Sensor.Proximity;
        if (lower === 'file' || lower === 'storage.file') return Storage.File;
        if (lower === 'storage') return Storage;
        if (lower === 'intent' || lower === 'intent.user') return Intent.User;
        if (lower === 'intent.media') return Intent.Media;
        if (lower === 'intent.settings') return Intent.Settings;
        if (lower === 'intent.broadcast') return Intent.Broadcast;
        if (lower === 'permission' || lower === 'perms') return Permission;
        if (lower === 'navigation' || lower === 'nav') return Navigation;

        // Parse full DSL string
        let dslSource = trimmed;
        if (dslSource.indexOf('{') === -1 && dslSource.indexOf('(') === -1) {
            dslSource = `${dslSource} {}`;
        }

        // Dynamically allocate next 16-bit register in Dynamic User Space (0x8000+)
        let baseAddr = baseAddressOverride;
        if (baseAddr === undefined) {
            let nameEnd = 0;
            while (nameEnd < dslSource.length) {
                const c = dslSource.charCodeAt(nameEnd);
                if (c === 32 || c === 9 || c === 123 || c === 40 || c === 61) break;
                nameEnd++;
            }
            const groupName = dslSource.slice(0, nameEnd).trim() || 'entity';
            baseAddr = memoryAllocator.allocate(groupName, 'USER_FORMS');
        }

        const parser = new TitanParser(dslSource, baseAddr);
        const ast = parser.parse();
        return buildProxyTree(ast);
    }

    throw new Error(`[RegisterDSL] Invalid reg() input type: ${typeof input}`);
}

// Attach Fixed Framework & Hardware Singletons
regCore.hardware = Hardware;
regCore.sensor = Sensor;
regCore.torch = Hardware.Torch;
regCore.camera = Hardware.Camera;
regCore.audio = Hardware.Audio;
regCore.battery = Hardware.Battery;
regCore.location = Hardware.Location;
regCore.accelerometer = Sensor.Accelerometer;
regCore.gyroscope = Sensor.Gyroscope;
regCore.stepCounter = Sensor.StepCounter;
regCore.light = Sensor.Light;
regCore.proximity = Sensor.Proximity;
regCore.storage = Storage;
regCore.file = Storage.File;
regCore.intent = Intent;
regCore.permission = Permission;
regCore.navigation = Navigation;
regCore.nav = Navigation;

// Ergonomic Action Shortcuts
regCore.openFile = (uri) => Intent.openFile(uri);
regCore.pickFile = (mimeType) => Intent.pickFile(mimeType);
regCore.share = (text) => Intent.share(text);
regCore.dial = (num) => Intent.dial(num);

/**
 * Universal Dynamic Proxy:
 * Automatically auto-allocates 16-bit registers for ANY entity name without hardcoding!
 * e.g. reg.user(...), reg.product(...), reg.cart(...), reg.order(...)
 */
const reg = new Proxy(regCore, {
    get(target, prop) {
        if (typeof prop === 'string') {
            // 1. If it's a fixed property on regCore (torch, hardware, sensor, file, permission, etc.)
            if (prop in target) {
                return target[prop];
            }
            // 2. Pure Universal Dynamic Allocator:
            // Auto-assigns the register for ANY custom entity name!
            return (...args) => {
                return target({
                    _isDescriptor: true,
                    name: prop,
                    args
                });
            };
        }
        return target[prop];
    }
});

module.exports = {
    RegisterCell,
    reg,
    Hardware,
    Sensor,
    Storage,
    Intent,
    Permission,
    Navigation,
    File: Storage.File,
    rxListeners
};
