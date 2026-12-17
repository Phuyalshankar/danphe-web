/**
 * Bank02_VideoCompositing.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x4100 - 0x411F / 16640 - 16671).
 * Governs Video Opacity, Scale, Rotation, Pos X, Pos Y, Corner Radius, and Blur.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x4100;
const REGISTER_NAME = 'Video';

const VideoCompositing = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    opacity: 0,
    scale: 1,
    rotation: 2,
    posX: 3,
    posY: 4,
    cornerRadius: 5,
    blur: 6
}, 'Analog');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: VideoCompositing
};
