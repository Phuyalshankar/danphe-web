'use strict';
/**
 * Dolphin64Protocol.js
 * Danphe-Native Pro <-> C++17 Dolphin-Server 32-byte .dolp64 Wire Codec (Zero-JSON)
 */

const net = require('net');

const CMD64 = Object.freeze({
  READ: 0x01, WRITE: 0x02, STREAM: 0x03, PING: 0x04, ACK: 0x05,
  DELTA: 0x10, AUTH: 0x11, ERR: 0xFF,
});

const FLAG64 = Object.freeze({
  SESSION: 0x01, CTRL: 0x02, ACK_REQ: 0x04, INT64: 0x08,
});

class Dolphin64Protocol {
  static encodeAuth(token) {
    return this.encodePacket({ cmd: CMD64.AUTH, flags: FLAG64.ACK_REQ, value: String(token || '') });
  }

  static encodePacket({ cmd = CMD64.WRITE, flags = 0, domain = 0x10, parent = 0, sub = 0, slot = 0, value = '' }) {
    const buf = Buffer.alloc(32);
    let f = flags;
    let pLen = 0;
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isInteger(value))) {
      f |= FLAG64.INT64;
      buf.writeBigInt64LE(BigInt(value), 12);
      pLen = 8;
    } else {
      const s = Buffer.from(String(value ?? ''), 'utf8');
      pLen = Math.min(20, s.length);
      s.copy(buf, 12, 0, pLen);
    }
    buf.writeUInt8(cmd & 0xFF, 0);
    buf.writeUInt8(f & 0xFF, 1);
    buf.writeUInt16LE(pLen, 2);
    buf.writeUInt32LE(domain >>> 0, 4);
    buf.writeUInt16LE(parent & 0xFFFF, 8);
    buf.writeUInt8(sub & 0xFF, 10);
    buf.writeUInt8(slot & 0xFF, 11);
    return buf;
  }

  static decodePacket(buf) {
    if (!buf || buf.length < 32) return null;
    const cmd = buf.readUInt8(0);
    const flags = buf.readUInt8(1);
    const payloadLen = Math.min(20, buf.readUInt16LE(2));
    const domain = buf.readUInt32LE(4);
    const parent = buf.readUInt16LE(8);
    const sub = buf.readUInt8(10);
    const slot = buf.readUInt8(11);
    const isInt = Boolean(flags & FLAG64.INT64) && payloadLen === 8;
    const value = isInt
      ? buf.readBigInt64LE(12)
      : (payloadLen > 0 ? buf.subarray(12, 12 + payloadLen).toString('utf8') : '');
    return { cmd, flags, domain, parent, sub, slot, value };
  }
}

class Dolphin64TcpClient {
  constructor({ host = '127.0.0.1', port = 9092, tcpToken = '' } = {}) {
    this.host = host;
    this.port = port;
    this.tcpToken = tcpToken;
    this._sock = null;
  }

  connect() {
    if (this._sock && !this._sock.destroyed) return Promise.resolve(this._sock);
    return new Promise((resolve, reject) => {
      const s = net.createConnection({ host: this.host, port: this.port }, () => {
        s.setNoDelay(true);
        if (!this.tcpToken) { this._sock = s; return resolve(s); }
        let rx = Buffer.alloc(0);
        const onData = (c) => {
          rx = Buffer.concat([rx, c]);
          if (rx.length < 32) return;
          s.off('data', onData);
          const f = Dolphin64Protocol.decodePacket(rx.subarray(0, 32));
          if (f && f.cmd === CMD64.ACK) { this._sock = s; resolve(s); }
          else { s.destroy(); reject(new Error('TCP_AUTH_FAILED')); }
        };
        s.on('data', onData);
        s.once('close', () => reject(new Error('TCP_AUTH_CLOSED')));
        s.write(Dolphin64Protocol.encodeAuth(this.tcpToken));
      });
      s.on('error', reject);
    });
  }

  async writeInt({ domain = 0x10, parent = 0, sub = 0, slot = 0, value = 0 }) {
    const s = await this.connect();
    const pkt = Dolphin64Protocol.encodePacket({ cmd: CMD64.WRITE, domain, parent, sub, slot, value });
    return new Promise((resolve, reject) => s.write(pkt, (e) => (e ? reject(e) : resolve(true))));
  }

  async read({ domain = 0x10, parent = 0, sub = 0, slot = 0 }) {
    const s = await this.connect();
    return new Promise((resolve, reject) => {
      let rx = Buffer.alloc(0);
      const onData = (c) => {
        rx = Buffer.concat([rx, c]);
        if (rx.length >= 32) {
          s.off('data', onData);
          resolve(Dolphin64Protocol.decodePacket(rx.subarray(0, 32)));
        }
      };
      s.on('data', onData);
      s.write(Dolphin64Protocol.encodePacket({ cmd: CMD64.READ, flags: FLAG64.ACK_REQ, domain, parent, sub, slot }), (e) => {
        if (e) { s.off('data', onData); reject(e); }
      });
    });
  }

  close() {
    if (this._sock) { try { this._sock.destroy(); } catch (_) {} this._sock = null; }
  }
}

module.exports = { CMD64, FLAG64, Dolphin64Protocol, Dolphin64TcpClient };
