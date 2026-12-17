/**
 * GestureEvents.js
 * Danphe-Native Pro — Gesture & Event Directives (Phase B)
 *
 * Platform-free mapping between a named touch gesture and the 16-bit tx value
 * written to the target register. register-plan/12 §5 is the authority; this
 * module is its code form. Both renderers (Android GestureBinder, LVGL
 * renderer) resolve through the SAME slot/value pairs so a swipe means the
 * same thing on every platform.
 *
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

// Canonical gesture name -> 0x1002 REG_HTML_EVENTS slot. The slot number is
// also the tx value written to the target register (register-plan/12 §5.2).
const GESTURE_SLOTS = {
    'swipe-left': 0x07,
    'swipe-right': 0x08,
    'swipe-up': 0x09,
    'swipe-down': 0x0A,
    'long-press': 0x0B,
    'double-tap': 0x0C,
    'drag': 0x0D,
    'pull': 0x0E,
    'scroll-end': 0x0F,
    'edge-swipe-left': 0x10,
    'edge-swipe-right': 0x11
};

const ACTION_PREFIX = 'gesture:';

// Normalize a raw author token (hyphen or snake_case) to its canonical name.
function normalize(raw) {
    if (typeof raw !== 'string') return null;
    let name = raw.trim().toLowerCase();
    if (name.length === 0) return null;
    if (name.indexOf('_') >= 0) name = name.split('_').join('-');
    return Object.prototype.hasOwnProperty.call(GESTURE_SLOTS, name) ? name : null;
}

function isGesture(raw) {
    return normalize(raw) !== null;
}

function slotOf(raw) {
    const name = normalize(raw);
    return name === null ? 0 : GESTURE_SLOTS[name];
}

// Gestures write value == slot so register-plan/12 and register-plan/01 agree.
function valueOf(raw) {
    return slotOf(raw);
}

// Parse a space/tab/newline/comma separated author list -> canonical names
// (deduped, order preserved).
function parseList(raw) {
    if (typeof raw !== 'string') return [];
    let flat = raw.split('\t').join(',');
    flat = flat.split('\n').join(',');
    flat = flat.split(' ').join(',');
    const parts = flat.split(',');
    const out = [];
    for (const part of parts) {
        const name = normalize(part);
        if (name !== null && out.indexOf(name) < 0) out.push(name);
    }
    return out;
}

// Build the meta.action string for a raw author list, or '' when none valid.
function gestureAction(raw) {
    const names = parseList(raw);
    if (names.length === 0) return '';
    return ACTION_PREFIX + names.join(',');
}

function isGestureAction(action) {
    return typeof action === 'string' && action.indexOf(ACTION_PREFIX) === 0;
}

// action -> [{ name, slot, value }] or null when the action is not a gesture.
function parseGestureAction(action) {
    if (!isGestureAction(action)) return null;
    const names = parseList(action.substring(ACTION_PREFIX.length));
    const out = [];
    for (const name of names) {
        out.push({ name: name, slot: GESTURE_SLOTS[name], value: GESTURE_SLOTS[name] });
    }
    return out;
}

module.exports = {
    GESTURE_SLOTS,
    ACTION_PREFIX,
    normalize,
    isGesture,
    slotOf,
    valueOf,
    parseList,
    gestureAction,
    isGestureAction,
    parseGestureAction
};
