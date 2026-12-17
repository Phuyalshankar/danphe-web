/**
 * Bank06_Timers.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x5000 - 0x501F / 20480 - 20511).
 * Governs Hardware Pulse Timers (TP), Delay Timers, and Timer State.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x5000;
const REGISTER_NAME = 'Timer';

const Timers = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    pulseMs: 1,
    delayMs: 2,
    state: 3,
    trigger: 4,
    targetPin: 5
}, 'Hardware');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Timers
};
