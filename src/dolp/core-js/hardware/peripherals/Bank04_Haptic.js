/**
 * Bank04_Haptic.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0104: REG_HW_HAPTIC
 * Governs Haptic vibration pulse, vibration effect ID, and amplitude.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0104;
const REGISTER_NAME = 'Haptic';

const Haptic = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    pulse: 0,
    effect: 1,
    amplitude: 2
});

Haptic.pulseMs = Haptic.pulse;

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Haptic
};
