#!/usr/bin/env node

/**
 * danphe-pro.js
 * Danphe-Native Pro CLI Entry
 *
 * Sovereign 100% Zero-JSON, Zero-Regex CLI.
 * Strictly <= 1000 lines.
 */

'use strict';

const cli = require('../cli');
cli.main(process.argv.slice(2));
