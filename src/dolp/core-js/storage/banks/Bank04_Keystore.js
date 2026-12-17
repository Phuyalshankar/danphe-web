/**
 * Bank04_Keystore.js
 * Danphe-Native Pro Storage Engine
 *
 * Register 0x0340: REG_STORAGE_KEYSTORE (Hardware Secure Keystore)
 * Governs opCode (EncryptStore, DecryptLoad, Delete), keyAliasId, authRequired, and status.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeStorageNode } = require('../StorageNodeFactory');

const KeystoreNode = makeStorageNode('Keystore', 0x0340, {
    opCode: 0,       // 1=EncryptStore, 2=DecryptLoad, 3=Delete
    keyAliasId: 1,   // Integer ID for crypto key
    authRequired: 2, // 1=Biometric/PIN required
    status: 3        // 0=Idle, 1=Success, 2=Failed
});

module.exports = {
    address: 0x0340,
    name: 'Keystore',
    node: KeystoreNode
};
