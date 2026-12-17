/**
 * HardwareRegistry.js
 * Danphe-Native Pro Hardware Engine
 *
 * Master Registry and Coordinator for all Native Hardware Peripherals & Sensors (0x0100 - 0x017F).
 * Enforces strict modularity and fault-isolation across Peripherals and Sensors.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const Bank01_Torch         = require('./peripherals/Bank01_Torch');
const Bank02_Camera        = require('./peripherals/Bank02_Camera');
const Bank03_Audio         = require('./peripherals/Bank03_Audio');
const Bank04_Haptic        = require('./peripherals/Bank04_Haptic');
const Bank05_Display       = require('./peripherals/Bank05_Display');
const Bank06_Battery       = require('./peripherals/Bank06_Battery');
const Bank07_Biometrics    = require('./peripherals/Bank07_Biometrics');
const Bank08_Connectivity  = require('./peripherals/Bank08_Connectivity');
const Bank09_MotionSensors = require('./sensors/Bank09_MotionSensors');
const Bank10_EnvironmentalSensors = require('./sensors/Bank10_EnvironmentalSensors');

const PERIPHERALS = [
    Bank01_Torch,
    Bank02_Camera,
    Bank03_Audio,
    Bank04_Haptic,
    Bank05_Display,
    Bank06_Battery,
    Bank07_Biometrics,
    Bank08_Connectivity.Wifi,
    Bank08_Connectivity.Bluetooth,
    Bank08_Connectivity.Location,
    Bank08_Connectivity.NFC
];

const Sensor = Object.freeze({
    ...Bank09_MotionSensors,
    ...Bank10_EnvironmentalSensors
});

const Hardware = {
    // Peripherals
    Camera: Bank02_Camera.node,
    Audio: Bank03_Audio.node,
    Torch: Bank01_Torch.node,
    Haptic: Bank04_Haptic.node,
    Display: Bank05_Display.node,
    Battery: Bank06_Battery.node,
    Biometrics: Bank07_Biometrics.node,
    Wifi: Bank08_Connectivity.Wifi.node,
    Bluetooth: Bank08_Connectivity.Bluetooth.node,
    Location: Bank08_Connectivity.Location.node,
    NFC: Bank08_Connectivity.NFC.node,

    // Sensor Direct Shortcuts
    Accelerometer: Sensor.Accelerometer,
    Gyroscope: Sensor.Gyroscope,
    Gravity: Sensor.Gravity,
    LinearAcceleration: Sensor.LinearAcceleration,
    RotationVector: Sensor.RotationVector,
    StepCounter: Sensor.StepCounter,
    StepDetector: Sensor.StepDetector,
    MagneticField: Sensor.MagneticField,
    Light: Sensor.Light,
    Proximity: Sensor.Proximity,
    Pressure: Sensor.Pressure,
    Temperature: Sensor.Temperature,
    Humidity: Sensor.Humidity,

    Sensor
};

Hardware.Hardware = Hardware;
Object.freeze(Hardware);

class HardwareRegistry {
    static get peripherals() { return PERIPHERALS; }
    static get Hardware() { return Hardware; }
    static get Sensor() { return Sensor; }

    static getPeripheral(name) {
        return Hardware[name] || null;
    }

    static getSensor(name) {
        return Sensor[name] || null;
    }
}

module.exports = {
    HardwareRegistry,
    Hardware,
    Sensor
};
