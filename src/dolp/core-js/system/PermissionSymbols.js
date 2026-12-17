/**
 * PermissionSymbols.js
 * Danphe-Native Pro
 *
 * Predefined 16-Bit Register Coordinates for Android Runtime Permissions & Security.
 * Implements register-plan/06_PERMISSIONS_AND_SECURITY.md.
 * Re-exports modular PermissionRegistry for 100% backward compatibility.
 * Kept strictly under 1000 lines.
 */

'use strict';

const { Permission, PermissionRegistry } = require('../permission/PermissionRegistry');

module.exports = Permission;
