/**
 * Bank03_WALJournal.js
 * Danphe-Native Pro Storage Engine
 *
 * Registers 0x0320 - 0x0321: Write-Ahead Log Engine
 * Governs WAL_Ctrl (0x0320) and WAL_Metrics (0x0321).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeStorageNode } = require('../StorageNodeFactory');

const WALNode = {
    ctrl:    makeStorageNode('WAL_Ctrl', 0x0320, { state: 0, flush: 1, checkpoint: 2, autoSyncMs: 3 }),
    metrics: makeStorageNode('WAL_Metrics', 0x0321, { logSizeKb: 0, txCount: 1, unsyncedBytes: 2 })
};

module.exports = {
    address: 0x0320,
    name: 'WAL',
    node: WALNode
};
