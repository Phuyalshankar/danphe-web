/**
 * AnalogRegistry.js
 * Danphe-Native Pro Analog & Hardware Engine
 *
 * 100% Bit-for-bit Parity with D:\titan-bus\cpp\TitanMicroBus.hpp and D:\titan-bus\index.js.
 * Governs 0x4000 - 0x44FF (Analog DSP Sliders, Video Compositing, Color Grading, PWM, Gauges)
 * and Hardware Timers, Counters, Relays.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const { dataBus } = require('../../bus/TitanDataBus');
const Bank01_AudioSliders     = require('./Bank01_AudioSliders');
const Bank02_VideoCompositing = require('./Bank02_VideoCompositing');
const Bank03_ColorGrading     = require('./Bank03_ColorGrading');
const Bank04_GpioPwm          = require('./Bank04_GpioPwm');
const Bank05_AnalogGauges     = require('./Bank05_AnalogGauges');
const Bank06_Timers           = require('./Bank06_Timers');
const Bank07_Counters         = require('./Bank07_Counters');
const Bank08_Relays           = require('./Bank08_Relays');

const memoryStore = new Map();
const listeners = new Map();

class AnalogRegistry {
    static get Audio() { return Bank01_AudioSliders.node; }
    static get Video() { return Bank02_VideoCompositing.node; }
    static get Color() { return Bank03_ColorGrading.node; }
    static get Gpio()  { return Bank04_GpioPwm.node; }
    static get Gauge() { return Bank05_AnalogGauges.node; }
    static get Timer() { return Bank06_Timers.node; }
    static get Counter() { return Bank07_Counters.node; }
    static get Relay() { return Bank08_Relays.node; }

    /**
     * Write an 8-bit unsigned analog byte (0 - 255) to a register.
     * Auto-clamps between 0 and 255.
     */
    static writeAnalog(reg, value, silent = false) {
        const r = Number(reg) & 0xFFFF;
        const n = Number(value);
        const clamped = isNaN(n) ? 0 : Math.max(0, Math.min(255, Math.round(n)));
        memoryStore.set(r, clamped);
        if (!silent) {
            dataBus.tx(r, 0, clamped);
            this._notify(r, clamped);
        }
        return clamped;
    }

    /**
     * Read an 8-bit unsigned analog byte (0 - 255).
     */
    static readAnalog(reg, defaultValue = 0) {
        const r = Number(reg) & 0xFFFF;
        if (!memoryStore.has(r)) return defaultValue;
        const val = memoryStore.get(r);
        const n = Number(val);
        return isNaN(n) ? defaultValue : Math.max(0, Math.min(255, Math.round(n)));
    }

    /**
     * Write an 8-bit signed DSP byte (-128 to +127).
     * Auto-clamps between -128 and 127.
     */
    static writeSigned(reg, value, silent = false) {
        const r = Number(reg) & 0xFFFF;
        const n = Number(value);
        const clamped = isNaN(n) ? 0 : Math.max(-128, Math.min(127, Math.round(n)));
        memoryStore.set(r, clamped);
        if (!silent) {
            dataBus.tx(r, 0, clamped);
            this._notify(r, clamped);
        }
        return clamped;
    }

    /**
     * Read an 8-bit signed DSP byte (-128 to +127).
     */
    static readSigned(reg, defaultValue = 0) {
        const r = Number(reg) & 0xFFFF;
        if (!memoryStore.has(r)) return defaultValue;
        const val = memoryStore.get(r);
        const n = Number(val);
        return isNaN(n) ? defaultValue : Math.max(-128, Math.min(127, Math.round(n)));
    }

    /**
     * Write a 1-bit discrete boolean (0 or 1).
     */
    static writeBit(reg, value, silent = false) {
        const r = Number(reg) & 0xFFFF;
        const bit = (value === true || value === 1 || value === '1' || value === 'on' || value === 'true') ? 1 : 0;
        memoryStore.set(r, bit);
        if (!silent) {
            dataBus.tx(r, 0, bit);
            this._notify(r, bit);
        }
        return bit;
    }

    /**
     * Read a 1-bit discrete boolean (0 or 1).
     */
    static readBit(reg, defaultValue = 0) {
        const r = Number(reg) & 0xFFFF;
        if (!memoryStore.has(r)) return defaultValue ? 1 : 0;
        const val = memoryStore.get(r);
        return (val === true || val === 1 || val === '1' || val === 'on' || val === 'true') ? 1 : 0;
    }

    /**
     * Write a 16-bit unsigned word (0 - 65,535).
     */
    static writeWord(reg, value, silent = false) {
        const r = Number(reg) & 0xFFFF;
        const n = Number(value);
        const clamped = isNaN(n) ? 0 : Math.max(0, Math.min(65535, Math.round(n)));
        memoryStore.set(r, clamped);
        if (!silent) {
            dataBus.tx(r, 0, clamped);
            this._notify(r, clamped);
        }
        return clamped;
    }

    static readWord(reg, defaultValue = 0) {
        const r = Number(reg) & 0xFFFF;
        if (!memoryStore.has(r)) return defaultValue;
        const val = memoryStore.get(r);
        const n = Number(val);
        return isNaN(n) ? defaultValue : Math.max(0, Math.min(65535, Math.round(n)));
    }

    static writeAnalog16(reg, value, silent = false) {
        return this.writeWord(reg, value, silent);
    }

    static readAnalog16(reg, defaultValue = 0) {
        return this.readWord(reg, defaultValue);
    }

    /**
     * Linear interpolation (Lerp) for 120 FPS buttery smooth transitions.
     */
    static lerpAnalog(current, target, factor = 0.2) {
        return Math.round(current + (target - current) * factor);
    }

    /**
     * Direct Atomic Bitmask Filter (1 clock cycle bitwise operation).
     */
    static applyBitmaskFilter(reg, mask, value, silent = false) {
        const r = Number(reg) & 0xFFFF;
        const cur = Number(memoryStore.get(r)) || 0;
        const m = Number(mask) & 0xFFFF;
        const v = Number(value) & 0xFFFF;
        const res = ((cur & ~m) | (v & m)) & 0xFFFF;
        memoryStore.set(r, res);
        if (!silent) {
            dataBus.tx(r, 0, res);
            this._notify(r, res);
        }
        return res;
    }

    /**
     * Monostable pulse timer (TP).
     */
    static pulseTimer(reg, durationMs = 500) {
        this.writeBit(reg, 1);
        this.writeWord(0x5003 /* REG_TIMER_STATE */, 1);
        setTimeout(() => {
            this.writeBit(reg, 0);
            this.writeWord(0x5003 /* REG_TIMER_STATE */, 2);
        }, durationMs);
    }

    /**
     * Subscribe to changes on a specific register.
     */
    static subscribe(reg, callback) {
        const r = Number(reg) & 0xFFFF;
        if (!listeners.has(r)) {
            listeners.set(r, new Set());
        }
        listeners.get(r).add(callback);
        return () => {
            const set = listeners.get(r);
            if (set) set.delete(callback);
        };
    }

    static _notify(reg, val) {
        const set = listeners.get(reg);
        if (set) {
            for (const cb of set) {
                try { cb(val); } catch (_) {}
            }
        }
    }
}

module.exports = {
    AnalogRegistry,
    Analog: {
        Audio: Bank01_AudioSliders.node,
        Video: Bank02_VideoCompositing.node,
        Color: Bank03_ColorGrading.node,
        Gpio: Bank04_GpioPwm.node,
        Gauge: Bank05_AnalogGauges.node,
        Timer: Bank06_Timers.node,
        Counter: Bank07_Counters.node,
        Relay: Bank08_Relays.node
    }
};
