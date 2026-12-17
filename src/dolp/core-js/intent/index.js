/**
 * index.js
 * Danphe-Native Pro Intent Package
 *
 * Modular exports for Android Intents, Pickers, Settings, and System Broadcasts.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { IntentRegistry, Intent } = require('./IntentRegistry');

module.exports = {
    IntentRegistry,
    Intent
};
