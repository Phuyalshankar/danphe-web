/**
 * Bank08_Relays.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (20000 - 29999).
 * Governs Hardware Relays, Solenoid Locks, and GPIO Output Masks.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 20000;
const REGISTER_NAME = 'Relay';

const Relays = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    base: 0,
    relay1: 1,
    relay2: 2,
    solenoid: 10,
    outputMask: 100
}, 'Hardware');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Relays
};
