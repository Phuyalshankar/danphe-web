/**
 * index.js
 * Danphe-Native Pro Storage Package
 *
 * Modular exports for File I/O, Key-Value Store, WAL, and Hardware Keystore.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { StorageRegistry, Storage, File } = require('./StorageRegistry');

module.exports = {
    StorageRegistry,
    Storage,
    File
};
