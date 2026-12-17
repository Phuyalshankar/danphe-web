/**
 * Bank01_UserActions.js
 * Danphe-Native Pro Intent Engine
 *
 * Register 0x0180: REG_INTENT_USER (User Intent Actions)
 * Governs ACTION_VIEW (URL/File URI), ACTION_SEND (Share sheet), ACTION_SENDTO, ACTION_DIAL, ACTION_CALL, ACTION_WEB_SEARCH.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeIntentNode } = require('../IntentNodeFactory');

const REGISTER_ADDRESS = 0x0180;
const REGISTER_NAME = 'User';

const UserActions = makeIntentNode(REGISTER_NAME, REGISTER_ADDRESS, {
    view: 1,       // Intent.ACTION_VIEW (URL / File URI)
    send: 2,       // Intent.ACTION_SEND (Share sheet)
    sendTo: 3,     // Intent.ACTION_SENDTO (mailto / smsto)
    dial: 4,       // Intent.ACTION_DIAL (Phone number)
    call: 5,       // Intent.ACTION_CALL (Direct call)
    search: 6,     // Intent.ACTION_WEB_SEARCH (Search query)
    edit: 7,       // Intent.ACTION_EDIT (Content URI)
    chooser: 8     // Intent.ACTION_CHOOSER (System Share/App Chooser)
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: UserActions
};
