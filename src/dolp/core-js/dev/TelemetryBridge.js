/**
 * TelemetryBridge.js
 * Danphe-Native Pro
 *
 * Generic HTTP SSE (/sse) -> TCP Dual-Bus ('S','D' + 'S','T') bridge.
 * Strictly zero domain hardcoding: resolves any telemetry key dynamically
 * via the app's configured symbolProvider (from danphe.config.js) or direct numeric reg.
 */

'use strict';

const http = require('http');
const https = require('https');

class TelemetryBridge {
    /**
     * @param {object} options
     * @param {string} options.telemetryUrl Base HTTP(S) URL of telemetry/SSE server (e.g. http://127.0.0.1:7080)
     * @param {object} options.tcpHighway TcpRegisterHighway instance
     * @param {function(string): ({reg:number, slot?:number}|null)} [options.symbolProvider]
     */
    constructor(options = {}) {
        this.baseUrl = String(options.telemetryUrl || '').replace(/\/+$/, '');
        this.tcpHighway = options.tcpHighway;
        this.symbolProvider = typeof options.symbolProvider === 'function' ? options.symbolProvider : null;
        this.latestByKey = new Map(); // symbolic or numeric key -> { regNum, value }
        this._noDevWarned = false;
        this.req = null;
        this.reconnectTimer = null;
        this.stopped = false;
    }

    start() {
        if (!this.baseUrl || !this.tcpHighway) return;
        this.stopped = false;
        this._connect();
        console.log(`📡 [TelemetryBridge] Streaming live SSE from ${this.baseUrl}/sse -> Dual-Bus :${this.tcpHighway.port}`);
    }

    stop() {
        this.stopped = true;
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.req) {
            try { this.req.destroy(); } catch (_) {}
            this.req = null;
        }
    }

    _connect() {
        if (this.stopped || !this.baseUrl) return;
        let parsed;
        try {
            parsed = new URL(`${this.baseUrl}/sse`);
        } catch (err) {
            console.warn(`⚠️ [TelemetryBridge] Invalid telemetryUrl "${this.baseUrl}": ${err.message}`);
            return;
        }

        const mod = parsed.protocol === 'https:' ? https : http;
        let buffer = '';

        const req = mod.get(parsed, { headers: { Accept: 'text/event-stream' } }, (res) => {
            if (res.statusCode && res.statusCode >= 400) {
                res.resume();
                this._scheduleReconnect();
                return;
            }
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
                buffer += chunk;
                let idx;
                while ((idx = buffer.indexOf('\n\n')) !== -1) {
                    const rawEvent = buffer.slice(0, idx);
                    buffer = buffer.slice(idx + 2);
                    this._handleSseEvent(rawEvent);
                }
            });
            res.on('end', () => this._scheduleReconnect());
            res.on('error', () => this._scheduleReconnect());
        });

        req.on('error', () => this._scheduleReconnect());
        this.req = req;
    }

    _scheduleReconnect() {
        if (this.stopped || this.reconnectTimer) return;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this._connect();
        }, 3000);
        if (this.reconnectTimer.unref) this.reconnectTimer.unref();
    }

    _handleSseEvent(rawEvent) {
        const lines = rawEvent.split(/\r?\n/);
        const dataLines = [];
        for (const line of lines) {
            if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return;
        let msg;
        try {
            msg = JSON.parse(dataLines.join('\n'));
        } catch (_) {
            return;
        }
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'register' && msg.reg !== undefined) {
            const regNum = Number(msg.reg) & 0xFFFF;
            if (regNum > 0) {
                const entry = { regNum, slot: Number(msg.slot) & 0xFF || 0, value: msg.val };
                this.latestByKey.set(`reg:${regNum}:${entry.slot}`, entry);
                this._broadcastEntry(entry);
            }
            return;
        }

        if (msg.type === 'patch' && msg.key) {
            const entry = { key: String(msg.key), value: msg.value };
            this.latestByKey.set(entry.key, entry);
            this._broadcastEntry(entry);
        }
    }

    _resolveTarget(entry) {
        if (entry.regNum > 0) return { reg: entry.regNum, slot: entry.slot || 0 };
        if (entry.key && this.symbolProvider) {
            const sym = this.symbolProvider(entry.key);
            if (sym && sym.reg > 0) return { reg: sym.reg & 0xFFFF, slot: (sym.slot || 0) & 0xFF };
        }
        return null;
    }

    _buildFrames(target, rawVal) {
        const frames = [];
        const strVal = typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal ?? '');
        const trimmed = strVal.trim();

        // If numeric, send integer frame ('S','D') first so numeric canvas gauges/charts/draw-vm track numbers
        if (trimmed !== '' && !isNaN(Number(trimmed))) {
            const intVal = Math.round(Number(trimmed)) | 0;
            const sd = Buffer.alloc(13);
            sd.writeUInt8(0x53, 0); // 'S'
            sd.writeUInt8(0x44, 1); // 'D'
            sd.writeInt32BE(0, 2);  // devId = 0 (authoritative server broadcast)
            sd.writeUInt16BE(target.reg & 0xFFFF, 6);
            sd.writeUInt8(target.slot & 0xFF, 8);
            sd.writeInt32BE(intVal, 9);
            frames.push(sd);
        }

        // Send string frame ('S','T') second so decimals ("79.4") and text ("SIMULATOR") win cleanly on TextViews
        const strBuf = Buffer.from(strVal, 'utf8');
        if (strBuf.length <= 65000) {
            const st = Buffer.alloc(11 + strBuf.length);
            st.writeUInt8(0x53, 0); // 'S'
            st.writeUInt8(0x54, 1); // 'T'
            st.writeInt32BE(0, 2);  // devId = 0
            st.writeUInt16BE(target.reg & 0xFFFF, 6);
            st.writeUInt8(target.slot & 0xFF, 8);
            st.writeUInt16BE(strBuf.length, 9);
            strBuf.copy(st, 11);
            frames.push(st);
        }
        return frames;
    }

    _broadcastEntry(entry) {
        if (!this.tcpHighway || this.tcpHighway.devices.size === 0) {
            if (!this._noDevWarned) {
                console.warn('[TelemetryBridge] No highway devices connected — telemetry broadcast paused');
                this._noDevWarned = true;
            }
            return;
        }
        this._noDevWarned = false;
        const target = this._resolveTarget(entry);
        if (!target) return;
        for (const frame of this._buildFrames(target, entry.value)) {
            this.tcpHighway.broadcast(frame);
        }
    }

    replayToSocket(socket) {
        if (!socket || socket.destroyed || this.latestByKey.size === 0) return;
        const chunks = [];
        for (const entry of this.latestByKey.values()) {
            const target = this._resolveTarget(entry);
            if (!target) continue;
            for (const frame of this._buildFrames(target, entry.value)) {
                chunks.push(frame);
            }
        }
        if (chunks.length > 0) {
            try { socket.write(Buffer.concat(chunks)); } catch (_) {}
        }
    }
}

module.exports = { TelemetryBridge };
