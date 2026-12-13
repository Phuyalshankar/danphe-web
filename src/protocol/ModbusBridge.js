'use strict';

/**
 * ModbusBridge — bring classic IoT instruments (solar inverters, meters, PLCs
 * speaking Modbus TCP/RTU) into the Titan-Bus register model.
 *
 * Transport:
 *   - TCP:    MBAP framing over net.Socket (pure JS, zero dependencies)
 *   - RTU:    slave+PDU+CRC16 over any duplex stream (serialport instance,
 *             TCP socket, or in-process PassThrough for tests)
 *
 * Register mapping is developer/device configuration, never built into
 * the framework (no hardcoded Titan regs, Modbus addresses, scales or names):
 *   { reg: <TitanReg>, fc: 3|4, address: <ModbusAddress>,
 *     type: 'uint16'|'int16'|'uint32'|'int32'|'float32',
 *     scale: <scale>, offset: <offset>, name: '<semantic.name>' }
 * Polling reads mapped addresses, decodes + scales values, and reports them
 * via onRegister(reg, engineeringValue, entry). writeRegister(reg, value)
 * reverse-maps through the same entry (FC06 single / FC16 multiple).
 *
 * Typical wiring (DevServer does this for you when options.modbus is set):
 *   onRegister: (reg, val) => { broadcastRegister(reg, round(val)); _pushSse({type:'register', reg, val}); }
 */

const net = require('net');

function crc16(buf) {
  let crc = 0xFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xA001) : (crc >>> 1);
  }
  return crc & 0xFFFF;
}

function regCount(type) {
  return (type === 'uint32' || type === 'int32' || type === 'float32') ? 2 : 1;
}

function decodeValue(type, regs) {
  switch (type) {
    case 'int16': {
      const v = regs[0] & 0xFFFF;
      return v > 0x7FFF ? v - 0x10000 : v;
    }
    case 'uint32':
      return (((regs[0] & 0xFFFF) * 65536) + (regs[1] & 0xFFFF)) >>> 0;
    case 'int32':
      return (((regs[0] & 0xFFFF) << 16) | (regs[1] & 0xFFFF)) | 0;
    case 'float32': {
      const b = Buffer.alloc(4);
      b.writeUInt16BE(regs[0] & 0xFFFF, 0);
      b.writeUInt16BE(regs[1] & 0xFFFF, 2);
      return b.readFloatBE(0);
    }
    default:
      return regs[0] & 0xFFFF;
  }
}

function encodeValue(type, value) {
  if (type === 'float32') {
    const b = Buffer.alloc(4);
    b.writeFloatBE(Number(value), 0);
    return [b.readUInt16BE(0), b.readUInt16BE(2)];
  }
  if (type === 'uint32' || type === 'int32') {
    const v = Number(value) >>> 0;
    return [(v >>> 16) & 0xFFFF, v & 0xFFFF];
  }
  return [Math.round(Number(value)) & 0xFFFF];
}

class ModbusBridge {
  constructor(config = {}) {
    // Device-specific values are never hardcoded in the framework:
    // endpoint/serial settings, slaveId and the register map must come
    // from the developer/application configuration.
    if (!config.transport || typeof config.transport !== 'object') {
      throw new Error('ModbusBridge requires developer-supplied config.transport (TCP: {type:"tcp",host,port}; RTU: {type:"rtu",portPath,baudRate} or a stream)');
    }
    this.transport = config.transport;
    const ttype = String(this.transport.type || '').toLowerCase();
    if (!['tcp', 'rtu', 'serial', 'stream'].includes(ttype)) {
      throw new Error(`Unsupported Modbus transport type: ${ttype || '(missing)'}. Use tcp, rtu, serial, or stream`);
    }
    this.isTcp = ttype === 'tcp';
    if (this.isTcp && (!this.transport.host || !this.transport.port)) {
      throw new Error('Modbus TCP transport requires developer-supplied host and port');
    }
    if (!this.isTcp && this.transport.portPath && !this.transport.baudRate) {
      throw new Error('Modbus RTU portPath transport requires developer-supplied baudRate');
    }
    if (config.slaveId === undefined || config.slaveId === null) {
      throw new Error('ModbusBridge requires developer-supplied slaveId');
    }
    this.slaveId = config.slaveId;
    if (!Array.isArray(config.registers)) {
      throw new Error('ModbusBridge requires developer-supplied registers[] mapping');
    }
    this.registers = config.registers;
    this.pollMs = config.pollMs || 2000;
    this.timeoutMs = config.timeoutMs || 3000;
    this.onRegister = typeof config.onRegister === 'function' ? config.onRegister : () => {};
    this.onError = typeof config.onError === 'function' ? config.onError : (e) => console.error('[ModbusBridge]', e.message);

    this._socket = null;
    this._stream = null;
    this._rxBuf = Buffer.alloc(0);
    this._pending = null;
    this._txn = 0;
    this._queue = Promise.resolve();
    this._timer = null;
  }

