/**
 * Bank09_MotionSensors.js
 * Danphe-Native Pro Hardware Engine
 *
 * Registers 0x0121 - 0x0127: Motion & Inertial Sensors
 * Governs Accelerometer, Gyroscope, Gravity, LinearAcceleration, RotationVector, StepCounter, and StepDetector.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const MotionSensors = {
    Accelerometer: makeHardwareNode('Accelerometer', 0x0121, { power: 0, x: 1, y: 2, z: 3 }, 'Sensor'),
    Gyroscope: makeHardwareNode('Gyroscope', 0x0122, { power: 0, x: 1, y: 2, z: 3 }, 'Sensor'),
    Gravity: makeHardwareNode('Gravity', 0x0123, { power: 0, x: 1, y: 2, z: 3 }, 'Sensor'),
    LinearAcceleration: makeHardwareNode('LinearAcceleration', 0x0124, { power: 0, x: 1, y: 2, z: 3 }, 'Sensor'),
    RotationVector: makeHardwareNode('RotationVector', 0x0125, { power: 0, x: 1, y: 2, z: 3, w: 4 }, 'Sensor'),
    StepCounter: makeHardwareNode('StepCounter', 0x0126, { power: 0, steps: 1 }, 'Sensor'),
    StepDetector: makeHardwareNode('StepDetector', 0x0127, { power: 0, detected: 1 }, 'Sensor')
};

module.exports = MotionSensors;
