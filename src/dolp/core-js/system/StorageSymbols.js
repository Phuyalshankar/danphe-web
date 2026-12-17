/**
 * StorageSymbols.js
 * Danphe-Native Pro
 *
 * Predefined 16-Bit Register Coordinates for Local Storage, Disk WAL, Secure Keystore, and File I/O.
 * Implements register-plan/07_LOCAL_STORAGE_AND_WAL.md.
 * Re-exports modular StorageRegistry for 100% backward compatibility.
 * Kept strictly under 1000 lines.
 */

'use strict';

const { Storage, StorageRegistry, File } = require('../storage/StorageRegistry');

module.exports = Storage;
