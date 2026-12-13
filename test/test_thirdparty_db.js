'use strict';
/**
 * Third-party DB adapter verification:
 *  - SQLite (node:sqlite built-in): live CRUD + query + persistence + injection safety
 *  - Titan backend through the same async factory API
 *  - MongoDB/Postgres/MySQL: missing-driver error paths (install hints) when drivers absent
 *  - Collection-name validation
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDatabase } = require('../src/database/ExternalDB');

let failures = 0;
function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

function driverPresent(pkg) {
  try { require.resolve(pkg); return true; } catch (_) { return false; }
}

async function expectInstallHint(type, pkg, hint) {
  if (driverPresent(pkg)) {
    console.log(`ℹ️ SKIP: ${type} driver present, missing-driver path not applicable`);
    return;
  }
  try {
    const db = await createDatabase({ type, url: 'mongodb://127.0.0.1:1/danphe' });
    try { await db.close(); } catch (_) {}
    check(`${type} without driver throws install hint`, false);
  } catch (e) {
    check(`${type} without driver throws install hint`, e.message.includes(hint));
  }
}

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe_extdb_'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const titanPath = path.join(tmpDir, 'test_titan.wal');

  // ── SQLite live ──
  const sql = await createDatabase({ type: 'sqlite', filePath: sqlitePath });
  await sql.put('items', { id: 1, name: 'A', room: 'r1' });
  await sql.put('items', { id: 2, name: 'B', room: 'r1' });
  await sql.put('items', { id: 3, name: 'C', room: 'r2' });

  check('sqlite get returns doc', (await sql.get('items', 1)).name === 'A');
  check('sqlite find returns 3', (await sql.find('items')).length === 3);
  check('sqlite query exact filter returns 2', (await sql.query('items', { room: 'r1' })).length === 2);
  check('sqlite query predicate works', (await sql.query('items', (d) => d.id > 1)).length === 2);

  const upd = await sql.update('items', 2, { name: 'B2' });
  check('sqlite update merges patch', upd.name === 'B2' && upd.room === 'r1');

  // Injection safety: hostile id is parameterized, table survives
  const evilId = "x'; DROP TABLE items;--";
  await sql.put('items', { id: evilId, name: 'Evil' });
  check('sqlite injection-id stored as data', (await sql.get('items', evilId)).name === 'Evil');
  check('sqlite table intact after injection attempt', (await sql.find('items')).length === 4);

  check('sqlite remove returns true', (await sql.remove('items', 3)) === true);
  check('sqlite get removed returns null', (await sql.get('items', 3)) === null);

  let badColThrew = false;
  try { await sql.put('bad;name', { id: 9 }); } catch (_) { badColThrew = true; }
  check('sqlite rejects unsafe collection name', badColThrew);

  await sql.close();

  // Persistence across reopen
  const sql2 = await createDatabase({ type: 'sqlite', filePath: sqlitePath });
  check('sqlite persistence: A survives reopen', (await sql2.get('items', 1)).name === 'A');
  check('sqlite persistence: B2 survives reopen', (await sql2.get('items', 2)).name === 'B2');
  check('sqlite persistence: removed id stays removed', (await sql2.get('items', 3)) === null);
  await sql2.close();

  // ── Titan backend through async factory ──
  const titan = await createDatabase({ type: 'titan', filePath: titanPath });
  await titan.put('items', { id: 1, name: 'T1' });
  check('titan-via-factory get works', (await titan.get('items', 1)).name === 'T1');
  check('titan-via-factory update works', (await titan.update('items', 1, { name: 'T2' })).name === 'T2');
  check('titan-via-factory remove works', (await titan.remove('items', 1)) === true);
  await titan.close();

  // ── Mongo / PG / MySQL missing-driver paths ──
  await expectInstallHint('mongodb', 'mongodb', 'npm install mongodb');
  await expectInstallHint('postgres', 'pg', 'npm install pg');
  await expectInstallHint('mysql', 'mysql2/promise', 'npm install mysql2');

  let unknownThrew = false;
  try { await createDatabase({ type: 'oracle' }); } catch (_) { unknownThrew = true; }
  check('unknown db type throws', unknownThrew);

  // Framework export wiring
  const DanpheWeb = require('../src/index');
  check('src/index exports createExternalDB', typeof DanpheWeb.createExternalDB === 'function');

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}

  if (failures === 0) {
    console.log('\n🎉 THIRD-PARTY DB ADAPTER TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} third-party DB check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ third-party DB test crashed:', e.message);
  process.exit(1);
});
