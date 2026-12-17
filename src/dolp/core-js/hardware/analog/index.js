/**
 * index.js
 * Danphe-Native Pro Analog Engine
 *
 * 100% Bit-for-bit Parity with D:\titan-bus\include\titan_registers.h and D:\titan-bus\cpp\TitanMicroBus.hpp.
 * Kept strictly <= 1000 lines.
 */

'use strict';

const { AnalogRegistry, Analog } = require('./AnalogRegistry');

module.exports = {
    AnalogRegistry,
    Analog
};
