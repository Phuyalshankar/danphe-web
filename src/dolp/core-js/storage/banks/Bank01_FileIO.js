/**
 * Bank01_FileIO.js
 * Danphe-Native Pro Storage Engine
 *
 * Register 0x0360: REG_STORAGE_FILE (File Operations & Blob Cache)
 * Governs opCode (Open, Read, Write, Delete), fileId (FNV-1a hash), size, path, and result.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeStorageNode } = require('../StorageNodeFactory');

const REGISTER_ADDRESS = 0x0360;
const REGISTER_NAME = 'File';

const FileNode = makeStorageNode(REGISTER_NAME, REGISTER_ADDRESS, {
    opCode: 0,   // 1=Open, 2=Read, 3=Write, 4=Delete, 5=Exists
    fileId: 1,   // 32-bit FNV-1a File/Blob Hash ID
    size: 2,     // 32-bit Byte size
    path: 3,     // String File path / URI
    result: 4    // 0=Idle, 1=Success, 2=Error, 3=NotFound
});

// Ergonomic File helper methods
FileNode.open = function(filePath) {
    FileNode.path.tx(filePath);
    FileNode.opCode.tx(1); // OP_OPEN
};

FileNode.read = function(fileId) {
    FileNode.fileId.tx(fileId);
    FileNode.opCode.tx(2); // OP_READ
};

FileNode.write = function(fileId, byteSize) {
    FileNode.fileId.tx(fileId);
    FileNode.size.tx(byteSize);
    FileNode.opCode.tx(3); // OP_WRITE
};

FileNode.delete = function(fileId) {
    FileNode.fileId.tx(fileId);
    FileNode.opCode.tx(4); // OP_DELETE
};

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: FileNode
};
