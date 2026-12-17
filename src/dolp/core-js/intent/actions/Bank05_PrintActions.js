/**
 * Bank05_PrintActions.js
 * Danphe-Native Pro Intent Engine
 *
 * Register 0x0184: REG_INTENT_PRINT (System A4 Print / PDF Export)
 * Supports printing raw HTML or authenticated URLs via Android PrintManager.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeIntentNode } = require('../IntentNodeFactory');

const REGISTER_ADDRESS = 0x0184;
const REGISTER_NAME = 'Print';

const PrintActions = makeIntentNode(REGISTER_NAME, REGISTER_ADDRESS, {
    html: 1,     // Print raw HTML markup as A4 PDF / system printer
    url: 2,      // Print HTTP/local URL (e.g., Fee Receipt, NEB Marksheet, Admit Card)
    jobName: 3   // Optional print document job title
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: PrintActions
};
