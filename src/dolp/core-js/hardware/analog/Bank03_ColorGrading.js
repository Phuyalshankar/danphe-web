/**
 * Bank03_ColorGrading.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x4200 - 0x421F / 16896 - 16927).
 * Governs Color Exposure, Contrast, Saturation, Temp Kelvin, Tint Magenta, Highlights, Shadows.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x4200;
const REGISTER_NAME = 'Color';

const ColorGrading = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    exposure: 0,
    contrast: 1,
    saturation: 2,
    tempKelvin: 3,
    tintMagenta: 4,
    highlights: 5,
    shadows: 6
}, 'Analog');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: ColorGrading
};
