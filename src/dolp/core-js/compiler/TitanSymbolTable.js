/**
 * TitanSymbolTable.js
 * Danphe-Native Pro Compiler
 *
 * Bi-directional Symbol Registry mapping human-readable names to 16-bit register addresses, 8-bit slots, and TITAN_TYPEs.
 * Pre-populates fixed Android Hardware, Sensor, and Telemetry registers.
 * 100% REGEX-FREE, 100% ZERO-JSON.
 */

'use strict';

const { TITAN_TYPE } = require('./TitanTypeSystem');

class TitanSymbolTable {
    constructor() {
        this.nameToCoordinate = new Map(); // "User.name" -> { reg, slot, type }
        this.coordinateToName = new Map(); // "24576:1" -> "User.name"
        this.initFixedHardwareSymbols();
    }

    /**
     * Register a named symbol with its 16-bit register, 8-bit slot, and optional type.
     * @param {string} qualifiedName - e.g. "User.email" or "Hardware.Torch"
     * @param {number} reg - 16-bit register address
     * @param {number} slot - 8-bit slot index
     * @param {number} [type=TITAN_TYPE.RAW] - TITAN_TYPE enum
     */
    register(qualifiedName, reg, slot, type = TITAN_TYPE.RAW) {
        const existing = this.nameToCoordinate.get(qualifiedName);
        const effectiveType = (type !== TITAN_TYPE.RAW) ? type : (existing ? existing.type : TITAN_TYPE.RAW);
        const coordKey = `${reg}:${slot}`;
        this.nameToCoordinate.set(qualifiedName, { reg, slot, type: effectiveType });
        this.coordinateToName.set(coordKey, qualifiedName);
    }

    /**
     * Lookup coordinate by name.
     * @param {string} qualifiedName
     * @returns {{ reg: number, slot: number, type: number } | undefined}
     */
    lookup(qualifiedName) {
        return this.nameToCoordinate.get(qualifiedName);
    }

    /**
     * Reverse lookup name by coordinate for debug logging.
     * @param {number} reg
     * @param {number} slot
     * @returns {string}
     */
    resolveName(reg, slot) {
        const coordKey = `${reg}:${slot}`;
        return this.coordinateToName.get(coordKey) || `0x${reg.toString(16).padStart(4, '0')}:${slot}`;
    }

    /**
     * Format a debug inspection string without JSON.stringify.
     * @param {number} reg
     * @param {number} slot
     * @param {*} value
     * @returns {string}
     */
    formatInspect(reg, slot, value) {
        const symbolName = this.resolveName(reg, slot);
        const strVal = (value !== null && typeof value === 'object') ? '[BinaryBuffer]' : String(value);
        return `[${symbolName}] ➔ ${strVal}`;
    }

