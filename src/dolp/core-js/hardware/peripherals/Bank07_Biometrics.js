/**
 * Bank07_Biometrics.js
 * Danphe-Native Pro Hardware Engine
 *
 * Register 0x0107: REG_HW_BIOMETRICS
 * Governs Biometric availability (fingerprint/face), auth trigger, and auth result.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x0107;
const REGISTER_NAME = 'Biometrics';

const Biometrics = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    available: 0,
    trigger: 1,
    result: 2
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: Biometrics
};
