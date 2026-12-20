'use strict';

/**
 * 🦚 Danphe Unified CLI — `apk` command
 * Delegates directly to the embedded runtime/native-pro APK builder so
 * `danphe apk`, `danphe-web apk`, and `danphe-pro apk` share a single codepath.
 */

const path = require('path');

function cmdApk(args = []) {
    const nativeProApk = path.resolve(__dirname, '../../../runtime/native-pro/cli/commands/apk');
    const runApk = require(nativeProApk);
    return runApk(args);
}

module.exports = { cmdApk };
