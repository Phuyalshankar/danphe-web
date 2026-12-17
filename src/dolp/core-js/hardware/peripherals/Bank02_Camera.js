/**
 * Bank02_Camera.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0101: REG_HW_CAMERA
 * Governs Camera state (0: off, 1: preview, 2: capturing), facing (0: back, 1: front), flash, fps, and zoom.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0101;
const REGISTER_NAME = 'Camera';

const Camera = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    state: 0,
    facing: 1,
    flash: 2,
    fps: 3,
    zoom: 4
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Camera
};
