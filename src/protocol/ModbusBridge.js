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
 * the framework (no hardcoded endpoints, baud rates, slave/unit ids or
 * register maps):
 *   { reg: <TitanReg>, slaveId|unitId: <id>, fc: 1|2|3|4, address: <ModbusAddress>,
 *     kind: 'register'|'coil'|'discrete', type: 'uint16'|'int16'|'uint32'|'int32'|'float32',
 *     scale: <scale>, offset: <offset>, wordOrder: 'ABCD'|'CDAB'|'BADC'|'DCBA',
 *     writeFc: 5|6|15|16, name: '<semantic.name>' }
 * Reads: FC01 coils / FC02 discrete inputs / FC03 holding / FC04 input registers.
 * Writes: FC05 single coil / FC15 multiple coils / FC06 single register /
 * FC16 multiple registers (explicit writeFc or inferred from kind + value).
 * Polling decodes + scales values and reports via onRegister(reg, value, entry);
 * writeRegister(reg, value) reverse-maps through the same entry.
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

function swapBytes(v) {
  return ((v & 0xFF) << 8) | ((v >> 8) & 0xFF);
}

// Word/byte order normalization (ABCD default; CDAB/BADC/DCBA per-register config).
// Each transform is its own inverse, so decode and encode share it.
function normalizeRegs(regs, order) {
  const o = String(order || 'ABCD').toUpperCase();
  if (regs.length === 2) {
    if (o === 'CDAB') return [regs[1], regs[0]];
    if (o === 'BADC') return regs.map(swapBytes);
    if (o === 'DCBA') return [swapBytes(regs[1]), swapBytes(regs[0])];
    return regs;
  }
  if ((o === 'BADC' || o === 'DCBA') && regs.length === 1) return [swapBytes(regs[0])];
  return regs;
}

function decodeValue(type, regs, order) {
  const rs = normalizeRegs(regs, order);
  switch (type) {
    case 'int16': {
      const v = rs[0] & 0xFFFF;
      return v > 0x7FFF ? v - 0x10000 : v;
    }
    case 'uint32':
      return (((rs[0] & 0xFFFF) * 65536) + (rs[1] & 0xFFFF)) >>> 0;
    case 'int32':
      return (((rs[0] & 0xFFFF) << 16) | (rs[1] & 0xFFFF)) | 0;
    case 'float32': {
      const b = Buffer.alloc(4);
      b.writeUInt16BE(rs[0] & 0xFFFF, 0);
      b.writeUInt16BE(rs[1] & 0xFFFF, 2);
      return b.readFloatBE(0);
    }
    default:
      return rs[0] & 0xFFFF;
  }
}

function encodeValue(type, value, order) {
  let be;
  if (type === 'float32') {
    const b = Buffer.alloc(4);
    b.writeFloatBE(Number(value), 0);
    be = [b.readUInt16BE(0), b.readUInt16BE(2)];
  } else if (type === 'uint32' || type === 'int32') {
    const v = Number(value) >>> 0;
    be = [(v >>> 16) & 0xFFFF, v & 0xFFFF];
  } else {
    be = [Math.round(Number(value)) & 0xFFFF];
  }
  return normalizeRegs(be, order);
}

class ModbusBridge {
  constructor(config = {}) {
    // Device-specific values are never hardcoded in the framework:
    // endpoint/serial settings, slave/unit ids and the register map must
    // come from the developer/application configuration.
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
    if (!Array.isArray(config.registers)) {
      throw new Error('ModbusBridge requires developer-supplied registers[] mapping');
    }
    this.registers = config.registers;
    this.slaveId = config.slaveId; // may be undefined when every entry carries its own slaveId/unitId
    const hasGlobalSlave = this.slaveId !== undefined && this.slaveId !== null;
    for (const entry of this.registers) {
      const es = entry && (entry.slaveId !== undefined ? entry.slaveId : entry.unitId);
      if (!hasGlobalSlave && (es === undefined || es === null)) {
        throw new Error('ModbusBridge requires developer-supplied slaveId (global config.slaveId or per-register slaveId/unitId)');
      }
    }
    if (!hasGlobalSlave && this.registers.length === 0) {
      throw new Error('ModbusBridge requires developer-supplied slaveId/unitId');
    }
    this.pollMs = config.pollMs || 2000;
    this.timeoutMs = config.timeoutMs || 3000;
    this.onRegister = typeof config.onRegister === 'function' ? config.onRegister : () => {};
    this.onError = typeof config.onError === 'function' ? config.onError : (e) => console.error('[ModbusBridge]', e.message);

    this._socket = null;
    this._stream = null;
    this._ownsStream = false;
    this._rxBuf = Buffer.alloc(0);
    this._pending = null;
    this._txn = 0;
    this._queue = Promise.resolve();
    this._timer = null;
    this._stopped = false;
  }

