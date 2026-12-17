/**
 * Bank05_Display.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0105: REG_HW_DISPLAY
 * Governs Display brightness, autoBright, refreshRate, and orientation.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0105;
const REGISTER_NAME = 'Display';

const Display = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    brightness: 0,
    autoBright: 1,
    refreshRate: 2,
    orientation: 3
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Display
};