  async connect() {
    if (this._stream) return this;
    this._stopped = false;
    if (this.isTcp) {
      this._socket = net.connect({ host: this.transport.host, port: this.transport.port });
      this._stream = this._socket;
      await new Promise((resolve, reject) => {
        const onErr = (e) => { this._socket.removeListener('connect', onOk); reject(e); };
        const onOk = () => { this._socket.removeListener('error', onErr); resolve(); };
        this._socket.once('connect', onOk);
        this._socket.once('error', onErr);
      });
    } else {
      this._stream = this.transport.stream || this.transport.port || null;
      if (!this._stream && this.transport.portPath) {
        let SerialPortCtor = null;
        try { SerialPortCtor = require('serialport').SerialPort; }
        catch (_) { throw new Error('Serial driver missing. Install with: npm install serialport'); }
        this._stream = new SerialPortCtor({ path: this.transport.portPath, baudRate: this.transport.baudRate, autoOpen: false });
      }
      if (!this._stream) throw new Error('RTU transport requires a developer-supplied stream/port instance or {type:"rtu", portPath:"<serial-path>", baudRate:<baud>} config');
      if (typeof this._stream.open === 'function' && this._stream.isOpen === false) {
        await new Promise((resolve, reject) => this._stream.open((e) => (e ? reject(e) : resolve())));
      }
    }
    this._stream.on('data', (chunk) => this._onData(chunk));
    this._stream.on('error', (e) => { this.onError(e); this._failPending(e); });
    if (typeof this._stream.on === 'function') {
      this._stream.on('close', () => {
        this._failPending(new Error('Modbus transport closed'));
        if (this._ownsStream && !this._stopped) {
          setTimeout(() => {
            if (this._stopped) return;
            this._stream = null;
            this.connect().catch(() => {});
          }, 1000);
        }
      });
    }
    return this;
  }

  _failPending(err) {
    if (this._pending) {
      const p = this._pending;
      this._pending = null;
      clearTimeout(p.timer);
      p.reject(err);
    }
  }

