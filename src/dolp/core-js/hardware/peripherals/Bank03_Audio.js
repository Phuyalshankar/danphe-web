/**
 * Bank03_Audio.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0102: REG_HW_AUDIO
 * Governs Audio micMute, volume, headset state, and audio record.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0102;
const REGISTER_NAME = 'Audio';

const Audio = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    micMute: 0,
    volume: 1,
    headset: 2,
    record: 3
});

Audio.speakerVol = Audio.volume;

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Audio
};
