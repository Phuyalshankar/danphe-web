/**
 * index.js
 * Danphe-Native Pro Compiler Package
 *
 * Clean, modular exports for 100% Zero-Regex, Zero-JSON Compiler and Register Memory Allocator.
 * Kept strictly under 1000 lines.
 */

'use strict';

const { RegisterCell, reg, rxListeners } = require('./RegisterDSL');
const { TitanMemoryAllocator, memoryAllocator, MEMORY_BANKS, METADATA_SLOTS, fnv1a32 } = require('./TitanMemoryAllocator');
const { TitanSymbolTable, globalSymbolTable } = require('./TitanSymbolTable');
const { TITAN_TYPE, resolveTypeName, castTypedValue, getTypeByteSize, getTypeName } = require('./TitanTypeSystem');
const { TitanParser, RegisterSlotNode, RegisterGroupNode } = require('./TitanParser');
const TitanLexer = require('./TitanLexer');
const { TokenType, Token } = require('./TitanTokens');
const TitanDiagnosticError = require('./TitanDiagnostics');
const Hardware = require('../hardware/HardwareSymbols');
const { Sensor } = Hardware;
const Storage = require('../system/StorageSymbols');
const Intent = require('../system/IntentSymbols');
const Permission = require('../system/PermissionSymbols');
const Navigation = require('../system/NavigationSymbols');

module.exports = {
    // Declarative Universal DSL Allocator
    reg,
    RegisterCell,
    rxListeners,

    // Hardware, Sensors, Storage, Intents, Permissions & Navigation
    Hardware,
    Sensor,
    Storage,
    Intent,
    Permission,
    Navigation,
    File: Storage.File,

    // Memory Allocator & Partition Management
    TitanMemoryAllocator,
    memoryAllocator,
    MEMORY_BANKS,
    METADATA_SLOTS,
    fnv1a32,

    // Symbol Registry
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
    TitanDiagnosticError
};
