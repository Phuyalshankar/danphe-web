/**
 * PermissionRegistry.js
 * Danphe-Native Pro Permission Engine
 *
 * Master Registry and Coordinator for 16 Android Runtime Permissions (0x0200 - 0x020F).
 * Aligned with 06_PERMISSIONS_AND_SECURITY.md.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../bus/TitanDataBus');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const { TITAN_TYPE, castTypedValue } = require('../compiler/TitanTypeSystem');

const permListeners = new Map();

function makePermissionNode(name, reg, manifestName) {
    const node = { _reg: reg, _name: name, manifest: manifestName };
    const slots = {
        status: 0,    // 0=Denied, 1=Granted, 2=Permanent Denied
        request: 1,   // 1=Trigger native prompt dialog
        result: 2,    // 0=User Denied, 1=User Granted
        rationale: 3  // 0=No rationale, 1=Show rationale UI
    };

    for (const [slotName, slotIdx] of Object.entries(slots)) {
        const qualifiedName = `Permission.${name}.${slotName}`;
        const slotType = TITAN_TYPE.UINT8;
        globalSymbolTable.register(qualifiedName, reg, slotIdx, slotType);

        const key = `${reg}:${slotIdx}`;
        let currentValue = null;

        node[slotName] = {
            reg,
            slot: slotIdx,
            type: slotType,
            get value() { return currentValue; },
            tx: (value) => {
                const safeValue = castTypedValue(slotType, value);
                currentValue = safeValue;
                const listeners = permListeners.get(key);
                if (listeners) {
                    for (const cb of listeners) {
                        try { cb(safeValue); } catch (_) {}
                    }
                }
                try {
                    dataBus.tx(reg, slotIdx, safeValue);
                } catch (_) {}
            },
            rx: (callback) => {
                if (!permListeners.has(key)) {
                    permListeners.set(key, new Set());
                }
                permListeners.get(key).add(callback);
                if (currentValue !== null) {
                    callback(currentValue);
                }
                return () => {
                    const set = permListeners.get(key);
                    if (set) set.delete(callback);
                };
            }
        };
    }

    node.requestPrompt = () => node.request.tx(1);
    node.isGranted = () => (node.status.value === 1);

    return node;
}

const Permission = {
    _reg: 0x0200,
    _name: 'Permission',
    Camera:            makePermissionNode('Camera', 0x0200, 'android.permission.CAMERA'),
    RecordAudio:       makePermissionNode('RecordAudio', 0x0201, 'android.permission.RECORD_AUDIO'),
    FineLocation:      makePermissionNode('FineLocation', 0x0202, 'android.permission.ACCESS_FINE_LOCATION'),
    CoarseLocation:    makePermissionNode('CoarseLocation', 0x0203, 'android.permission.ACCESS_COARSE_LOCATION'),
    PostNotifications: makePermissionNode('PostNotifications', 0x0204, 'android.permission.POST_NOTIFICATIONS'),
    ReadMediaImages:   makePermissionNode('ReadMediaImages', 0x0205, 'android.permission.READ_MEDIA_IMAGES'),
    ReadMediaVideo:    makePermissionNode('ReadMediaVideo', 0x0206, 'android.permission.READ_MEDIA_VIDEO'),
    ReadMediaAudio:    makePermissionNode('ReadMediaAudio', 0x0207, 'android.permission.READ_MEDIA_AUDIO'),
    ReadExternalStorage: makePermissionNode('ReadExternalStorage', 0x0208, 'android.permission.READ_EXTERNAL_STORAGE'),
    WriteExternalStorage: makePermissionNode('WriteExternalStorage', 0x0209, 'android.permission.WRITE_EXTERNAL_STORAGE'),
    BluetoothScan:     makePermissionNode('BluetoothScan', 0x020A, 'android.permission.BLUETOOTH_SCAN'),
    BluetoothConnect:  makePermissionNode('BluetoothConnect', 0x020B, 'android.permission.BLUETOOTH_CONNECT'),
    ReadContacts:      makePermissionNode('ReadContacts', 0x020C, 'android.permission.READ_CONTACTS'),
    BodySensors:       makePermissionNode('BodySensors', 0x020D, 'android.permission.BODY_SENSORS'),
    ActivityRecognition: makePermissionNode('ActivityRecognition', 0x020E, 'android.permission.ACTIVITY_RECOGNITION'),
    ReadPhoneState:    makePermissionNode('ReadPhoneState', 0x020F, 'android.permission.READ_PHONE_STATE'),
    CallPhone:         makePermissionNode('CallPhone', 0x0210, 'android.permission.CALL_PHONE'),
    SendSms:           makePermissionNode('SendSms', 0x0211, 'android.permission.SEND_SMS'),
    ReceiveSms:        makePermissionNode('ReceiveSms', 0x0212, 'android.permission.RECEIVE_SMS'),
    ReadSms:           makePermissionNode('ReadSms', 0x0213, 'android.permission.READ_SMS'),
    UseBiometric:      makePermissionNode('UseBiometric', 0x0214, 'android.permission.USE_BIOMETRIC'),
    UseFullScreenIntent: makePermissionNode('UseFullScreenIntent', 0x0215, 'android.permission.USE_FULL_SCREEN_INTENT'),
    ScheduleExactAlarm: makePermissionNode('ScheduleExactAlarm', 0x0216, 'android.permission.SCHEDULE_EXACT_ALARM'),
    ReadMediaVisualUserSelected: makePermissionNode('ReadMediaVisualUserSelected', 0x0217, 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED')
};

Object.freeze(Permission);

class PermissionRegistry {
    static get Permission() { return Permission; }
}

module.exports = {
    PermissionRegistry,
    Permission
};
