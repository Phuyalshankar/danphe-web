/**
 * index.js
 * Danphe-Native Pro Permission Package
 *
 * Modular exports for 16 Android Runtime Permissions.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { PermissionRegistry, Permission } = require('./PermissionRegistry');

module.exports = {
    PermissionRegistry,
    Permission
};
