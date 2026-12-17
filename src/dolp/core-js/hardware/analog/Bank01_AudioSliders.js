/**
 * Bank01_AudioSliders.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x4000 - 0x401F / 16384 - 16415).
 * Governs Audio Master Vol, Pan Stereo, AI Denoise, Voice Clarity, Ducking, and Reverb.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x4000;
const REGISTER_NAME = 'Audio';

const AudioSliders = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    masterVol: 0,
    panStereo: 1,
    denoiseAi: 2,
    clarity: 3,
    ducking: 4,
    reverb: 5
}, 'Analog');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: AudioSliders
};
