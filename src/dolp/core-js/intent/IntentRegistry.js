/**
 * IntentRegistry.js
 * Danphe-Native Pro Intent Engine
 *
 * Master Registry and Coordinator for all Android Intents & Actions (0x0180 - 0x0183).
 * Enforces strict modularity and fault-isolation across User Actions, Pickers, Settings, and Broadcasts.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const Bank01_UserActions       = require('./actions/Bank01_UserActions');
const Bank02_MediaPickers     = require('./actions/Bank02_MediaPickers');
const Bank03_SettingsActions   = require('./actions/Bank03_SettingsActions');
const Bank04_SystemBroadcasts  = require('./actions/Bank04_SystemBroadcasts');
const Bank05_PrintActions      = require('./actions/Bank05_PrintActions');

const BANKS = [
    Bank01_UserActions,
    Bank02_MediaPickers,
    Bank03_SettingsActions,
    Bank04_SystemBroadcasts,
    Bank05_PrintActions
];

const Intent = {
    _reg: 0x0180,
    _name: 'Intent',
    User: Bank01_UserActions.node,
    Media: Bank02_MediaPickers.node,
    Settings: Bank03_SettingsActions.node,
    Broadcast: Bank04_SystemBroadcasts.node,
    Print: Bank05_PrintActions.node,

    // Ergonomic Shortcuts
    view: (uri) => Bank01_UserActions.node.view.tx(uri),
    openFile: (uri) => Bank01_UserActions.node.view.tx(uri),
    send: (text) => Bank01_UserActions.node.send.tx(text),
    share: (text) => Bank01_UserActions.node.send.tx(text),
    dial: (num) => Bank01_UserActions.node.dial.tx(num),
    call: (num) => Bank01_UserActions.node.call.tx(num),
    pickFile: (mimeType = '*/*') => Bank02_MediaPickers.node.getContent.tx(mimeType),
    captureImage: () => Bank02_MediaPickers.node.imageCapture.tx('1'),
    captureVideo: () => Bank02_MediaPickers.node.videoCapture.tx('1'),
    printHtml: (htmlStr) => Bank05_PrintActions.node.html.tx(htmlStr),
    printUrl: (urlStr) => Bank05_PrintActions.node.url.tx(urlStr)
};

Intent.Intent = Intent;
Object.freeze(Intent);

class IntentRegistry {
    static get banks() { return BANKS; }
    static get Intent() { return Intent; }

    static getBank(name) {
        return Intent[name] || null;
    }
}

module.exports = {
    IntentRegistry,
    Intent
};
