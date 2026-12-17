/**
 * Bank01_Torch.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0103: REG_HW_TORCH
 * Governs flashlight state (0: off, 1: on) and intensity strength (0..100).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0103;
const REGISTER_NAME = 'Torch';

const Torch = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    state: 0,
    strength: 1
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Torch
};
