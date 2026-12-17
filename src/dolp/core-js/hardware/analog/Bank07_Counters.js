/**
 * Bank07_Counters.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x5100 - 0x511F / 20736 - 20767).
 * Governs Hardware Up/Down Counters, Target Thresholds, and Reset.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x5100;
const REGISTER_NAME = 'Counter';

const Counters = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    current: 1,
    target: 2,
    step: 3,
    inc: 4,
    dec: 5,
    reset: 6
}, 'Hardware');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Counters
};
