/**
 * Bank08_Connectivity.js
 * Danphe-Native Pro Hardware Engine
 *
 * Registers 0x0161 - 0x0164: Connectivity & Radios
 * Governs Wifi (0x0161), Bluetooth (0x0162), Location GPS (0x0163), and NFC (0x0164).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeHardwareNode } = require('../HardwareNodeFactory');

const Wifi = makeHardwareNode('Wifi', 0x0161, {
    state: 0,
    rssi: 1,
    ssid: 2
});

const Bluetooth = makeHardwareNode('Bluetooth', 0x0162, {
    state: 0,
    scan: 1,
    devices: 2
});

const Location = makeHardwareNode('Location', 0x0163, {
    power: 0,
    lat: 1,
    lng: 2,
    alt: 3,
    speed: 4,
    bearing: 5
});

Location.latitude = Location.lat;
Location.longitude = Location.lng;

const NFC = makeHardwareNode('NFC', 0x0164, {
    state: 0,
    tagDetect: 1
});

module.exports = {
    Wifi: { address: 0x0161, name: 'Wifi', node: Wifi },
    Bluetooth: { address: 0x0162, name: 'Bluetooth', node: Bluetooth },
    Location: { address: 0x0163, name: 'Location', node: Location },
    NFC: { address: 0x0164, name: 'NFC', node: NFC }
};
