/**
 * StorageRegistry.js
 * Danphe-Native Pro Storage Engine
 *
 * Master Registry and Coordinator for Local Storage, Disk WAL, Secure Keystore, and File I/O (0x0300 - 0x03FF).
 * Enforces strict modularity and fault-isolation across Storage Banks.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const Bank01_FileIO      = require('./banks/Bank01_FileIO');
const Bank02_KVStore     = require('./banks/Bank02_KVStore');
const Bank03_WALJournal  = require('./banks/Bank03_WALJournal');
const Bank04_Keystore    = require('./banks/Bank04_Keystore');

const BANKS = [
    Bank01_FileIO,
    Bank02_KVStore,
    Bank03_WALJournal,
    Bank04_Keystore
];

const Storage = {
    _reg: 0x0300,
    _name: 'Storage',
    File: Bank01_FileIO.node,
    KV: Bank02_KVStore.node,
    WAL: Bank03_WALJournal.node,
    Keystore: Bank04_Keystore.node
};

Storage.Storage = Storage;
Object.freeze(Storage);

class StorageRegistry {
    static get banks() { return BANKS; }
    static get Storage() { return Storage; }
    static get File() { return Bank01_FileIO.node; }
}

module.exports = {
    StorageRegistry,
    Storage,
    File: Bank01_FileIO.node
};
