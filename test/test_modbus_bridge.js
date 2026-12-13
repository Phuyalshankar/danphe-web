'use strict';
/**
 * ModbusBridge verification against a fake Modbus TCP instrument:
 *  - Developer-config validation: missing transport/slaveId/registers/baudRate rejected
 *    (no hardcoded device defaults in the framework core)
 *  - FC03/FC04 reads: uint16 scaled, float32, int16, CDAB word order
 *  - FC01/FC02 coil/discrete reads; per-register unitId addressing (multi-device bus)
 *  - FC06 write through writeRegister; FC05 single-coil and FC15 multiple-coil writes
 *  - Out-of-range read surfaces a Modbus exception via onError (no crash)
 *  - CRC16 known-vector + float encode/decode roundtrip (incl. CDAB)
 *  - Connect failure rejects cleanly
 */
const net = require('net');
const { ModbusBridge, crc16, decodeValue, encodeValue } = require('../src/protocol/ModbusBridge');

let failures = 0;
function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}
const approx = (a, b) => Math.abs(a - b) < 0.001;

(async () => {
  // CRC16 known vector: Modbus RTU request 01 03 00 00 00 0A -> CRC 0xCDC5 (wire C5 CD)
  check('crc16 known vector 0xCDC5', crc16(Buffer.from([1, 3, 0, 0, 0, 10])) === 0xCDC5);
  check('float32 encode/decode roundtrip', decodeValue('float32', encodeValue('float32', 230.5)) === 230.5);
  check('int16 encode/decode roundtrip', decodeValue('int16', encodeValue('int16', -100)) === -100);
  check('float32 CDAB encode/decode roundtrip', decodeValue('float32', encodeValue('float32', 230.5, 'CDAB'), 'CDAB') === 230.5);

  // Device-specific config must be supplied by the developer — never hardcoded defaults.
  const expectThrow = (name, fn, msgPart) => { let threw = false; try { fn(); } catch (e) { threw = String(e.message).includes(msgPart); } check(name, threw); };
  expectThrow('missing transport config is rejected (no hardcoded endpoint)', () => new ModbusBridge({ slaveId: 1, registers: [] }), 'config.transport');
  expectThrow('missing slaveId is rejected (no hardcoded unit id)', () => new ModbusBridge({ transport: { type: 'tcp', host: '127.0.0.1', port: 502 }, registers: [] }), 'slaveId');
  expectThrow('missing registers mapping is rejected', () => new ModbusBridge({ transport: { type: 'tcp', host: '127.0.0.1', port: 502 }, slaveId: 1 }), 'registers[]');
  expectThrow('RTU portPath without baudRate is rejected (no hardcoded baud)', () => new ModbusBridge({ transport: { type: 'rtu', portPath: 'COMx' }, slaveId: 1, registers: [] }), 'baudRate');
  expectThrow('entry without any slave/unit id is rejected', () => new ModbusBridge({ transport: { type: 'tcp', host: '127.0.0.1', port: 502 }, registers: [{ reg: 1, address: 0 }] }), 'slaveId');

  // Fake instrument memory: [0]=2400 (scaled x0.1 -> 240), [1..2]=float32 230.5, [3]=-100 int16,
  // [4]=777 (second unit), [10..11]=float32 230.5 in CDAB word order (lo,hi).
  const mem = new Uint16Array(64);
  mem[0] = 2400;
  const fb = Buffer.alloc(4);
  fb.writeFloatBE(230.5, 0);
  mem[1] = fb.readUInt16BE(0);
  mem[2] = fb.readUInt16BE(2);
  mem[3] = 0xFF9C;
  mem[4] = 777;
  mem[10] = fb.readUInt16BE(2);
  mem[11] = fb.readUInt16BE(0);
  const coilMem = new Array(16).fill(false);
  coilMem[0] = true;
  const discreteMem = new Array(16).fill(false);
  discreteMem[1] = true;
  const seenUnits = new Set();

  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 7) {
        const total = 6 + buf.readUInt16BE(4);
        if (buf.length < total) break;
        const frame = buf.slice(0, total);
        buf = buf.slice(total);
        const txn = frame.readUInt16BE(0);
        const unit = frame[6];
        seenUnits.add(unit);
        const pdu = frame.slice(7);
        const fc = pdu[0];
        let resp;
        if (fc === 3 || fc === 4) {
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          if (addr + qty > mem.length) {
            resp = Buffer.from([fc | 0x80, 2]);
          } else {
            const data = Buffer.alloc(qty * 2);
            for (let i = 0; i < qty; i++) data.writeUInt16BE(mem[addr + i], i * 2);
            resp = Buffer.concat([Buffer.from([fc, qty * 2]), data]);
          }
        } else if (fc === 6) {
          const addr = pdu.readUInt16BE(1);
          mem[addr] = pdu.readUInt16BE(3);
          resp = Buffer.from(pdu);
        } else if (fc === 16) {
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          for (let i = 0; i < qty; i++) mem[addr + i] = pdu.readUInt16BE(6 + i * 2);
          resp = pdu.slice(0, 5);
        } else if (fc === 1 || fc === 2) {
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          if (addr + qty > 16) {
            resp = Buffer.from([fc | 0x80, 2]);
          } else {
            const src = fc === 1 ? coilMem : discreteMem;
            const byteCount = Math.ceil(qty / 8);
            const data = Buffer.alloc(byteCount);
            for (let i = 0; i < qty; i++) {
              if (src[addr + i]) data[Math.floor(i / 8)] |= (1 << (i % 8));
            }
            resp = Buffer.concat([Buffer.from([fc, byteCount]), data]);
          }
        } else if (fc === 5) {
          const addr = pdu.readUInt16BE(1);
          coilMem[addr] = pdu.readUInt16BE(3) === 0xFF00;
          resp = Buffer.from(pdu);
        } else if (fc === 15) {
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          for (let i = 0; i < qty; i++) {
            coilMem[addr + i] = ((pdu[6 + Math.floor(i / 8)] >> (i % 8)) & 1) === 1;
          }
          resp = pdu.slice(0, 5);
        } else {
          resp = Buffer.from([fc | 0x80, 1]);
        }
        const head = Buffer.alloc(7);
        head.writeUInt16BE(txn, 0);
        head.writeUInt16BE(0, 2);
        head.writeUInt16BE(resp.length + 1, 4);
        head[6] = unit;
        sock.write(Buffer.concat([head, resp]));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const collected = {};
  const errors = [];
  const bridge = new ModbusBridge({
    transport: { type: 'tcp', host: '127.0.0.1', port },
    slaveId: 1,
    timeoutMs: 2000,
    registers: [
      { reg: 50050, fc: 3, address: 0, type: 'uint16', scale: 0.1, name: 'pv.voltage' },
      { reg: 50051, fc: 3, address: 1, type: 'float32', name: 'grid.voltage' },
      { reg: 50052, fc: 4, address: 3, type: 'int16', name: 'battery.current' },
      { reg: 50060, fc: 1, address: 0, kind: 'coil', name: 'relay.out' },
      { reg: 50061, fc: 2, address: 1, kind: 'discrete', name: 'input.1' },
      { reg: 50062, fc: 3, address: 10, type: 'float32', wordOrder: 'CDAB', name: 'grid.voltage.cdab' },
      { reg: 50063, unitId: 2, fc: 3, address: 4, type: 'uint16', name: 'second.device' },
      { reg: 50064, fc: 1, address: 4, kind: 'coil', writeFc: 15, name: 'relay.multi' },
      { reg: 50099, fc: 3, address: 63, type: 'uint32', name: 'out.of.range' }
    ],
    onRegister: (reg, val) => { collected[reg] = val; },
    onError: (e) => errors.push(e.message)
  });

  await bridge.connect();
  await bridge.pollOnce();

  check('uint16 scaled read (2400 x0.1 = 240)', approx(collected[50050], 240));
  check('float32 read (230.5)', collected[50051] === 230.5);
  check('int16 read (-100)', collected[50052] === -100);
  check('coil read FC01 (relay.out = 1)', collected[50060] === 1);
  check('discrete read FC02 (input.1 = 1)', collected[50061] === 1);
  check('float32 CDAB word-order read (230.5)', collected[50062] === 230.5);
  check('per-register unitId read (second device = 777)', collected[50063] === 777);
  check('unit 2 was addressed on the wire', seenUnits.has(2));
  check('out-of-range read surfaces Modbus exception via onError', errors.some((m) => m.includes('exception 2')));

  await bridge.writeRegister(50050, 241.5);
  check('writeRegister FC06 updates device memory (2415)', mem[0] === 2415);
  await bridge.pollOnce();
  check('poll after write reads back 241.5', approx(collected[50050], 241.5));

  await bridge.writeRegister(50060, 0);
  check('writeRegister FC05 clears coil memory', coilMem[0] === false);
  await bridge.writeRegister(50064, 1);
  check('writeRegister FC15 sets coil memory', coilMem[4] === true);

  bridge.stop();

  // Connect failure rejects cleanly
  const dead = new ModbusBridge({
    transport: { type: 'tcp', host: '127.0.0.1', port: 59998 },
    slaveId: 1,
    timeoutMs: 1000,
    registers: []
  });
  let connectFailed = false;
  try {
    await dead.connect();
  } catch (_) {
    connectFailed = true;
  }
  try { dead.stop(); } catch (_) {}
  check('connect to dead port rejects', connectFailed);

  server.close();
  await new Promise((r) => setTimeout(r, 200));

  if (failures === 0) {
    console.log('\n🎉 MODBUS BRIDGE TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} Modbus bridge check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ Modbus bridge test crashed:', e && e.stack ? e.stack : e);
  process.exit(1);
});