    /**
     * Pre-populate official Fixed Hardware & Sensor registers from register-plan/04_HARDWARE_DEV_REGISTERS.md
     */
    initFixedHardwareSymbols() {
        // System Auth & Multi-Tenant Capability Slots (0x0005 - 0x0007)
        this.register('Auth.role', 0x0005, 0, TITAN_TYPE.STRING);
        this.register('Auth.caps', 0x0006, 0, TITAN_TYPE.STRING);
        this.register('Auth.tenant', 0x0007, 0, TITAN_TYPE.STRING);

        // Universal Target Directives (0x00E0 - 0x00EF)
        this.register('Target.flip', 0x00E1, 0, TITAN_TYPE.UINT8);
        this.register('Target.save', 0x00E2, 0, TITAN_TYPE.UINT8);
        this.register('Target.delete', 0x00E3, 0, TITAN_TYPE.UINT8);
        this.register('Target.mirror', 0x00E4, 0, TITAN_TYPE.UINT8);
        this.register('Target.editable', 0x00E5, 0, TITAN_TYPE.UINT8);
        this.register('Target.add', 0x00E6, 0, TITAN_TYPE.UINT8);
        this.register('Target.search', 0x00E7, 0, TITAN_TYPE.UINT8);
        this.register('Target.filter', 0x00E8, 0, TITAN_TYPE.UINT8);
        this.register('Target.sort', 0x00E9, 0, TITAN_TYPE.UINT8);
        this.register('Target.clear', 0x00EA, 0, TITAN_TYPE.UINT8);
        this.register('Target.swap', 0x00EB, 0, TITAN_TYPE.UINT8);
        this.register('Target.paginate', 0x00EC, 0, TITAN_TYPE.UINT8);
        this.register('Target.print', 0x00ED, 0, TITAN_TYPE.UINT8);
        this.register('Target.ack', 0x00EE, 0, TITAN_TYPE.UINT8);
        this.register('Target.batch', 0x00EF, 0, TITAN_TYPE.UINT8);

        // Dev Telemetry (0x00A0 - 0x00A3)
        this.register('Dev.status', 0x00A0, 0, TITAN_TYPE.UINT8);
        this.register('Dev.patchCount', 0x00A1, 0, TITAN_TYPE.INT32);
        this.register('Dev.devices', 0x00A2, 0, TITAN_TYPE.UINT16);

        // Hardware.Camera (0x0101)
        this.register('Hardware.Camera', 0x0101, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Camera.state', 0x0101, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Camera.facing', 0x0101, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Camera.flash', 0x0101, 2, TITAN_TYPE.UINT8);
        this.register('Hardware.Camera.fps', 0x0101, 3, TITAN_TYPE.UINT16);
        this.register('Hardware.Camera.zoom', 0x0101, 4, TITAN_TYPE.UINT16);

        // Hardware.Audio (0x0102)
        this.register('Hardware.Audio', 0x0102, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Audio.micMute', 0x0102, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Audio.volume', 0x0102, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Audio.speakerVol', 0x0102, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Audio.headset', 0x0102, 2, TITAN_TYPE.UINT8);
        this.register('Hardware.Audio.record', 0x0102, 3, TITAN_TYPE.UINT8);

        // Hardware.Torch (0x0103)
        this.register('Hardware.Torch', 0x0103, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Torch.state', 0x0103, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Torch.strength', 0x0103, 1, TITAN_TYPE.UINT8);

        // Hardware.Haptic (0x0104)
        this.register('Hardware.Haptic', 0x0104, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.Haptic.pulse', 0x0104, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.Haptic.pulseMs', 0x0104, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.Haptic.effect', 0x0104, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Haptic.amplitude', 0x0104, 2, TITAN_TYPE.UINT8);

        // Hardware.Display (0x0105)
        this.register('Hardware.Display', 0x0105, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Display.brightness', 0x0105, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Display.autoBright', 0x0105, 1, TITAN_TYPE.BOOL);
        this.register('Hardware.Display.refreshRate', 0x0105, 2, TITAN_TYPE.UINT16);
        this.register('Hardware.Display.orientation', 0x0105, 3, TITAN_TYPE.UINT8);

        // Hardware.Battery (0x0106)
        this.register('Hardware.Battery', 0x0106, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Battery.health', 0x0106, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Battery.level', 0x0106, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Battery.charging', 0x0106, 2, TITAN_TYPE.UINT8);
        this.register('Hardware.Battery.temp', 0x0106, 3, TITAN_TYPE.INT16);
        this.register('Hardware.Battery.voltage', 0x0106, 4, TITAN_TYPE.UINT16);

        // Hardware.Biometrics (0x0107)
        this.register('Hardware.Biometrics', 0x0107, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Biometrics.available', 0x0107, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Biometrics.trigger', 0x0107, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Biometrics.result', 0x0107, 2, TITAN_TYPE.UINT8);

        // Motion Sensors (0x0121 - 0x0127)
        this.register('Sensor.Accelerometer', 0x0121, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Accelerometer.power', 0x0121, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Accelerometer.x', 0x0121, 1, TITAN_TYPE.INT16);
        this.register('Sensor.Accelerometer.y', 0x0121, 2, TITAN_TYPE.INT16);
        this.register('Sensor.Accelerometer.z', 0x0121, 3, TITAN_TYPE.INT16);
        this.register('Hardware.Accelerometer', 0x0121, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Accelerometer.power', 0x0121, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Accelerometer.x', 0x0121, 1, TITAN_TYPE.INT16);
        this.register('Hardware.Accelerometer.y', 0x0121, 2, TITAN_TYPE.INT16);
        this.register('Hardware.Accelerometer.z', 0x0121, 3, TITAN_TYPE.INT16);

        this.register('Sensor.Gyroscope', 0x0122, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Gyroscope.power', 0x0122, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Gyroscope.x', 0x0122, 1, TITAN_TYPE.INT16);
        this.register('Sensor.Gyroscope.y', 0x0122, 2, TITAN_TYPE.INT16);
        this.register('Sensor.Gyroscope.z', 0x0122, 3, TITAN_TYPE.INT16);
        this.register('Hardware.Gyroscope', 0x0122, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Gyroscope.power', 0x0122, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Gyroscope.x', 0x0122, 1, TITAN_TYPE.INT16);
        this.register('Hardware.Gyroscope.y', 0x0122, 2, TITAN_TYPE.INT16);
        this.register('Hardware.Gyroscope.z', 0x0122, 3, TITAN_TYPE.INT16);

        this.register('Sensor.Gravity', 0x0123, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Gravity.power', 0x0123, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Gravity.x', 0x0123, 1, TITAN_TYPE.INT16);
        this.register('Sensor.Gravity.y', 0x0123, 2, TITAN_TYPE.INT16);
        this.register('Sensor.Gravity.z', 0x0123, 3, TITAN_TYPE.INT16);
        this.register('Hardware.Gravity', 0x0123, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.LinearAcceleration', 0x0124, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.LinearAcceleration.power', 0x0124, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.LinearAcceleration.x', 0x0124, 1, TITAN_TYPE.INT16);
        this.register('Sensor.LinearAcceleration.y', 0x0124, 2, TITAN_TYPE.INT16);
        this.register('Sensor.LinearAcceleration.z', 0x0124, 3, TITAN_TYPE.INT16);
        this.register('Hardware.LinearAcceleration', 0x0124, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.RotationVector', 0x0125, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.RotationVector.power', 0x0125, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.RotationVector.x', 0x0125, 1, TITAN_TYPE.INT16);
        this.register('Sensor.RotationVector.y', 0x0125, 2, TITAN_TYPE.INT16);
        this.register('Sensor.RotationVector.z', 0x0125, 3, TITAN_TYPE.INT16);
        this.register('Sensor.RotationVector.w', 0x0125, 4, TITAN_TYPE.INT16);
        this.register('Hardware.RotationVector', 0x0125, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.StepCounter', 0x0126, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.StepCounter.power', 0x0126, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.StepCounter.steps', 0x0126, 1, TITAN_TYPE.INT32);
        this.register('Hardware.StepCounter', 0x0126, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.StepCounter.power', 0x0126, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.StepCounter.steps', 0x0126, 1, TITAN_TYPE.INT32);

        this.register('Sensor.StepDetector', 0x0127, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.StepDetector.power', 0x0127, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.StepDetector.detected', 0x0127, 1, TITAN_TYPE.BOOL);
        this.register('Hardware.StepDetector', 0x0127, 0, TITAN_TYPE.BOOL);

        // Environmental Sensors (0x0141 - 0x0146)
        this.register('Sensor.MagneticField', 0x0141, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.MagneticField.power', 0x0141, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.MagneticField.x', 0x0141, 1, TITAN_TYPE.INT16);
        this.register('Sensor.MagneticField.y', 0x0141, 2, TITAN_TYPE.INT16);
        this.register('Sensor.MagneticField.z', 0x0141, 3, TITAN_TYPE.INT16);
        this.register('Hardware.MagneticField', 0x0141, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.Proximity', 0x0142, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Proximity.power', 0x0142, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Proximity.state', 0x0142, 1, TITAN_TYPE.BOOL);
        this.register('Sensor.Proximity.near', 0x0142, 1, TITAN_TYPE.BOOL);
        this.register('Sensor.Proximity.distance', 0x0142, 2, TITAN_TYPE.INT16);
        this.register('Hardware.Proximity', 0x0142, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Proximity.power', 0x0142, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Proximity.state', 0x0142, 1, TITAN_TYPE.BOOL);
        this.register('Hardware.Proximity.near', 0x0142, 1, TITAN_TYPE.BOOL);
        this.register('Hardware.Proximity.distance', 0x0142, 2, TITAN_TYPE.INT16);

        this.register('Sensor.Light', 0x0143, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Light.power', 0x0143, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Light.lux', 0x0143, 1, TITAN_TYPE.INT16);
        this.register('Hardware.Light', 0x0143, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Light.power', 0x0143, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Light.lux', 0x0143, 1, TITAN_TYPE.INT16);

        this.register('Sensor.Pressure', 0x0144, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Pressure.power', 0x0144, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Pressure.hPa', 0x0144, 1, TITAN_TYPE.INT32);
        this.register('Hardware.Pressure', 0x0144, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.Temperature', 0x0145, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Temperature.power', 0x0145, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Temperature.celsius', 0x0145, 1, TITAN_TYPE.INT16);
        this.register('Hardware.Temperature', 0x0145, 0, TITAN_TYPE.BOOL);

        this.register('Sensor.Humidity', 0x0146, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Humidity.power', 0x0146, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.Humidity.percentage', 0x0146, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Humidity', 0x0146, 0, TITAN_TYPE.BOOL);

        // Wireless & Connectivity (0x0161 - 0x0164)
        this.register('Hardware.Wifi', 0x0161, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Wifi.state', 0x0161, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Wifi.rssi', 0x0161, 1, TITAN_TYPE.INT8);
        this.register('Hardware.Wifi.ssid', 0x0161, 2, TITAN_TYPE.STRING);

        this.register('Hardware.Bluetooth', 0x0162, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Bluetooth.state', 0x0162, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Bluetooth.scan', 0x0162, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Bluetooth.devices', 0x0162, 2, TITAN_TYPE.UINT8);

        this.register('Hardware.Location', 0x0163, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Location.power', 0x0163, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Location.lat', 0x0163, 1, TITAN_TYPE.INT32);
        this.register('Hardware.Location.latitude', 0x0163, 1, TITAN_TYPE.INT32);
        this.register('Hardware.Location.lng', 0x0163, 2, TITAN_TYPE.INT32);
        this.register('Hardware.Location.longitude', 0x0163, 2, TITAN_TYPE.INT32);
        this.register('Hardware.Location.alt', 0x0163, 3, TITAN_TYPE.INT32);
        this.register('Hardware.Location.speed', 0x0163, 4, TITAN_TYPE.INT32);
        this.register('Hardware.Location.bearing', 0x0163, 5, TITAN_TYPE.INT16);
        this.register('Hardware.LocationSurvey', 0x0168, 0, TITAN_TYPE.INT8);
        this.register('Hardware.LocationSurvey.points', 0x0168, 1, TITAN_TYPE.INT16);
        this.register('Hardware.LocationSurvey.area', 0x0168, 2, TITAN_TYPE.INT32);
        this.register('Hardware.LocationSurvey.perimeter', 0x0168, 3, TITAN_TYPE.INT32);
        this.register('Network.UdpTelemetry', 0x0440, 0, TITAN_TYPE.INT16);

        this.register('Hardware.NFC', 0x0164, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.NFC.state', 0x0164, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.NFC.tagDetect', 0x0164, 1, TITAN_TYPE.BOOL);

        // Wireless Extended (0x0165 - 0x0167)
        this.register('Hardware.Cellular', 0x0165, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Cellular.state', 0x0165, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Cellular.signal', 0x0165, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.Cellular.networkType', 0x0165, 2, TITAN_TYPE.UINT8);

        this.register('Hardware.Ethernet', 0x0166, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Ethernet.state', 0x0166, 0, TITAN_TYPE.UINT8);

        this.register('Hardware.Hotspot', 0x0167, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Hotspot.state', 0x0167, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Hotspot.clients', 0x0167, 1, TITAN_TYPE.UINT8);

        // Smartwatch Health (0x012A - 0x012C)
        this.register('Sensor.HeartRate', 0x012A, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.HeartRate.power', 0x012A, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.HeartRate.bpm', 0x012A, 1, TITAN_TYPE.UINT16);
        this.register('Sensor.HeartRate.contact', 0x012A, 2, TITAN_TYPE.BOOL);
        this.register('Hardware.HeartRate', 0x012A, 1, TITAN_TYPE.UINT16);

        this.register('Sensor.SpO2', 0x012B, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.SpO2.power', 0x012B, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.SpO2.val', 0x012B, 1, TITAN_TYPE.UINT8);

        this.register('Sensor.WristTilt', 0x012C, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.WristTilt.power', 0x012C, 0, TITAN_TYPE.BOOL);
        this.register('Sensor.WristTilt.tilt', 0x012C, 1, TITAN_TYPE.BOOL);

        // Automotive & EV Dashboard (0x0170 - 0x0174)
        this.register('Hardware.Vehicle', 0x0170, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.power', 0x0170, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.speed', 0x0170, 1, TITAN_TYPE.UINT16);
        this.register('Hardware.Vehicle.rpm', 0x0170, 2, TITAN_TYPE.UINT16);
        this.register('Hardware.Vehicle.soc', 0x0170, 3, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.gear', 0x0170, 4, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.indicator', 0x0170, 5, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.headlight', 0x0170, 6, TITAN_TYPE.UINT8);
        this.register('Hardware.Vehicle.odometer', 0x0170, 7, TITAN_TYPE.INT32);

        this.register('Hardware.VehicleClimate', 0x0171, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.VehicleClimate.power', 0x0171, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.VehicleClimate.driverTemp', 0x0171, 1, TITAN_TYPE.INT16);
        this.register('Hardware.VehicleClimate.passTemp', 0x0171, 2, TITAN_TYPE.INT16);
        this.register('Hardware.VehicleClimate.fanSpeed', 0x0171, 3, TITAN_TYPE.UINT8);

        this.register('Hardware.VehicleDoors', 0x0172, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.VehicleDoors.driverDoor', 0x0172, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.VehicleDoors.passDoor', 0x0172, 1, TITAN_TYPE.BOOL);
        this.register('Hardware.VehicleDoors.trunk', 0x0172, 4, TITAN_TYPE.BOOL);
        this.register('Hardware.VehicleDoors.frunk', 0x0172, 5, TITAN_TYPE.BOOL);

        this.register('Hardware.VehicleTires', 0x0173, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.VehicleTires.fl', 0x0173, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.VehicleTires.fr', 0x0173, 1, TITAN_TYPE.UINT16);
        this.register('Hardware.VehicleTires.rl', 0x0173, 2, TITAN_TYPE.UINT16);
        this.register('Hardware.VehicleTires.rr', 0x0173, 3, TITAN_TYPE.UINT16);

        this.register('Hardware.VehicleCharging', 0x0174, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.VehicleCharging.plug', 0x0174, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.VehicleCharging.charging', 0x0174, 1, TITAN_TYPE.UINT8);
        this.register('Hardware.VehicleCharging.powerKw', 0x0174, 2, TITAN_TYPE.UINT16);
        this.register('Hardware.VehicleCharging.timeRemain', 0x0174, 3, TITAN_TYPE.UINT16);

        // Kiosk & POS (0x0178 - 0x017B)
        this.register('Hardware.ThermalPrinter', 0x0178, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.ThermalPrinter.status', 0x0178, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.ThermalPrinter.cut', 0x0178, 1, TITAN_TYPE.UINT8);

        this.register('Hardware.BarcodeScanner', 0x0179, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.BarcodeScanner.trigger', 0x0179, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.BarcodeScanner.event', 0x0179, 1, TITAN_TYPE.UINT8);

        this.register('Hardware.CashDrawer', 0x017A, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.CashDrawer.openPulse', 0x017A, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.CashDrawer.state', 0x017A, 1, TITAN_TYPE.BOOL);

        this.register('Hardware.SerialPort', 0x017B, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.SerialPort.state', 0x017B, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.SerialPort.baudRate', 0x017B, 1, TITAN_TYPE.UINT32);

        // MCU Hardware Bus Bridges (0x01A0 - 0x01DF)
        this.register('MCU.Bridge', 0x01A0, 0, TITAN_TYPE.UINT8);
        this.register('MCU.Bridge.state', 0x01A0, 0, TITAN_TYPE.UINT8);
        this.register('MCU.Bridge.fwVersion', 0x01A0, 1, TITAN_TYPE.UINT16);
        this.register('MCU.Bridge.heartbeat', 0x01A0, 2, TITAN_TYPE.UINT8);
        this.register('MCU.Bridge.reboot', 0x01A0, 3, TITAN_TYPE.UINT8);

        this.register('MCU.USB', 0x01A1, 0, TITAN_TYPE.UINT8);
        this.register('MCU.USB.state', 0x01A1, 0, TITAN_TYPE.UINT8);
        this.register('MCU.USB.baudRate', 0x01A1, 1, TITAN_TYPE.UINT32);

        this.register('MCU.SPI', 0x01A2, 0, TITAN_TYPE.UINT8);
        this.register('MCU.SPI.state', 0x01A2, 0, TITAN_TYPE.UINT8);
        this.register('MCU.SPI.clockMhz', 0x01A2, 1, TITAN_TYPE.UINT8);
        this.register('MCU.SPI.csPin', 0x01A2, 2, TITAN_TYPE.UINT8);

        this.register('MCU.UART', 0x01A3, 0, TITAN_TYPE.UINT8);
        this.register('MCU.UART.state', 0x01A3, 0, TITAN_TYPE.UINT8);
        this.register('MCU.UART.baudRate', 0x01A3, 1, TITAN_TYPE.UINT32);

        this.register('MCU.I2C', 0x01A4, 0, TITAN_TYPE.UINT8);
        this.register('MCU.I2C.state', 0x01A4, 0, TITAN_TYPE.UINT8);
        this.register('MCU.I2C.addr', 0x01A4, 1, TITAN_TYPE.UINT8);

        this.register('MCU.CAN', 0x01A5, 0, TITAN_TYPE.UINT8);
        this.register('MCU.CAN.state', 0x01A5, 0, TITAN_TYPE.UINT8);
        this.register('MCU.CAN.txId', 0x01A5, 1, TITAN_TYPE.UINT32);
        this.register('MCU.CAN.rxId', 0x01A5, 2, TITAN_TYPE.UINT32);

        this.register('MCU.GPIO.Pin0_15', 0x01B0, 0, TITAN_TYPE.UINT16);
        this.register('MCU.GPIO.Pin16_31', 0x01B1, 0, TITAN_TYPE.UINT16);
        this.register('MCU.GPIO.Read0_15', 0x01B4, 0, TITAN_TYPE.UINT16);
        this.register('MCU.GPIO.Read16_31', 0x01B5, 0, TITAN_TYPE.UINT16);

        // Titan C++ Relay Server Gateway (0x0400 - 0x043F)
        this.register('Relay.status', 0x0400, 0, TITAN_TYPE.UINT8);
        this.register('Relay.clients', 0x0401, 0, TITAN_TYPE.UINT16);
        this.register('Gateway.cmd', 0x0401, 0, TITAN_TYPE.UINT8);
        this.register('Gateway.inboundStatus', 0x0402, 0, TITAN_TYPE.UINT16);
        this.register('Api.filter', 0x0404, 0, TITAN_TYPE.UINT8);
        this.register('Api.sort', 0x0405, 0, TITAN_TYPE.UINT16);
        this.register('Api.pagination', 0x0406, 0, TITAN_TYPE.UINT16);
        this.register('Feed.weather', 0x0430, 0, TITAN_TYPE.UINT8);
        this.register('Feed.notification', 0x0431, 0, TITAN_TYPE.UINT8);
        this.register('Feed.orders', 0x0432, 0, TITAN_TYPE.UINT16);

        // Runtime Permissions Bank (0x0200 - 0x0218)
        const permNames = [
            ['Camera', 0x0200], ['RecordAudio', 0x0201], ['FineLocation', 0x0202],
            ['CoarseLocation', 0x0203], ['BackgroundLocation', 0x0204], ['MediaImages', 0x0205],
            ['MediaVideo', 0x0206], ['MediaAudio', 0x0207], ['PostNotifications', 0x0208],
            ['BluetoothScan', 0x0209], ['BluetoothConnect', 0x020A], ['BodySensors', 0x020D],
            ['ReadContacts', 0x0210], ['CallPhone', 0x0212], ['SendSms', 0x0214],
            ['ManageStorage', 0x0218]
        ];
        for (const [pName, pReg] of permNames) {
            this.register(`Permission.${pName}`, pReg, 0, TITAN_TYPE.UINT8);
            this.register(`Permission.${pName}.status`, pReg, 0, TITAN_TYPE.UINT8);
            this.register(`Permission.${pName}.request`, pReg, 1, TITAN_TYPE.UINT8);
            this.register(`Permission.${pName}.result`, pReg, 2, TITAN_TYPE.UINT8);
            this.register(`Permission.${pName}.rationale`, pReg, 3, TITAN_TYPE.UINT8);
        }

        // Android Intents & System Actions (0x0180 - 0x0183)
        this.register('Intent.User', 0x0180, 0, TITAN_TYPE.UINT8);
        this.register('Intent.User.view', 0x0180, 1, TITAN_TYPE.STRING);
        this.register('Intent.view', 0x0180, 1, TITAN_TYPE.STRING);
        this.register('Intent.openFile', 0x0180, 1, TITAN_TYPE.STRING);
        this.register('Intent.User.send', 0x0180, 2, TITAN_TYPE.STRING);
        this.register('Intent.send', 0x0180, 2, TITAN_TYPE.STRING);
        this.register('Intent.share', 0x0180, 2, TITAN_TYPE.STRING);
        this.register('Intent.User.sendTo', 0x0180, 3, TITAN_TYPE.STRING);
        this.register('Intent.User.dial', 0x0180, 4, TITAN_TYPE.STRING);
        this.register('Intent.dial', 0x0180, 4, TITAN_TYPE.STRING);
        this.register('Intent.User.call', 0x0180, 5, TITAN_TYPE.STRING);
        this.register('Intent.call', 0x0180, 5, TITAN_TYPE.STRING);
        this.register('Intent.User.search', 0x0180, 6, TITAN_TYPE.STRING);
        this.register('Intent.User.edit', 0x0180, 7, TITAN_TYPE.STRING);
        this.register('Intent.User.chooser', 0x0180, 8, TITAN_TYPE.STRING);

        this.register('Intent.Media', 0x0181, 0, TITAN_TYPE.UINT8);
        this.register('Intent.Media.imageCapture', 0x0181, 1, TITAN_TYPE.STRING);
        this.register('Intent.Media.videoCapture', 0x0181, 2, TITAN_TYPE.STRING);
        this.register('Intent.Media.getContent', 0x0181, 3, TITAN_TYPE.STRING);
        this.register('Intent.pickFile', 0x0181, 3, TITAN_TYPE.STRING);
        this.register('Intent.Media.pickContact', 0x0181, 4, TITAN_TYPE.STRING);
        this.register('Intent.Media.openDocument', 0x0181, 5, TITAN_TYPE.STRING);
        this.register('Intent.Media.openDocumentTree', 0x0181, 6, TITAN_TYPE.STRING);
        this.register('Intent.Media.createDocument', 0x0181, 7, TITAN_TYPE.STRING);
        this.register('Intent.Media.pickVisualMedia', 0x0181, 8, TITAN_TYPE.STRING);

        this.register('Intent.Print', 0x0184, 0, TITAN_TYPE.UINT8);
        this.register('Intent.Print.html', 0x0184, 1, TITAN_TYPE.STRING);
        this.register('Intent.printHtml', 0x0184, 1, TITAN_TYPE.STRING);
        this.register('Intent.Print.url', 0x0184, 2, TITAN_TYPE.STRING);
        this.register('Intent.printUrl', 0x0184, 2, TITAN_TYPE.STRING);
        this.register('Intent.Print.jobName', 0x0184, 3, TITAN_TYPE.STRING);

        this.register('Intent.Settings', 0x0182, 0, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.settings', 0x0182, 1, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.wifi', 0x0182, 2, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.bluetooth', 0x0182, 3, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.appDetails', 0x0182, 4, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.location', 0x0182, 5, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.date', 0x0182, 6, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.notifications', 0x0182, 7, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.overlay', 0x0182, 8, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.ignoreBatteryOpt', 0x0182, 9, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.nfc', 0x0182, 10, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.sound', 0x0182, 11, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.display', 0x0182, 12, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.airplane', 0x0182, 13, TITAN_TYPE.UINT8);
        this.register('Intent.Settings.biometricEnroll', 0x0182, 14, TITAN_TYPE.UINT8);

        this.register('Intent.Broadcast', 0x0183, 0, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.screenOn', 0x0183, 1, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.screenOff', 0x0183, 2, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.powerConnected', 0x0183, 3, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.powerDisconnected', 0x0183, 4, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.batteryLow', 0x0183, 5, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.airplaneMode', 0x0183, 6, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.userPresent', 0x0183, 7, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.headsetPlug', 0x0183, 8, TITAN_TYPE.UINT8);
        this.register('Intent.Broadcast.localeChanged', 0x0183, 9, TITAN_TYPE.STRING);
        this.register('Intent.Broadcast.bootCompleted', 0x0183, 10, TITAN_TYPE.UINT8);

        // CRUD RBAC Gate (BulkSelectionManager REG_CRUD_AUTH): 0=Guest, 1=Owner, 2=Admin
        this.register('Crud.role', 0x00E0, 0, TITAN_TYPE.UINT8);

        // Local Storage, WAL & File I/O (0x0300 - 0x0360)
        this.register('Storage.KV_Ctrl.opCode', 0x0300, 0, TITAN_TYPE.UINT8);
        this.register('Storage.KV_Ctrl.targetBank', 0x0300, 1, TITAN_TYPE.UINT8);
        this.register('Storage.KV_Ctrl.status', 0x0300, 2, TITAN_TYPE.UINT8);
        this.register('Storage.KV_Ctrl.error', 0x0300, 3, TITAN_TYPE.UINT8);

        this.register('Storage.KV_Key.hash', 0x0301, 0, TITAN_TYPE.INT32);
        this.register('Storage.KV_Key.len', 0x0301, 1, TITAN_TYPE.UINT16);
        this.register('Storage.KV_Key.strPtr', 0x0301, 2, TITAN_TYPE.UINT16);

        this.register('Storage.KV_Val.type', 0x0302, 0, TITAN_TYPE.UINT8);
        this.register('Storage.KV_Val.intVal', 0x0302, 1, TITAN_TYPE.INT32);
        this.register('Storage.KV_Val.len', 0x0302, 2, TITAN_TYPE.UINT16);
        this.register('Storage.KV_Val.dataPtr', 0x0302, 3, TITAN_TYPE.UINT16);

        this.register('Storage.WAL_Ctrl.state', 0x0320, 0, TITAN_TYPE.UINT8);
        this.register('Storage.WAL_Ctrl.flush', 0x0320, 1, TITAN_TYPE.UINT8);
        this.register('Storage.WAL_Ctrl.checkpoint', 0x0320, 2, TITAN_TYPE.UINT8);
        this.register('Storage.WAL_Ctrl.autoSyncMs', 0x0320, 3, TITAN_TYPE.UINT16);

        this.register('Storage.WAL_Metrics.logSizeKb', 0x0321, 0, TITAN_TYPE.INT32);
        this.register('Storage.WAL_Metrics.txCount', 0x0321, 1, TITAN_TYPE.INT32);
        this.register('Storage.WAL_Metrics.unsyncedBytes', 0x0321, 2, TITAN_TYPE.INT32);

        this.register('Storage.Keystore.opCode', 0x0340, 0, TITAN_TYPE.UINT8);
        this.register('Storage.Keystore.keyAliasId', 0x0340, 1, TITAN_TYPE.INT32);
        this.register('Storage.Keystore.authRequired', 0x0340, 2, TITAN_TYPE.UINT8);
        this.register('Storage.Keystore.status', 0x0340, 3, TITAN_TYPE.UINT8);

        this.register('Storage.File.opCode', 0x0360, 0, TITAN_TYPE.UINT8);
        this.register('Storage.File.fileId', 0x0360, 1, TITAN_TYPE.INT32);
        this.register('Storage.File.size', 0x0360, 2, TITAN_TYPE.INT32);
        this.register('Storage.File.path', 0x0360, 3, TITAN_TYPE.STRING);
        this.register('Storage.File.result', 0x0360, 4, TITAN_TYPE.UINT8);

        this.register('File.opCode', 0x0360, 0, TITAN_TYPE.UINT8);
        this.register('File.fileId', 0x0360, 1, TITAN_TYPE.INT32);
        this.register('File.size', 0x0360, 2, TITAN_TYPE.INT32);
        this.register('File.path', 0x0360, 3, TITAN_TYPE.STRING);
        this.register('File.result', 0x0360, 4, TITAN_TYPE.UINT8);

        // Message Modal (register-plan/10 §2): 0x0520 ctrl + 0x0521 free-form text
        this.register('Modal.ctrl.state', 0x0520, 0, TITAN_TYPE.UINT8);
        this.register('Modal.ctrl.presentation', 0x0520, 1, TITAN_TYPE.UINT8);
        this.register('Modal.ctrl.dismissOnTouch', 0x0520, 2, TITAN_TYPE.UINT8);
        this.register('Modal.ctrl.componentReg', 0x0520, 3, TITAN_TYPE.UINT16);
        this.register('Modal.ctrl.kind', 0x0520, 4, TITAN_TYPE.UINT8);
        this.register('Modal.ctrl.autoCloseMs', 0x0520, 5, TITAN_TYPE.UINT16);
        this.register('Modal.text.title', 0x0521, 0, TITAN_TYPE.STRING);
        this.register('Modal.text.message', 0x0521, 1, TITAN_TYPE.STRING);
        this.register('Modal.text.detail', 0x0521, 2, TITAN_TYPE.STRING);
        this.register('Modal.text.primaryLabel', 0x0521, 3, TITAN_TYPE.STRING);
        this.register('Modal.text.secondaryLabel', 0x0521, 4, TITAN_TYPE.STRING);

        // Navigation (0x0500 - 0x0501)
        this.register('Nav.ctrl', 0x0500, 0, TITAN_TYPE.UINT8);
        this.register('Nav.Ctrl.cmd', 0x0500, 0, TITAN_TYPE.UINT8);
        this.register('Nav.Ctrl.targetId', 0x0500, 1, TITAN_TYPE.UINT16);

        this.register('Nav.current', 0x0501, 0, TITAN_TYPE.UINT16);
        this.register('Nav.State.current', 0x0501, 0, TITAN_TYPE.UINT16);
        this.register('Nav.stackDepth', 0x0501, 1, TITAN_TYPE.UINT8);
        this.register('Nav.State.depth', 0x0501, 1, TITAN_TYPE.UINT8);

        // --- Official Titan-Bus (D:\titan-bus\include\titan_registers.h) Core & Hardware Map ---
        // Core & Navigation (0 - 999)
        this.register('System.busStatus', 1, 0, TITAN_TYPE.UINT8);
        this.register('System.heartbeat', 2, 0, TITAN_TYPE.UINT8);
        this.register('System.activeScreen', 10, 0, TITAN_TYPE.UINT16);
        this.register('System.drawerState', 11, 0, TITAN_TYPE.BOOL);
        this.register('System.themeMode', 12, 0, TITAN_TYPE.UINT8);
        this.register('System.errorMaster', 90, 0, TITAN_TYPE.UINT8);

        // Analog Audio Sliders (0x4000 - 0x4005)
        this.register('Analog.Audio.masterVol', 0x4000, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Audio.panStereo', 0x4001, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Audio.denoiseAi', 0x4002, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Audio.clarity', 0x4003, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Audio.ducking', 0x4004, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Audio.reverb', 0x4005, 0, TITAN_TYPE.UINT8);

        // Video Compositing Sliders (0x4100 - 0x4106)
        this.register('Analog.Video.opacity', 0x4100, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.scale', 0x4101, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.rotation', 0x4102, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.posX', 0x4103, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.posY', 0x4104, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.cornerRadius', 0x4105, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Video.blur', 0x4106, 0, TITAN_TYPE.UINT8);

        // Color Grading Sliders (0x4200 - 0x4206)
        this.register('Analog.Color.exposure', 0x4200, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.contrast', 0x4201, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.saturation', 0x4202, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.tempKelvin', 0x4203, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.tintMagenta', 0x4204, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.highlights', 0x4205, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Color.shadows', 0x4206, 0, TITAN_TYPE.UINT8);

        // Hardware GPIO PWM Out (0x4300 - 0x4302)
        this.register('Analog.Gpio.pwmStudioLight', 0x4300, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Gpio.pwmMotorFader', 0x4301, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Gpio.tallyIndicator', 0x4302, 0, TITAN_TYPE.UINT8);

        // Network & Analog Level Gauges (0x4400 - 0x4403)
        this.register('Analog.Gauge.wifiRssi', 0x4400, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Gauge.batteryLevel', 0x4401, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Gauge.cellularRssi', 0x4402, 0, TITAN_TYPE.UINT8);
        this.register('Analog.Gauge.volumeLevel', 0x4403, 0, TITAN_TYPE.UINT8);

        // Universal Studio Motion Animation (0x4700 - 0x4705)
        this.register('Studio.Anim.stage', 0x4700, 0, TITAN_TYPE.UINT8);
        this.register('Studio.Anim.opcode', 0x4701, 0, TITAN_TYPE.UINT8);
        this.register('Studio.Anim.duration', 0x4702, 0, TITAN_TYPE.INT16);
        this.register('Studio.Anim.easing', 0x4703, 0, TITAN_TYPE.UINT8);
        this.register('Studio.Anim.target', 0x4704, 0, TITAN_TYPE.UINT16);
        this.register('Studio.Anim.trigger', 0x4705, 0, TITAN_TYPE.UINT8);

        // Hardware Timers & Counters (0x5000 - 0x5106)
        this.register('Hardware.Timer.pulseMs', 0x5001, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.Timer.delayMs', 0x5002, 0, TITAN_TYPE.UINT16);
        this.register('Hardware.Timer.state', 0x5003, 0, TITAN_TYPE.UINT8);
        this.register('Hardware.Timer.trigger', 0x5004, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Timer.targetPin', 0x5005, 0, TITAN_TYPE.UINT16);

        this.register('Hardware.Counter.current', 0x5101, 0, TITAN_TYPE.INT32);
        this.register('Hardware.Counter.target', 0x5102, 0, TITAN_TYPE.INT32);
        this.register('Hardware.Counter.step', 0x5103, 0, TITAN_TYPE.INT32);
        this.register('Hardware.Counter.inc', 0x5104, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Counter.dec', 0x5105, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Counter.reset', 0x5106, 0, TITAN_TYPE.BOOL);

        // Hardware Relays & Coils (20000 - 20100)
        this.register('Hardware.Relay.base', 20000, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Relay.relay1', 20001, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Relay.relay2', 20002, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Relay.solenoid', 20010, 0, TITAN_TYPE.BOOL);
        this.register('Hardware.Relay.outputMask', 20100, 0, TITAN_TYPE.INT32);

        // Physical Sensors & Telemetry (30001 - 30004)
        this.register('Sensor.CpuLoad', 30001, 0, TITAN_TYPE.UINT8);
        this.register('Sensor.BatteryAdc', 30002, 0, TITAN_TYPE.UINT16);
        this.register('Sensor.TemperatureAdc', 30003, 0, TITAN_TYPE.INT16);
        this.register('Sensor.WifiRssiAdc', 30004, 0, TITAN_TYPE.INT16);

        // C++ Native Realtime Media Ring & Video Calling (0x0740 - 0x0746)
        this.register('Media.Ctrl', 0x0740, 0, TITAN_TYPE.UINT8);
        this.register('Media.Ctrl.cmd', 0x0740, 0, TITAN_TYPE.UINT8);
        this.register('Media.Ctrl.state', 0x0740, 1, TITAN_TYPE.UINT8);
        this.register('Media.Ctrl.mode', 0x0740, 2, TITAN_TYPE.UINT8);
        this.register('Media.VideoIn', 0x0741, 0, TITAN_TYPE.UINT16);
        this.register('Media.VideoIn.width', 0x0741, 0, TITAN_TYPE.UINT16);
        this.register('Media.VideoIn.height', 0x0741, 1, TITAN_TYPE.UINT16);
        this.register('Media.VideoIn.fps', 0x0741, 2, TITAN_TYPE.UINT8);
        this.register('Media.VideoOut', 0x0742, 0, TITAN_TYPE.INT32);
        this.register('Media.VideoOut.surface', 0x0742, 0, TITAN_TYPE.INT32);
        this.register('Media.VideoOut.mode', 0x0742, 1, TITAN_TYPE.UINT8);
        this.register('Media.VideoCodec', 0x0743, 0, TITAN_TYPE.UINT8);
        this.register('Media.AudioDsp', 0x0744, 0, TITAN_TYPE.UINT8);
        this.register('Media.AudioDsp.aec', 0x0744, 0, TITAN_TYPE.UINT8);
        this.register('Media.AudioDsp.nsLevel', 0x0744, 1, TITAN_TYPE.UINT8);
        this.register('Media.AudioRing', 0x0745, 0, TITAN_TYPE.INT32);
        this.register('Media.Metrics', 0x0746, 0, TITAN_TYPE.UINT8);
        this.register('Media.Metrics.fps', 0x0746, 0, TITAN_TYPE.UINT8);
        this.register('Media.Metrics.latency', 0x0746, 1, TITAN_TYPE.UINT16);
    }
}

// Global shared singleton table
const globalSymbolTable = new TitanSymbolTable();

module.exports = {
    TitanSymbolTable,
    globalSymbolTable
};