  _onData(chunk) {
    this._rxBuf = Buffer.concat([this._rxBuf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    this._tryParse();
  }

  _tryParse() {
    if (this.isTcp) {
      while (this._rxBuf.length >= 7) {
        const total = 6 + this._rxBuf.readUInt16BE(4);
        if (this._rxBuf.length < total) return;
        const frame = this._rxBuf.slice(0, total);
        this._rxBuf = this._rxBuf.slice(total);
        this._resolvePending(frame.slice(7), frame.readUInt16BE(0));
      }
      return;
    }
    while (this._pending && this._rxBuf.length >= 3) {
      const fc = this._rxBuf[1];
      let total = null;
      if (fc & 0x80) total = 5;
      else if (fc === 1 || fc === 2 || fc === 3 || fc === 4) total = 3 + this._rxBuf[2] + 2;
      else if (fc === 5 || fc === 6 || fc === 15 || fc === 16) total = 8;
      if (!total || this._rxBuf.length < total) return;
      const frame = this._rxBuf.slice(0, total);
      this._rxBuf = this._rxBuf.slice(total);
      const crcCalc = crc16(frame.slice(0, total - 2));
      const crcWire = frame.readUInt16LE(total - 2);
      if (crcCalc !== crcWire) {
        this.onError(new Error('Modbus RTU CRC mismatch'));
        continue;
      }
      this._resolvePending(frame.slice(1, total - 2), null);
    }
  }

  _resolvePending(pdu, txn) {
    const p = this._pending;
    if (!p) return;
    if (txn !== null && p.txn !== null && txn !== p.txn) return; // stale/late frame
    this._pending = null;
    clearTimeout(p.timer);
    const fc = pdu[0];
    if (fc & 0x80) {
      p.reject(new Error(`Modbus exception ${pdu[1]} (fc ${fc & 0x7F})`));
      return;
    }
    p.resolve(pdu);
  }

  _enqueue(fn) {
    const run = () => fn();
    const p = this._queue.then(run, run);
    this._queue = p.then(() => {}, () => {});
    return p;
  }

  _request(pdu) {
    return this._enqueue(() => new Promise((resolve, reject) => {
      if (!this._stream) { reject(new Error('ModbusBridge not connected')); return; }
      const txn = (++this._txn) & 0xFFFF;
      let frame;
      if (this.isTcp) {
        const header = Buffer.alloc(7);
        header.writeUInt16BE(txn, 0);
        header.writeUInt16BE(0, 2);
        header.writeUInt16BE(pdu.length + 1, 4);
        header[6] = this.slaveId;
        frame = Buffer.concat([header, pdu]);
      } else {
        const body = Buffer.concat([Buffer.from([this.slaveId]), pdu]);
        const crcBuf = Buffer.alloc(2);
        crcBuf.writeUInt16LE(crc16(body), 0);
        frame = Buffer.concat([body, crcBuf]);
      }
      const timer = setTimeout(() => {
        if (this._pending && this._pending.txn === txn) {
          this._pending = null;
          reject(new Error('Modbus request timeout'));
        }
      }, this.timeoutMs);
      if (timer.unref) timer.unref();
      this._pending = { resolve, reject, timer, txn: this.isTcp ? txn : null };
      this._stream.write(frame);
    }));
  }

  async _read(entry) {
    const fc = entry.fc || 3;
    const qty = regCount(entry.type || 'uint16');
    const pdu = Buffer.alloc(5);
    pdu[0] = fc;
    pdu.writeUInt16BE(entry.address || 0, 1);
    pdu.writeUInt16BE(qty, 3);
    const resp = await this._request(pdu);
    const regs = [];
    for (let i = 0; i < qty; i++) regs.push(resp.readUInt16BE(2 + i * 2));
    const scale = entry.scale !== undefined ? entry.scale : 1;
    const offset = entry.offset || 0;
    const v = decodeValue(entry.type || 'uint16', regs) * scale + offset;
    return Math.round(v * 1000) / 1000;
  }

  async pollOnce() {
    for (const entry of this.registers) {
      try {
        const val = await this._read(entry);
        this.onRegister(entry.reg, val, entry);
      } catch (e) {
        this.onError(e);
      }
    }
  }

  start() {
    if (this._timer) return this;
    this.pollOnce().catch(() => {});
    this._timer = setInterval(() => { this.pollOnce().catch(() => {}); }, this.pollMs);
    return this;
  }

  async writeRegister(reg, value) {
    const entry = this.registers.find((r) => r.reg === reg);
    if (!entry) throw new Error(`No Modbus mapping for register ${reg}`);
    const scale = entry.scale !== undefined ? entry.scale : 1;
    const offset = entry.offset || 0;
    const regs = encodeValue(entry.type || 'uint16', (Number(value) - offset) / scale);
    const addr = entry.address || 0;
    if (regs.length === 1) {
      const pdu = Buffer.alloc(5);
      pdu[0] = 6;
      pdu.writeUInt16BE(addr, 1);
      pdu.writeUInt16BE(regs[0], 3);
      return this._request(pdu);
    }
    const pdu = Buffer.alloc(9);
    pdu[0] = 16;
    pdu.writeUInt16BE(addr, 1);
    pdu.writeUInt16BE(regs.length, 3);
    pdu[5] = regs.length * 2;
    regs.forEach((r, i) => pdu.writeUInt16BE(r, 6 + i * 2));
    return this._request(pdu);
  }

  stop() {
    this._stopped = true;
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this._failPending(new Error('ModbusBridge stopped'));
    if (this._socket) {
      try { this._socket.end(); } catch (_) {}
      this._socket = null;
    }
    this._stream = null;
    this._rxBuf = Buffer.alloc(0);
  }
}

ModbusBridge.crc16 = crc16;

module.exports = { ModbusBridge, crc16, decodeValue, encodeValue, regCount };
