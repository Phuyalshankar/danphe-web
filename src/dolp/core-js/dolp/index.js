/**
 * dolp/index.js
 * Danphe shared .dolp system entry point.
 *
 * This folder is the single JS-side .dolp generation/parsing system for
 * danphe-native-pro, danphe-telecom, danphe-lvgl (core-js/dolp/) and
 * danphe-web (src/dolp/). Contract: register-plan/23_DOLP_WIRE_CONTRACT.md.
 * ZERO REGEX. ZERO JSON.
 */

'use strict';

const constants = require('./DolpConstants');
const writer = require('./DolpWriter');
const reader = require('./DolpReader');
const sign = require('./DolpSign');

module.exports = Object.assign({}, constants, writer, reader, sign, {
    DolpConstants: constants,
    DolpWriter: writer,
    DolpReader: reader,
    DolpSign: sign
});
