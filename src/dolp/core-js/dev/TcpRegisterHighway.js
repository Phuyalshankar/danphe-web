/**
 * TcpRegisterHighway.js
 * Danphe-Native Pro
 *
 * Dedicated TCP Binary Socket Highway for Android Devices.
 * Bi-directional Zero-JSON SISO Serial Data Sync & Register Streaming.
 * Kept strictly under 130 lines.
 */

const net = require('net');
const { dataBus } = require('../bus/TitanDataBus');

class TcpRegisterHighway {
    /**
     * @param {object} options
     * @param {number} [options.port=9091]
     */
    constructor(options = {}) {
        this.port = options.port || 9091;
        this.expectedAppId = options.appId || null;
        this.devices = new Map(); // socket -> deviceMetadata
        this.server = null;
        this.onDeviceChange = null;
        this.onSisoData = null;

        // Auto-stream Data bus register changes via Micro SISO ('SI', 6 bytes)
        const { DualBusProtocol, PacketOpcode } = require('../bus/DualBusProtocol');
        this.unsubData = dataBus.subscribe((packet) => {
            try {
                const u = DualBusProtocol.unframe(packet);
                if (u.opcode === PacketOpcode.WRITE_INT) {
                    const si = Buffer.alloc(6);
                    si.writeUInt8(0x53, 0); // 'S'
                    si.writeUInt8(0x49, 1); // 'I'
                    si.writeUInt16BE(u.reg, 2);
                    si.writeInt16BE(u.payload & 0xFFFF, 4);
                    this.broadcast(si);
                }
            } catch (_) {}
        });
        this.unsubUI = null;
    }

    start(callback) {
        this.server = net.createServer((socket) => {
            socket.setNoDelay(true); // Disable Nagle's algorithm for instant zero-latency hotpatch
            socket.setKeepAlive(true, 1000);

            const rawIp = socket.remoteAddress || '127.0.0.1';
            const cleanIp = rawIp.replace(/^.*:/, ''); // Strip IPv6 prefix ::ffff:
            const deviceId = `dev_${Math.random().toString(36).substring(7)}`;

            const meta = {
                id: deviceId,
                ip: cleanIp,
                port: socket.remotePort,
                connectedAt: Date.now(),
                socket
            };

            this.devices.set(socket, meta);
            if (this.onDeviceChange) this.onDeviceChange(this.devices.size);
            if (this.onClientConnected) this.onClientConnected(socket, meta);

            socket.on('data', (chunk) => this.handleIncomingChunk(socket, meta, chunk));

            const removeClient = () => {
                this.devices.delete(socket);
                if (this.onDeviceChange) this.onDeviceChange(this.devices.size);
            };

            socket.on('close', removeClient);
            socket.on('error', removeClient);
        });

        this.server.listen(this.port, () => {
            console.log(`⚡ [TCP Highway] Live binary SISO highway listening on port ${this.port}`);
            if (callback) callback();
        });
    }

