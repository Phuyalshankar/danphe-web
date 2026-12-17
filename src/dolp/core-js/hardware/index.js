/**
 * index.js
 * Danphe-Native Pro Hardware Package
 *
 * Modular exports for native hardware peripherals and sensors.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { HardwareRegistry, Hardware, Sensor } = require('./HardwareRegistry');
const { AnalogRegistry, Analog } = require('./analog');

module.exports = {
    HardwareRegistry,
    Hardware,
    Sensor,
    AnalogRegistry,
    Analog
};
