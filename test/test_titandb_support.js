'use strict';
/**
 * TitanDB support verification:
 *  - CRUD: put/get/find/query/update/remove
 *  - Relational: FK indexed findRelated + join
 *  - Target directives: add/search/sort/delete via executeTarget
 *  - SISO bus ingest: SI 6-byte plain + SS 7-byte rolling-token secure
 *  - Persistence: WAL replay in a fresh instance (data + FK index rebuilt)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const TitanDB = require('../src/database/TitanDB');

let failures = 0;
function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

const walPath = path.join(os.tmpdir(), `danphe_titandb_test_${process.pid}.wal`);
try { fs.unlinkSync(walPath); } catch (_) {}

const db = new TitanDB({ filePath: walPath });

for (const m of ['put', 'get', 'find', 'query', 'update', 'remove', 'findRelated', 'join', 'executeTarget', 'ingestSerialBytes', 'generateRollingToken', 'verifyRollingToken', 'close']) {
  check(`API method ${m}() exists`, typeof db[m] === 'function');
}

db.put('items', { id: 1, name: 'A', room: 'r1' });
db.put('items', { id: 2, name: 'B', room: 'r1' });
db.put('items', { id: 3, name: 'C', room: 'r2' });
db.put('rooms', { id: '304', roomNumber: 304 });
db.put('orders', { id: 'o1', roomNumber: 304, itemId: 1 });
db.put('orders', { id: 'o2', roomNumber: 304, itemId: 1 });
db.put('orders', { id: 'o3', roomNumber: 305, itemId: 2 });

check('get(1) returns doc A', db.get(1) && db.get(1).name === 'A');
check('get("1") string id coerces same', db.get('1') && db.get('1').room === 'r1');
check('find(items) returns 3', db.find('items').length === 3);
check('query exact filter room=r1 returns 2', db.query('items', { room: 'r1' }).length === 2);
check('query predicate function works', db.query('items', (d) => d.id > 1).length === 2);

const upd = db.update(2, { name: 'B2' });
check('update merges patch, keeps other fields', upd && upd.name === 'B2' && upd.room === 'r1');
check('update unknown id returns null', db.update(999, { name: 'X' }) === null);

check('findRelated orders roomNumber=304 returns 2 (FK index)', db.findRelated('orders', 'roomNumber', 304).length === 2);
check('findRelated orders itemId=1 returns 2', db.findRelated('orders', 'itemId', 1).length === 2);
const joined = db.join('rooms', 'orders', 'roomNumber');
check('join rooms->orders attaches related list', joined.length === 1 && joined[0].orders_list.length === 2);

const added = db.executeTarget('add', 'items', { id: 4, name: 'D', room: 'r3' });
check('executeTarget add works', !!added && db.get(4).name === 'D');
check('executeTarget search finds B2', db.executeTarget('search', 'items', { query: 'b2' }).length === 1);
const sorted = db.executeTarget('sort', 'items', { field: 'name', order: 'asc' });
check('executeTarget sort asc first is A', sorted[0].name === 'A');
check('remove(3) returns true', db.remove(3) === true);
check('get(3) after remove is null', db.get(3) === null);

// SISO bus ingest: SI plain 6-byte
const si = Buffer.alloc(6);
si[0] = 0x53; si[1] = 0x49;
si.writeUInt16BE(50050, 2);
si.writeInt16BE(-42, 4);
const siRes = db.ingestSerialBytes(si);
check('SI ingest parses reg/val', siRes && siRes.reg === 50050 && siRes.val === -42 && db.registerStore.get(50050) === -42);

// SS secure 7-byte with rolling token
const token = db.generateRollingToken();
const ss = Buffer.alloc(7);
ss[0] = 0x53; ss[1] = 0x53; ss[2] = token;
ss.writeUInt16BE(50051, 3);
ss.writeInt16BE(777, 5);
const ssRes = db.ingestSerialBytes(ss);
check('SS ingest accepts valid rolling token', ssRes && ssRes.reg === 50051 && ssRes.val === 777);
const ssBad = Buffer.from(ss);
ssBad[2] = token ^ 0xFF;
check('SS ingest rejects bad token', db.ingestSerialBytes(ssBad) === false);

db.close();

// Persistence: fresh instance replays WAL (data + FK index + delete)
const db2 = new TitanDB({ filePath: walPath });
check('WAL replay: get(1) survives restart', db2.get(1) && db2.get(1).name === 'A');
check('WAL replay: updated B2 survives', db2.get(2) && db2.get(2).name === 'B2');
check('WAL replay: deleted id 3 stays deleted', db2.get(3) === null);
check('WAL replay: FK index rebuilt (orders for 304 = 2)', db2.findRelated('orders', 'roomNumber', 304).length === 2);

// Compaction: many updates to one doc grow the WAL; compact() shrinks it, data intact
for (let i = 0; i < 30; i++) db2.update(1, { name: 'A' + i });
const sizeBefore = fs.statSync(walPath).size;
const compactRes = db2.compact();
check('compact() shrinks WAL', compactRes.afterBytes < sizeBefore && compactRes.afterBytes > 0);
check('compact() keeps latest data', db2.get(1).name === 'A29');
check('compact() keeps FK index working', db2.findRelated('orders', 'roomNumber', 304).length === 2);
db2.close();

const db3 = new TitanDB({ filePath: walPath });
check('post-compact reopen: latest data survives', db3.get(1).name === 'A29');
check('post-compact reopen: deleted id stays deleted', db3.get(3) === null);
db3.close();

try { fs.unlinkSync(walPath); } catch (_) {}

if (failures === 0) {
  console.log('\n🎉 TITANDB SUPPORT TEST PASSED 100%!');
  process.exit(0);
}
console.log(`\n❌ ${failures} TitanDB check(s) FAILED`);
process.exit(1);