    handleIncomingChunk(socket, meta, chunk) {
        if (!chunk || chunk.length === 0) return;
        if (meta._tbPending) {
            chunk = Buffer.concat([meta._tbPending, chunk]);
            meta._tbPending = null;
        }
        if (chunk.length < 2) return;
        let off = 0;
        while (off < chunk.length) {
            const rem = chunk.length - off;
            // 0. Heartbeat PING (0x04) -> reply PONG (0x05)
            if (chunk[off] === 0x04) {
                try { socket.write(Buffer.from([0x05, 0x00, 0x00, 0x00, 0x00])); } catch (_) {}
                off += 1;
                continue;
            }

            // 0b. App-ID Handshake: 'I','D' (0x4944) + len(1B) + packageName (FAIL-CLOSED)
            if (rem >= 3 && chunk[off] === 0x49 && chunk[off + 1] === 0x44) {
                const nLen = chunk[off + 2];
                if (rem >= 3 + nLen) {
                    meta.appId = chunk.slice(off + 3, off + 3 + nLen).toString('utf8').trim();
                    off += 3 + nLen;
                    if (this.expectedAppId && meta.appId !== this.expectedAppId) {
                        console.warn(`⛔ [Hotpatch Guard] Rejected mismatched appId "${meta.appId}" (expected "${this.expectedAppId}")`);
                        try { socket.destroy(); } catch (_) {}
                        return;
                    }
                    continue;
                }
            }

            // 1. Check for Micro SISO: 'SI' (0x5349, 6 bytes)
            if (rem >= 6 && chunk[off] === 0x53 && chunk[off + 1] === 0x49) {
                const reg = chunk.readUInt16BE(off + 2);
                const val = chunk.readInt16BE(off + 4);
                dataBus.tx(reg, 0, val);
                if (this.onSisoData) this.onSisoData({ type: 'SI', reg, val, meta });
                off += 6;
                continue;
            }

            // 1b. Check for Slot-Aware SISO: 'SL' (0x534C, 7 bytes) -> broadcast to peers
            if (rem >= 7 && chunk[off] === 0x53 && chunk[off + 1] === 0x4C) {
                const reg = chunk.readUInt16BE(off + 2);
                const slot = chunk[off + 4];
                const val = chunk.readInt16BE(off + 5);
                const pkt = chunk.slice(off, off + 7);
                for (const [peer] of this.devices) {
                    if (peer !== socket) {
                        try { peer.write(pkt); } catch (_) {}
                    }
                }
                if (this.onSisoData) this.onSisoData({ type: 'SL', reg, slot, val, meta });
                off += 7;
                continue;
            }

            // 1b2. Check for 32-bit Slot-Aware SISO: 'SX' (0x5358, 9 bytes) -> broadcast to peers
            if (rem >= 9 && chunk[off] === 0x53 && chunk[off + 1] === 0x58) {
                const pkt = chunk.slice(off, off + 9);
                for (const [peer] of this.devices) {
                    if (peer !== socket) {
                        try { peer.write(pkt); } catch (_) {}
                    }
                }
                off += 9;
                continue;
            }

            // 1b3. Check for Device-Tagged 32-bit SISO: 'SD' (0x5344, 13 bytes) -> relay with subscription filter
            if (rem >= 13 && chunk[off] === 0x53 && chunk[off + 1] === 0x44) {
                const devId = chunk.readInt32BE(off + 2);
                const pkt = chunk.slice(off, off + 13);
                meta.deviceId = devId;
                for (const [peer, peerMeta] of this.devices) {
                    if (peer !== socket && (!peerMeta.subscribedDeviceId || peerMeta.subscribedDeviceId === devId)) {
                        try { peer.write(pkt); } catch (_) {}
                    }
                }
                off += 13;
                continue;
            }

            // 1b4. Subscribe to specific deviceId: 'SB' (0x5342, 6 bytes)
            if (rem >= 6 && chunk[off] === 0x53 && chunk[off + 1] === 0x42) {
                meta.subscribedDeviceId = chunk.readInt32BE(off + 2);
                off += 6;
                continue;
            }

            // 1c. Titan Binary 24-byte Macro / Video / Audio ('TB', 0x5442) -> relay to peers
            if (rem >= 24 && chunk[off] === 0x54 && chunk[off + 1] === 0x42) {
                const pLen = chunk.readInt32BE(off + 12);
                if (pLen > 0 && pLen <= 65536 && rem < 24 + pLen) {
                    meta._tbPending = chunk.slice(off);
                    return;
                }
                const total = (pLen >= 0 && rem >= 24 + pLen) ? (24 + pLen) : rem;
                const pkt = chunk.slice(off, off + total);
                for (const [peer] of this.devices) {
                    if (peer !== socket) {
                        try { peer.write(pkt); } catch (_) {}
                    }
                }
                if (this.onTitanCrud && total > 24) {
                    const tbCmd = pkt[3];
                    if (tbCmd === 0x2A || tbCmd === 0x2C || tbCmd === 0x2D) {
                        try {
                            const parsed = JSON.parse(pkt.slice(24).toString('utf8'));
                            if (parsed && parsed.col && parsed.data) this.onTitanCrud(tbCmd, String(parsed.col), parsed.data);
                        } catch (_) {}
                    }
                }
                if (this.onSisoData) this.onSisoData({ type: 'TB', chunk: pkt, meta });
                off += total;
                continue;
            }

            // 2. DualBus SISO Binary packet (>= 7 bytes)
            if (rem >= 7 && (chunk[off] === 0x01 || chunk[off] === 0x02)) {
                const reg = chunk.readUInt16BE(off + 2);
                const slot = chunk[off + 4];
                if (this.onSisoData) this.onSisoData({ type: 'DUAL_BUS', bus: chunk[off], reg, slot, chunk: chunk.slice(off), meta });
                return;
            }

            off += 1;
        }
    }

    isAppAllowed(meta) {
        if (!this.expectedAppId) return true;
        return Boolean(meta && meta.appId && meta.appId === this.expectedAppId);
    }

    broadcast(buffer) {
        if (!buffer) return;
        const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
        const isLayoutPkt = buf.length > 0 && (buf[0] === 0x01 || buf[0] === 0x03 || buf[0] === 0x05);
        for (const [socket, meta] of this.devices) {
            if (isLayoutPkt && !this.isAppAllowed(meta)) continue;
            try {
                socket.write(buf);
            } catch (_) {}
        }
    }

    get deviceCount() {
        return this.devices.size;
    }

    getDeviceList() {
        const list = [];
        for (const meta of this.devices.values()) {
            list.push({
                id: meta.id,
                ip: meta.ip,
                port: meta.port,
                connectedAt: meta.connectedAt
            });
        }
        return list;
    }

    stop(callback) {
        if (this.unsubUI) this.unsubUI();
        if (this.unsubData) this.unsubData();
        for (const [socket] of this.devices) {
            socket.destroy();
        }
        this.devices.clear();
        if (this.server) {
            this.server.close(callback);
        } else if (callback) {
            callback();
        }
    }
}

module.exports = TcpRegisterHighway;
