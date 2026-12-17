/**
 * HardwareSymbols.js
 * Danphe-Native Pro
 *
 * Predefined Named Hardware Register Coordinates aligned with Android SDK.
 * Implements register-plan/04_HARDWARE_DEV_REGISTERS.md.
 * Re-exports modular HardwareRegistry for 100% backward compatibility.
 * Kept strictly under 1000 lines.
 */

'use strict';

const { Hardware, Sensor, HardwareRegistry } = require('./HardwareRegistry');

module.exports = Hardware;