  async connect() {
    if (this._stream) return this;
    this._stopped = false;
    if (this.isTcp) {
      this._socket = net.connect({ host: this.transport.host, port: this.transport.port });
      this._stream = this._socket;
      this._ownsStream = true;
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
        const serialOpts = { path: this.transport.portPath, baudRate: this.transport.baudRate, autoOpen: false };
        for (const k of ['dataBits', 'stopBits', 'parity', 'rtscts', 'xon', 'xoff']) {
          if (this.transport[k] !== undefined) serialOpts[k] = this.transport[k];
        }
        this._stream = new SerialPortCtor(serialOpts);
        this._ownsStream = true;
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
    if (!this.isTcp && this._ownsStream) {
      // Let the device finish booting after DTR reset and drop boot garbage.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      this._rxBuf = Buffer.alloc(0);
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
        this._resolvePending(frame.slice(7), frame.readUInt16BE(0), frame[6]);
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
      const crcCalc = crc16(frame.slice(0, total - 2));
      const crcWire = frame.readUInt16LE(total - 2);
      if (crcCalc !== crcWire) {
        // Resync: drop one byte and retry (boot garbage / partial frames)
        this._rxBuf = this._rxBuf.slice(1);
        if (!this._pending._crcLogged) {
          this._pending._crcLogged = true;
          this.onError(new Error('Modbus RTU CRC mismatch — resynchronizing'));
        }
        continue;
      }
      this._rxBuf = this._rxBuf.slice(total);
      this._resolvePending(frame.slice(1, total - 2), null, frame[0]);
    }
  }

  _resolvePending(pdu, txn, unit) {
    const p = this._pending;
    if (!p) return;
    if (txn !== null && p.txn !== null && txn !== p.txn) return; // stale/late frame
    if (unit !== null && unit !== undefined && p.slaveId !== undefined && unit !== p.slaveId) return; // other device on shared bus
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

  _request(pdu, slaveId) {
    const unit = slaveId !== undefined ? slaveId : this.slaveId;
    if (unit === undefined || unit === null) {
      return Promise.reject(new Error('Modbus request requires a slaveId/unitId (global config or per-register entry)'));
    }
    return this._enqueue(() => new Promise((resolve, reject) => {
      if (!this._stream) { reject(new Error('ModbusBridge not connected')); return; }
      const txn = (++this._txn) & 0xFFFF;
      let frame;
      if (this.isTcp) {
        const header = Buffer.alloc(7);
        header.writeUInt16BE(txn, 0);
        header.writeUInt16BE(0, 2);
        header.writeUInt16BE(pdu.length + 1, 4);
        header[6] = unit;
        frame = Buffer.concat([header, pdu]);
      } else {
        const body = Buffer.concat([Buffer.from([unit]), pdu]);
        const crcBuf = Buffer.alloc(2);
        crcBuf.writeUInt16LE(crc16(body), 0);
        frame = Buffer.concat([body, crcBuf]);
      }
      const pending = { resolve, reject, timer: null, txn, slaveId: unit };
      const timer = setTimeout(() => {
        if (this._pending === pending) {
          this._pending = null;
          reject(new Error('Modbus request timeout'));
        }
      }, this.timeoutMs);
      if (timer.unref) timer.unref();
      pending.timer = timer;
      this._pending = pending;
      this._stream.write(frame);
    }));
  }

  _slaveFor(entry) {
    const id = entry && entry.slaveId !== undefined ? entry.slaveId
      : (entry && entry.unitId !== undefined ? entry.unitId : this.slaveId);
    if (id === undefined || id === null) {
      throw new Error('Modbus entry requires slaveId/unitId (or config.slaveId)');
    }
    return id;
  }

  _kindOf(entry) {
    if (entry.kind) return String(entry.kind).toLowerCase();
    return (entry.fc === 1 || entry.fc === 2) ? 'coil' : 'register';
  }

  async readRaw(entry) {
    const slaveId = this._slaveFor(entry);
    const kind = this._kindOf(entry);
    const scale = entry.scale !== undefined ? entry.scale : 1;
    const offset = entry.offset || 0;
    if (kind === 'coil' || kind === 'discrete' || entry.fc === 1 || entry.fc === 2) {
      const fc = entry.fc || (kind === 'discrete' ? 2 : 1);
      const qty = entry.quantity || entry.qty || 1;
      const pdu = Buffer.alloc(5);
      pdu[0] = fc;
      pdu.writeUInt16BE(entry.address || 0, 1);
      pdu.writeUInt16BE(qty, 3);
      const resp = await this._request(pdu, slaveId);
      const bit = (resp[2] >> 0) & 1;
      return {
        value: Math.round((bit * scale + offset) * 1000) / 1000,
        rawRegs: [bit],
        rawHex: resp.slice(2).toString('hex').toUpperCase(),
      };
    }
    const fc = entry.fc || 3;
    const qty = regCount(entry.type || 'uint16');
    const pdu = Buffer.alloc(5);
    pdu[0] = fc;
    pdu.writeUInt16BE(entry.address || 0, 1);
    pdu.writeUInt16BE(qty, 3);
    const resp = await this._request(pdu, slaveId);
    const regs = [];
    for (let i = 0; i < qty; i++) regs.push(resp.readUInt16BE(2 + i * 2));
    const v = decodeValue(entry.type || 'uint16', regs, entry.wordOrder || entry.byteOrder) * scale + offset;
    return {
      value: Math.round(v * 1000) / 1000,
      rawRegs: regs,
      rawHex: regs.map((r) => r.toString(16).toUpperCase().padStart(4, '0')).join(' '),
    };
  }

  async _read(entry) {
    const res = await this.readRaw(entry);
    return res.value;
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
    const slaveId = this._slaveFor(entry);
    const kind = this._kindOf(entry);
    const addr = entry.address || 0;

    if (kind === 'coil' || kind === 'discrete' || entry.writeFc === 5 || entry.writeFc === 15) {
      const vals = Array.isArray(value) ? value : [value];
      const writeFc = entry.writeFc || (vals.length > 1 || entry.quantity > 1 ? 15 : 5);
      if (writeFc === 15) {
        const qty = entry.quantity || vals.length;
        const byteCount = Math.ceil(qty / 8);
        const pdu = Buffer.alloc(6 + byteCount);
        pdu[0] = 15;
        pdu.writeUInt16BE(addr, 1);
        pdu.writeUInt16BE(qty, 3);
        pdu[5] = byteCount;
        for (let i = 0; i < qty; i++) {
          if (vals[i] && Number(vals[i]) !== 0) pdu[6 + Math.floor(i / 8)] |= (1 << (i % 8));
        }
        return this._request(pdu, slaveId);
      }
      const outPdu = Buffer.alloc(5);
      outPdu[0] = 5;
      outPdu.writeUInt16BE(addr, 1);
      outPdu.writeUInt16BE(vals[0] && Number(vals[0]) !== 0 ? 0xFF00 : 0x0000, 3);
      return this._request(outPdu, slaveId);
    }

    const scale = entry.scale !== undefined ? entry.scale : 1;
    const offset = entry.offset || 0;
    const regs = encodeValue(entry.type || 'uint16', (Number(value) - offset) / scale, entry.wordOrder || entry.byteOrder);
    const writeFc = entry.writeFc || (regs.length > 1 ? 16 : 6);
    if (writeFc === 6) {
      if (regs.length !== 1) throw new Error(`Register ${reg} encodes to ${regs.length} words; FC06 writes exactly one`);
      const pdu = Buffer.alloc(5);
      pdu[0] = 6;
      pdu.writeUInt16BE(addr, 1);
      pdu.writeUInt16BE(regs[0], 3);
      return this._request(pdu, slaveId);
    }
    const pdu = Buffer.alloc(9);
    pdu[0] = 16;
    pdu.writeUInt16BE(addr, 1);
    pdu.writeUInt16BE(regs.length, 3);
    pdu[5] = regs.length * 2;
    regs.forEach((r, i) => pdu.writeUInt16BE(r, 6 + i * 2));
    return this._request(pdu, slaveId);
  }

  stop() {
    this._stopped = true;
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this._failPending(new Error('ModbusBridge stopped'));
    if (this._socket) {
      try { this._socket.end(); } catch (_) {}
      this._socket = null;
    }
    if (this._ownsStream && this._stream && typeof this._stream.close === 'function') {
      try { this._stream.close(); } catch (_) {}
    }
    this._stream = null;
    this._rxBuf = Buffer.alloc(0);
  }
}

ModbusBridge.crc16 = crc16;

ModbusBridge.probeRegister = async function probeRegister(transport, entry = {}, timeoutMs = 2500) {
  const slaveId = entry.slaveId !== undefined ? Number(entry.slaveId) : (entry.unitId !== undefined ? Number(entry.unitId) : 1);
  const fullEntry = {
    reg: Number(entry.reg) || 1,
    slaveId,
    fc: Number(entry.fc) || 3,
    address: Number(entry.address) || 0,
    type: entry.type || 'uint16',
    wordOrder: entry.wordOrder || entry.byteOrder || 'ABCD',
    scale: entry.scale !== undefined ? Number(entry.scale) : 1,
    offset: entry.offset !== undefined ? Number(entry.offset) : 0,
    kind: entry.kind,
  };
  const bridge = new ModbusBridge({
    transport,
    slaveId,
    timeoutMs: Number(timeoutMs) || 2500,
    registers: [fullEntry],
    onError: () => {},
  });
  const started = Date.now();
  try {
    await bridge.connect();
    const res = await bridge.readRaw(fullEntry);
    return {
      ok: true,
      value: res.value,
      rawRegs: res.rawRegs,
      rawHex: res.rawHex,
      latencyMs: Date.now() - started,
      slaveId,
      address: fullEntry.address,
      fc: fullEntry.fc,
      type: fullEntry.type,
      wordOrder: fullEntry.wordOrder,
    };
  } finally {
    try { bridge.stop(); } catch (_) {}
  }
};

ModbusBridge.listSerialPorts = async function listSerialPorts() {
  try {
    const sp = require('serialport');
    if (sp && sp.SerialPort && typeof sp.SerialPort.list === 'function') {
      const list = await sp.SerialPort.list();
      return list.map((p) => ({ path: p.path, manufacturer: p.manufacturer || '', friendlyName: p.friendlyName || p.path }));
    }
  } catch (_) {}
  if (process.platform === 'win32') {
    try {
      const { execFileSync } = require('child_process');
      const out = execFileSync('reg', ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'], { encoding: 'utf8', timeout: 1500 });
      const ports = [];
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/REG_SZ\s+(COM\d+)/i);
        if (m) ports.push({ path: m[1].toUpperCase(), manufacturer: 'Windows Serial', friendlyName: m[1].toUpperCase() });
      }
      return ports;
    } catch (_) { return []; }
  }
  try {
    const fs = require('fs');
    return fs.readdirSync('/dev')
      .filter((n) => /^(ttyUSB|ttyACM|ttyS\d|cu\.usb)/i.test(n))
      .map((n) => ({ path: '/dev/' + n, manufacturer: 'POSIX Serial', friendlyName: '/dev/' + n }));
  } catch (_) { return []; }
};

module.exports = { ModbusBridge, crc16, decodeValue, encodeValue, regCount };
