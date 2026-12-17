const dgram = require('dgram');
const os = require('os');

const MAGIC_0 = 0x44; // 'D'
const MAGIC_1 = 0x46; // 'F'
const HEADER_SIZE = 11;
const KIND_PROBE = 1;
const KIND_ANNOUNCE = 2;
const DEFAULT_PORT = 9094;
const MCAST_GROUP = '239.255.77.88';

function getLocalIpv4() {
    const ifs = os.networkInterfaces();
    for (const name of Object.keys(ifs)) {
        for (const info of ifs[name]) {
            if (info && info.family === 'IPv4' && !info.internal) return info.address;
        }
    }
    return '127.0.0.1';
}

function encodeFinderPacket({ kind, flags = 0x07, tcpPort = 9091, udpPort = 9093, peerId = '', peerName = '', ip = '' }) {
    const idBuf = Buffer.from(String(peerId).slice(0, 63), 'utf8');
    const nameBuf = Buffer.from(String(peerName).slice(0, 63), 'utf8');
    const ipBuf = Buffer.from(String(ip).slice(0, 47), 'utf8');
    const out = Buffer.allocUnsafe(HEADER_SIZE + idBuf.length + nameBuf.length + ipBuf.length);
    out[0] = MAGIC_0;
    out[1] = MAGIC_1;
    out[2] = kind & 0xFF;
    out[3] = flags & 0xFF;
    out.writeUInt16BE(tcpPort & 0xFFFF, 4);
    out.writeUInt16BE(udpPort & 0xFFFF, 6);
    out[8] = idBuf.length;
    out[9] = nameBuf.length;
    out[10] = ipBuf.length;
    let off = HEADER_SIZE;
    idBuf.copy(out, off); off += idBuf.length;
    nameBuf.copy(out, off); off += nameBuf.length;
    ipBuf.copy(out, off);
    return out;
}

function decodeFinderPacket(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < HEADER_SIZE) return null;
    if (buf[0] !== MAGIC_0 || buf[1] !== MAGIC_1) return null;
    const idLen = buf[8];
    const nameLen = buf[9];
    const ipLen = buf[10];
    if (buf.length < HEADER_SIZE + idLen + nameLen + ipLen) return null;
    let off = HEADER_SIZE;
    const peerId = buf.subarray(off, off + idLen).toString('utf8'); off += idLen;
    const peerName = buf.subarray(off, off + nameLen).toString('utf8'); off += nameLen;
    const ip = buf.subarray(off, off + ipLen).toString('utf8');
    return {
        kind: buf[2],
        flags: buf[3],
        tcpPort: buf.readUInt16BE(4),
        udpPort: buf.readUInt16BE(6),
        peerId,
        peerName,
        ip
    };
}

class UdpDeviceFinder {
    constructor(options = {}) {
        this.port = options.port || DEFAULT_PORT;
        this.tcpPort = options.tcpPort || 9091;
        this.udpPort = options.udpPort || 9093;
        this.peerId = options.peerId || `danphe-srv-${os.hostname()}`;
        this.peerName = options.peerName || `DanpheDev (${os.hostname()})`;
        this.ip = options.ip || getLocalIpv4();
        this.peers = new Map();
        this.socket = null;
    }

    start(callback) {
        this.socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        this.socket.on('message', (msg, rinfo) => {
            const pkt = decodeFinderPacket(msg);
            if (!pkt || !pkt.peerId || pkt.peerId === this.peerId) return;
            const resolvedIp = pkt.ip || rinfo.address;
            this.peers.set(pkt.peerId, { ...pkt, ip: resolvedIp, lastSeen: Date.now() });
            if (pkt.kind === KIND_PROBE) {
                const reply = encodeFinderPacket({
                    kind: KIND_ANNOUNCE,
                    flags: 0x07,
                    tcpPort: this.tcpPort,
                    udpPort: this.udpPort,
                    peerId: this.peerId,
                    peerName: this.peerName,
                    ip: this.ip
                });
                this.socket.send(reply, rinfo.port, rinfo.address);
            }
        });
        this.socket.bind(this.port, () => {
            try { this.socket.setBroadcast(true); } catch (_) {}
            try { this.socket.addMembership(MCAST_GROUP); } catch (_) {}
            if (callback) callback();
        });
    }

    probe() {
        if (!this.socket) return;
        const pkt = encodeFinderPacket({
            kind: KIND_PROBE,
            flags: 0x07,
            tcpPort: this.tcpPort,
            udpPort: this.udpPort,
            peerId: this.peerId,
            peerName: this.peerName,
            ip: this.ip
        });
        this.socket.send(pkt, this.port, '255.255.255.255');
        this.socket.send(pkt, this.port, MCAST_GROUP);
    }

    getDevice() {
        return Array.from(this.peers.values());
    }

    stop(callback) {
        if (this.socket) {
            this.socket.close(callback);
            this.socket = null;
        } else if (callback) {
            callback();
        }
    }
}

module.exports = { UdpDeviceFinder, encodeFinderPacket, decodeFinderPacket, DEFAULT_PORT, KIND_PROBE, KIND_ANNOUNCE };
