'use strict';

/**
 * core-js/diagnostics/SisoErrorCatcher.js
 * Danphe-Native Pro — Standalone SISO Line-by-Line Error Catcher Module (0x00F0 - 0x00F3)
 *
 * Captures line-by-line compile/runtime errors and encodes them into pure binary SISO
 * frames (Zero-JSON, Zero-Regex) ready for TCP/Relay/Android transmission:
 *  - 0x00F0 (REG_ERR_CODE)    : Slot 0=code, Slot 1=line, Slot 2=col, Slot 3=count
 *  - 0x00F1 (REG_ERR_SOURCE)  : Slot 0="file:line:col"
 *  - 0x00F2 (REG_ERR_MESSAGE) : Slot 0=message, Slot 1=source line snippet
 *  - 0x00F3 (REG_ERR_CTRL)    : Slot 0 -> 1=Clear, 2=Replay
 */

const { DualBusProtocol, BusType } = require('../bus/DualBusProtocol');

const REG_ERR_CODE = 0x00F0;
const REG_ERR_SOURCE = 0x00F1;
const REG_ERR_MESSAGE = 0x00F2;
const REG_ERR_CTRL = 0x00F3;

class SisoErrorCatcher {
    constructor(capacity = 128) {
        this.capacity = capacity;
        this.entries = [];
        this.totalCount = 0;
        this.listeners = [];
    }

    /**
     * Subscribe to captured line-by-line errors + their binary SISO packets.
     */
    onError(callback) {
        this.listeners.push(callback);
        return () => {
            const idx = this.listeners.indexOf(callback);
            if (idx !== -1) this.listeners.splice(idx, 1);
        };
    }

    /**
     * Capture a line-by-line error and generate binary SISO frames.
     */
    captureError(file, line, col, code, message, snippet = '') {
        this.totalCount += 1;
        const safeLine = Number.isFinite(line) && line > 0 ? Math.floor(line) : 0;
        const safeCol = Number.isFinite(col) && col > 0 ? Math.floor(col) : 0;
        const safeCode = Number.isFinite(code) ? Math.floor(code) : 2001;
        const entry = {
            code: safeCode,
            file: String(file || 'unknown'),
            line: safeLine,
            col: safeCol,
            count: this.totalCount,
            message: String(message || 'Unknown error'),
            snippet: String(snippet || ''),
            timestampMs: Date.now()
        };

        if (this.entries.length >= this.capacity) {
            this.entries.shift();
        }
        this.entries.push(entry);

        const packets = this.encodeSisoPackets(entry);
        for (let i = 0; i < this.listeners.length; i++) {
            try {
                this.listeners[i](entry, packets);
            } catch (_) {
                // Fault isolation
            }
        }
        return { entry, packets };
    }

    /**
     * Extract a specific 1-based line from source text without regex.
     */
    static extractSourceLine(source, lineNumber) {
        if (!source || !lineNumber || lineNumber < 1) return '';
        const lines = String(source).split('\n');
        const idx = lineNumber - 1;
        return idx >= 0 && idx < lines.length ? lines[idx].trim() : '';
    }

    /**
     * Encode an ErrorEntry into an ordered list of pure binary SISO packets.
     */
    encodeSisoPackets(entry) {
        const sourceLoc = entry.col > 0
            ? `${entry.file}:${entry.line}:${entry.col}`
            : `${entry.file}:${entry.line}`;

        return [
            DualBusProtocol.frameInt(BusType.DATA, REG_ERR_CODE, 0, entry.code),
            DualBusProtocol.frameInt(BusType.DATA, REG_ERR_CODE, 1, entry.line),
            DualBusProtocol.frameInt(BusType.DATA, REG_ERR_CODE, 2, entry.col),
            DualBusProtocol.frameInt(BusType.DATA, REG_ERR_CODE, 3, entry.count),
            DualBusProtocol.frameString(BusType.DATA, REG_ERR_SOURCE, 0, sourceLoc),
            DualBusProtocol.frameString(BusType.DATA, REG_ERR_MESSAGE, 0, entry.message),
            DualBusProtocol.frameString(BusType.DATA, REG_ERR_MESSAGE, 1, entry.snippet)
        ];
    }

    getLastError() {
        return this.entries.length > 0 ? this.entries[this.entries.length - 1] : null;
    }

    clear() {
        this.entries = [];
        this.totalCount = 0;
        return DualBusProtocol.frameInt(BusType.DATA, REG_ERR_CTRL, 0, 1);
    }
}

module.exports = {
    SisoErrorCatcher,
    REG_ERR_CODE,
    REG_ERR_SOURCE,
    REG_ERR_MESSAGE,
    REG_ERR_CTRL
};
