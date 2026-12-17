/**
 * index.js
 * Danphe-Native Pro Core Entry Point
 *
 * Exposes Compiler, Register DSL, Hardware, Storage, Intents, and SISO Dual-Bus Protocol.
 * Explicit named exports for 100% IDE IntelliSense and auto-complete discovery.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const {
    reg,
    RegisterCell,
    Hardware,
    Sensor,
    Storage,
    Intent,
    Permission,
    Navigation,
    File,
    TitanMemoryAllocator,
    memoryAllocator,
    MEMORY_BANKS,
    METADATA_SLOTS,
    fnv1a32,
    TitanSymbolTable,
    globalSymbolTable,
    TITAN_TYPE,
    resolveTypeName,
    castTypedValue,
    getTypeByteSize,
    getTypeName,
    TitanParser,
    RegisterSlotNode,
    RegisterGroupNode,
    TitanLexer,
    TokenType,
    Token,
    TitanDiagnosticError,
    rxListeners
} = require('./compiler');

const { HardwareRegistry } = require('./hardware/HardwareRegistry');
const { AnalogRegistry, Analog } = require('./hardware/analog');
const { IntentRegistry } = require('./intent/IntentRegistry');
const { StorageRegistry } = require('./storage/StorageRegistry');
const { PermissionRegistry } = require('./permission/PermissionRegistry');
const { NavigationRegistry } = require('./navigation/NavigationRegistry');
const { UserDefinedRegistry } = require('./user-defined/UserDefinedRegistry');
const Tailwind12BankRegistry = require('./tailwind/Tailwind12BankRegistry');

const { dataBus, TitanDataBus } = require('./bus/TitanDataBus');
const { uiBus, TitanUIBus } = require('./bus/TitanUIBus');
const { DualBusProtocol, BusType, PacketOpcode } = require('./bus/DualBusProtocol');

module.exports = {
    // Modular Domain Registries
    HardwareRegistry,
    AnalogRegistry,
    Analog,
    IntentRegistry,
    StorageRegistry,
    PermissionRegistry,
    NavigationRegistry,
    UserDefinedRegistry,
    Tailwind12BankRegistry,
    // Primary Declarative Universal DSL Allocator
    reg,
    RegisterCell,
    rxListeners,

    // File I/O, Storage & Android Intents
    File,
    Storage,
    Intent,
    Permission,
    Navigation,

    // Native Hardware & Sensors
    Hardware,
    Sensor,

    // Memory Allocator & Partition Engine
    TitanMemoryAllocator,
    memoryAllocator,
    MEMORY_BANKS,
    METADATA_SLOTS,
    fnv1a32,

    // Bi-directional Symbol Registry
    TitanSymbolTable,
    globalSymbolTable,

    // Binary Type System
    TITAN_TYPE,
    resolveTypeName,
    castTypedValue,
    getTypeByteSize,
    getTypeName,

    // AST Parser & Lexer
    TitanParser,
    RegisterSlotNode,
    RegisterGroupNode,
    TitanLexer,
    TokenType,
    Token,
    TitanDiagnosticError,

    // Dual-Bus SISO Highway
    dataBus,
    TitanDataBus,
    uiBus,
    TitanUIBus,
    layoutBus: uiBus,
    TitanLayoutBus: TitanUIBus,
    DualBusProtocol,
    BusType,
    PacketOpcode
};
