/**
 * Bank04_SystemBroadcasts.js
 * Danphe-Native Pro Intent Engine
 *
 * Register 0x0183: REG_INTENT_BROADCAST (System Hardware Broadcasts)
 * Governs screenOn, screenOff, powerConnected, powerDisconnected, and batteryLow.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeIntentNode } = require('../IntentNodeFactory');

const REGISTER_ADDRESS = 0x0183;
const REGISTER_NAME = 'Broadcast';

const SystemBroadcasts = makeIntentNode(REGISTER_NAME, REGISTER_ADDRESS, {
    screenOn: 1,
    screenOff: 2,
    powerConnected: 3,
    powerDisconnected: 4,
    batteryLow: 5,
    airplaneMode: 6,
    userPresent: 7,
    headsetPlug: 8,
    localeChanged: 9,
    bootCompleted: 10
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: SystemBroadcasts
};
