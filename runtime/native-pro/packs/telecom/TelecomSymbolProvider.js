'use strict';
/**
 * TelecomSymbolProvider.js
 * Danphe-Telecom — product pack symbol authority.
 *
 * The trunk (`danphe-native-pro`) core stays device- and product-free. Every
 * telecom register number lives here and reaches the compiler only through:
 *   new TitanJSXCompiler({ symbolProvider })
 *   TitanBundler.bundle(file, { symbolProvider })
 *
 * The compiler understands three shape cues:
 *   semanticBases    -> a domain's single base register (e.g. videoComp)
 *   domainFieldMaps  -> a domain's field -> register numbers
 *   lookup(name)     -> a bare symbol (e.g. REG_TC_CALL_STATE) -> { reg, slot }
 *
 * Zero JSON, zero regex. Pure tables + linear lookup.
 */

const { TELECOM_REG } = require('./TelecomRegisters');

// Domains whose whole register is a single base (no per-field split).
const semanticBases = {
    videocomp: 0x4101
};

// Product field -> register maps. Keys are lowercase: the compiler lowercases
// the `reg('domain { ... }')` entity name before the lookup.
const domainFieldMaps = {
    drawer: { right: 0x0560, bottom: 0x0561, top: 0x0562 },
    lists: {
        deviceid: 0x7300, contacts: 0x7301, gallery: 0x7302, chat: 0x7303,
        recent: 0x7304, group: 0x7305, meetcard: 0x7306, groupchat: 0x7307,
        galreqs: 0x7308, groups: 0x7309, devgroups: 0x730A, devices: 0x730B,
        notifs: 0x730C, qrmsgs: 0x730D
    },
    notif: {
        count: 0x0624, cmd: 0x0625
    },
    deviceinfo: {
        id: 0x7310, name: 0x7311, ip: 0x7312, publicip: 0x7313,
        location: 0x7314, status: 0x7315, lastseen: 0x7316, type: 0x7317,
        count: 0x7318, filter: 0x7319, query: 0x731A, list: 0x731B
    },
    disk: {
        save: 0x0390, tail: 0x0391, latest: 0x0392, profsync: 0x0393,
        galreq: 0x0394, preview: 0x0395, count: 0x0396, reqcount: 0x0397,
        viewimg: 0x0399, viewname: 0x039A, isself: 0x039B
    },
    role: {
        isself: 0x039B
    },
    queue: {
        count: 61001, next: 61002, prev: 61003, reset: 61004,
        zone: 61005, msg: 61006, current: 61007, set: 61008, call: 61009
    },
    ui: {
        profileimg: 50050, profilename: 50051, galleryupload: 50052,
        displayname: 50055, admintoggle: 50057, adminstate: 50058,
        meetlogo: 50059, grouplogo: 50060, livemode: 50061
    },
    usb: {
        print: 0x7330, raw: 0x7331, status: 0x7332, siso: 0x7333, rx: 0x7334
    },
    tcp: {
        rx: 0x7335
    },
    call: {
        state: TELECOM_REG.REG_TC_CALL_STATE,
        action: TELECOM_REG.REG_TC_CALL_ACTION,
        calleeext: TELECOM_REG.REG_TC_CALLEE_EXT,
        micmute: TELECOM_REG.REG_TC_MIC_MUTE,
        speaker: TELECOM_REG.REG_TC_SPEAKERPHONE,
        hold: TELECOM_REG.REG_TC_HOLD_STATE,
        recording: TELECOM_REG.REG_TC_RECORDING_STATE,
        videoenabled: TELECOM_REG.REG_TC_VIDEO_ENABLED,
        camerafacing: TELECOM_REG.REG_TC_CAMERA_FACING,
        ringtone: TELECOM_REG.REG_TC_RINGTONE_ID,
        autoanswer: TELECOM_REG.REG_TC_AUTO_ANSWER,
        dnd: TELECOM_REG.REG_TC_DND_MODE,
        missedcount: TELECOM_REG.REG_TC_MISSED_COUNT,
        keyframe: TELECOM_REG.REG_TC_KEYFRAME_REQ,
        videofps: TELECOM_REG.REG_TC_VIDEO_FPS,
        feccount: TELECOM_REG.REG_TC_FEC_RECOVERED_COUNT,
        meetingjoin: TELECOM_REG.REG_TC_MEETING_JOIN_TRIGGER,
        dialdigit: TELECOM_REG.REG_TC_DIAL_DIGIT,
        dialdel: TELECOM_REG.REG_TC_DIAL_DEL
    },
    chat: {
        unread: TELECOM_REG.REG_TC_CHAT_UNREAD_TOTAL,
        lasttext: TELECOM_REG.REG_TC_CHAT_LAST_TEXT,
        send: TELECOM_REG.REG_TC_CHAT_SEND_TRIGGER,
        aitap: TELECOM_REG.REG_TC_AI_TAP_ENABLED,
        fileaction: TELECOM_REG.REG_TC_FILE_ACTION,
        filepct: TELECOM_REG.REG_TC_FILE_PROGRESS_PCT,
        groupname: TELECOM_REG.REG_TC_CHAT_GROUP_NAME,
        banner: 0x0398
    },
    meet: {
        roomid: TELECOM_REG.REG_TC_MEETING_ROOM_ID,
        participants: TELECOM_REG.REG_TC_MEETING_PARTICIPANTS
    },
    pbx: {
        corestate: TELECOM_REG.REG_TC_CPP_CORE_STATE,
        pongrtt: TELECOM_REG.REG_TC_LAST_PONG_RTT_MS,
        blf0: TELECOM_REG.REG_TC_BLF_EXT_0,
        blf1: TELECOM_REG.REG_TC_BLF_EXT_1,
        blf2: TELECOM_REG.REG_TC_BLF_EXT_2,
        blf3: TELECOM_REG.REG_TC_BLF_EXT_3,
        nursecall: TELECOM_REG.REG_TC_NURSE_CALL_TRIGGER,
        codeblue: TELECOM_REG.REG_TC_EMERGENCY_CODE_BLUE,
        bedno: TELECOM_REG.REG_TC_BED_NO,
        doorunlock: TELECOM_REG.REG_TC_DOOR_UNLOCK_PULSE
    }
};

/**
 * Resolve a bare symbol name (REG_TC_*, 0x hex, or decimal) to { reg, slot }.
 * Returns null when the name belongs to no telecom register.
 */
function lookup(name) {
    if (name === undefined || name === null) return null;
    const s = String(name).trim();
    if (s.length === 0) return null;

    if (TELECOM_REG[s] !== undefined) return { reg: TELECOM_REG[s], slot: 0 };

    if (s.startsWith('0x') || s.startsWith('0X')) {
        const hex = parseInt(s.slice(2), 16);
        if (!Number.isNaN(hex)) return { reg: hex, slot: 0 };
    }

    let allDigits = s.length > 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c < 48 || c > 57) { allDigits = false; break; }
    }
    if (allDigits) return { reg: parseInt(s, 10), slot: 0 };

    return null;
}

module.exports = { symbols: TELECOM_REG, semanticBases, domainFieldMaps, lookup };
