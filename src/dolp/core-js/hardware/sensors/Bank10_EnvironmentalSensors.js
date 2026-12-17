/**
 * Bank10_EnvironmentalSensors.js
 * Danphe-Native Pro Hardware Engine
 *
 * Registers 0x0141 - 0x0146: Environmental & Ambient Sensors
 * Governs MagneticField, Proximity, Light, Pressure, Temperature, and Humidity.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const EnvironmentalSensors = {
    MagneticField: makeHardwareNode('MagneticField', 0x0141, { power: 0, x: 1, y: 2, z: 3 }, 'Sensor'),
    Proximity: makeHardwareNode('Proximity', 0x0142, { power: 0, state: 1, distance: 2 }, 'Sensor'),
    Light: makeHardwareNode('Light', 0x0143, { power: 0, lux: 1 }, 'Sensor'),
    Pressure: makeHardwareNode('Pressure', 0x0144, { power: 0, hPa: 1 }, 'Sensor'),
    Temperature: makeHardwareNode('Temperature', 0x0145, { power: 0, celsius: 1 }, 'Sensor'),
    Humidity: makeHardwareNode('Humidity', 0x0146, { power: 0, percentage: 1 }, 'Sensor')
};

EnvironmentalSensors.Proximity.near = EnvironmentalSensors.Proximity.state;

module.exports = EnvironmentalSensors;
