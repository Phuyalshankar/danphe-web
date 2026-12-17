/**
 * Bank02_MediaPickers.js
 * Danphe-Native Pro Intent Engine
 *
 * Register 0x0181: REG_INTENT_MEDIA (Media & System Pickers)
 * Governs ACTION_IMAGE_CAPTURE, ACTION_VIDEO_CAPTURE, ACTION_GET_CONTENT (File/Document Picker), ACTION_PICK (Contact Picker).
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { makeIntentNode } = require('../IntentNodeFactory');

const REGISTER_ADDRESS = 0x0181;
const REGISTER_NAME = 'Media';

const MediaPickers = makeIntentNode(REGISTER_NAME, REGISTER_ADDRESS, {
    imageCapture: 1, // MediaStore.ACTION_IMAGE_CAPTURE
    videoCapture: 2, // MediaStore.ACTION_VIDEO_CAPTURE
    getContent: 3,        // Intent.ACTION_GET_CONTENT (File / Document Picker)
    pickContact: 4,       // Intent.ACTION_PICK (Contact Picker)
    openDocument: 5,      // Intent.ACTION_OPEN_DOCUMENT (SAF file picker)
    openDocumentTree: 6,  // Intent.ACTION_OPEN_DOCUMENT_TREE (SAF folder picker)
    createDocument: 7,    // Intent.ACTION_CREATE_DOCUMENT (SAF save-as)
    pickVisualMedia: 8    // MediaStore.ACTION_PICK_IMAGES / PickVisualMedia
});

module.exports = {
    address: REGISTER_ADDRESS,
    name: REGISTER_NAME,
    node: MediaPickers
};
