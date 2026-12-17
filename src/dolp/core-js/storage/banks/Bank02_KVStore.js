/**
 * Bank02_KVStore.js
 * Danphe-Native Pro Storage Engine
 *
 * Registers 0x0300 - 0x0302: Binary Key-Value Store
 * Governs KV_Ctrl (0x0300), KV_Key (0x0301), and KV_Val (0x0302).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeStorageNode } = require('../StorageNodeFactory');

const KVNode = {
    ctrl: makeStorageNode('KV_Ctrl', 0x0300, { opCode: 0, targetBank: 1, status: 2, error: 3 }),
    key:  makeStorageNode('KV_Key',  0x0301, { hash: 0, len: 1, strPtr: 2 }),
    val:  makeStorageNode('KV_Val',  0x0302, { type: 0, intVal: 1, len: 2, dataPtr: 3 })
};

module.exports = {
    address: 0x0300,
    name: 'KV',
    node: KVNode
};
