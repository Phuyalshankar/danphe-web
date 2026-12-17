/**
 * bundle/index.js
 * Danphe-Native Pro
 *
 * Sovereign Binary Bundler Module Entry.
 * 100% Zero-JSON, Zero-Regex.
 */

'use strict';

const TitanBundler = require('./TitanBundler');

module.exports = {
    TitanBundler,
    bundle: TitanBundler.bundle
};
