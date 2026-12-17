/**
 * Bank04_GpioPwm.js
 * Danphe-Native Pro Analog Engine
 *
 * Aligned with D:\titan-bus\include\titan_registers.h (0x4300 - 0x431F / 17152 - 17183).
 * Governs GPIO PWM Studio Light, Motor Fader, and Tally Indicator.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const REGISTER_ADDRESS = 0x4300;
const REGISTER_NAME = 'Gpio';

const GpioPwm = makeHardwareNode(REGISTER_NAME, REGISTER_ADDRESS, {
    pwmStudioLight: 0,
    pwmMotorFader: 1,
    tallyIndicator: 2
}, 'Analog');

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: GpioPwm
};
