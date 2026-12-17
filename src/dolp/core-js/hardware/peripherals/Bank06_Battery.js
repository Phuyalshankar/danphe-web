/**
 * Bank06_Battery.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0106: REG_HW_BATTERY
 * Governs Battery health, level (0..100), charging status, temperature, and voltage.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0106;
const REGISTER_NAME = 'Battery';

const Battery = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    health: 0,
    level: 1,
    charging: 2,
    temp: 3,
    voltage: 4
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Battery
};
