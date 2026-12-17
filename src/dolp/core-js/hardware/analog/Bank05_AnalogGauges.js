/**
 * Bank05_AnalogGauges.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x4400 - 0x441F / 17408 - 17439).
 * Governs Analog WiFi RSSI, Battery Level Gauge, Cellular RSSI, and Volume Level.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x4400;
const REGISTER_NAME = 'Gauge';

const AnalogGauges = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    wifiRssi: 0,
    batteryLevel: 1,
    cellularRssi: 2,
    volumeLevel: 3
}, 'Analog');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: AnalogGauges
};
