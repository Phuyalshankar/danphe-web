'use strict';
/**
 * test_multi_app_slices.js — Step 9D Multi-App Reusability Vertical-Slice Proof
 *
 * Mounts BOTH E-commerce and EV Instrument Cluster apps using the exact same
 * unmodified Danphe-Web, Danphe-Native-Pro (.dolp), and Dolphin-Server-v2 engines:
 *   1. Compiles both apps -> Web HTML (pipeline) + Native Android .dolp binary (TitanBundler)
 *   2. Boots dolphin_server_v2 with ecommerce-slice/slots.siso -> auth + RBAC + PUT/FIND catalog + buyer 403 on priv orders
 *   3. Boots dolphin_server_v2 with ev-cluster-slice/slots.siso -> telemetry/diagnostics SISO bus
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const { pipeline } = require('../src/index');
const TitanBundler = require('D:/danphe-native-pro/bundle/TitanBundler');

const V2_EXE = 'D:/dolphin-server-v2/build/dolphin_server_v2.exe';

function parseKv(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const p = t.split('|');
    if ((p[0] === 'K' || p[0] === 'N' || p[0] === 'L') && p.length >= 3) out[p[1]] = p.slice(2).join('|');
  }
  return out;
}

function httpReq(port, method, reqPath, body = '', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: reqPath,
      headers: { 'Content-Type': 'text/x-siso; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...headers }
    }, (res) => {
      const ch = [];
      res.on('data', (d) => ch.push(d));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(ch).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function bootV2(args) {
  const proc = spawn(V2_EXE, args);
  await new Promise((resolve, reject) => {
    let out = '';
    const t = setTimeout(() => reject(new Error('Timeout booting v2: ' + out)), 5000);
    proc.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.includes('[READY]')) { clearTimeout(t); resolve(); }
    });
    proc.stderr.on('data', (d) => { out += d.toString('utf8'); });
  });
  return proc;
}

async function run() {
  console.log('================================================================');
  console.log('  STEP 9D: MULTI-APP REUSABILITY PROOF (E-COMMERCE + EV COCKPIT)');
  console.log('================================================================');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe-multiapp-'));

  // 1. Compile E-commerce -> Web HTML & Native .dolp
  const ecomEntry = path.resolve(__dirname, '../examples/ecommerce-slice/app.jsx');
  const ecomWeb = pipeline.compileSharedJsx(ecomEntry, { seo: { title: 'Danphe Mart' } });
  assert(ecomWeb.html && ecomWeb.html.includes('data-entity="products"') && ecomWeb.html.includes('data-entity="orders"'));
  const ecomHtmlFile = path.join(tmpDir, 'ecom.html');
  fs.writeFileSync(ecomHtmlFile, ecomWeb.html, 'utf8');
  const ecomOutDir = path.join(tmpDir, 'ecom_dist');
  const ecomBuild = TitanBundler.bundle(ecomEntry, { outDir: ecomOutDir });
  const ecomDolp = path.join(ecomOutDir, 'app.dolp');
  assert(fs.existsSync(ecomDolp) && fs.statSync(ecomDolp).size > 200, 'ecom app.dolp must build cleanly');
  console.log(`[OK] 1. E-commerce slice compiled: Web HTML (${ecomWeb.html.length}B) + Native .dolp (${fs.statSync(ecomDolp).size}B, ${ecomBuild.componentCount} comps)`);

  // 2. Compile EV Cluster -> Web HTML & Native .dolp
  const evEntry = path.resolve(__dirname, '../examples/ev-cluster-slice/app.jsx');
  const evWeb = pipeline.compileSharedJsx(evEntry, { seo: { title: 'Danphe EV-100' } });
  assert(evWeb.html && evWeb.html.includes('data-entity="diag_codes"'));
  const evHtmlFile = path.join(tmpDir, 'ev.html');
  fs.writeFileSync(evHtmlFile, evWeb.html, 'utf8');
  const evOutDir = path.join(tmpDir, 'ev_dist');
  const evBuild = TitanBundler.bundle(evEntry, { outDir: evOutDir });
  const evDolp = path.join(evOutDir, 'app.dolp');
  assert(fs.existsSync(evDolp) && fs.statSync(evDolp).size > 200, 'ev app.dolp must build cleanly');
  console.log(`[OK] 2. EV Cluster slice compiled: Web HTML (${evWeb.html.length}B) + Native .dolp (${fs.statSync(evDolp).size}B, ${evBuild.componentCount} comps)`);

  // 3. Live mount E-commerce on Dolphin-Server v2
  const p1 = 18720;
  const ecomProc = await bootV2([
    '--tcp', String(p1 + 1000),
    '--http', String(p1),
    '--wal', path.join(tmpDir, 'ecom.wal'),
    '--slot-manifest', path.resolve(__dirname, '../examples/ecommerce-slice/slots.siso'),
    '--ui-html', ecomHtmlFile,
    '--seed-user', 'shop1:alice:ShopPass#83:merchant:operator',
    '--seed-user', 'shop1:bob:BuyerPass#83:buyer:viewer',
    '--dev'
  ]);
  try {
    const h = await httpReq(p1, 'GET', '/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(parseKv(h.text).slots, '3');
    assert.strictEqual(parseKv(h.text).slotCollisions, '0');

    const aLog = await httpReq(p1, 'POST', '/auth/login', 'K|tenant|shop1\nK|username|alice\nK|password|ShopPass#83\n');
    assert.strictEqual(aLog.status, 200);
    const aTok = parseKv(aLog.text).token;
    assert(parseKv(aLog.text).modules.includes('catalog:write'));

    const bLog = await httpReq(p1, 'POST', '/auth/login', 'K|tenant|shop1\nK|username|bob\nK|password|BuyerPass#83\n');
    assert.strictEqual(bLog.status, 200);
    const bTok = parseKv(bLog.text).token;

    // Merchant creates product, Buyer reads product, Buyer blocked from priv orders PUT (403)
    const putProd = await httpReq(p1, 'POST', '/siso', 'K|op|PUT\nK|entity|products\nK|f_sku|EV-CHARGER-7KW\nK|f_title|7kW AC Wallbox\nN|f_price|52000\n', { Authorization: `Bearer ${aTok}` });
    assert.strictEqual(putProd.status, 200);
    const findProd = await httpReq(p1, 'POST', '/siso', 'K|op|FIND\nK|entity|products\nK|cols|sku,title,price\n', { Authorization: `Bearer ${bTok}` });
    assert.strictEqual(findProd.status, 200);
    assert(findProd.text.includes('7kW AC Wallbox'), findProd.text);

    const buyerWriteOrd = await httpReq(p1, 'POST', '/siso', 'K|op|PUT\nK|entity|orders\nK|f_sku|EV-CHARGER-7KW\n', { Authorization: `Bearer ${bTok}` });
    assert.strictEqual(buyerWriteOrd.status, 403);
    const pageHtml = await httpReq(p1, 'GET', '/t/shop1/');
    assert.strictEqual(pageHtml.status, 200);
    assert(pageHtml.text.includes('Danphe Mart'));
    console.log('[OK] 3. Live E-commerce slice mounted on Dolphin-V2 (3 slots, 0 collisions, RBAC 403, PUT/FIND products, HTML served)');
  } finally {
    try { ecomProc.kill(); } catch (_) {}
  }

  // 4. Live mount EV Instrument Cluster on Dolphin-Server v2 (busId=1 slots!)
  const p2 = 18740;
  const evProc = await bootV2([
    '--tcp', String(p2 + 1000),
    '--http', String(p2),
    '--wal', path.join(tmpDir, 'ev.wal'),
    '--slot-manifest', path.resolve(__dirname, '../examples/ev-cluster-slice/slots.siso'),
    '--ui-html', evHtmlFile,
    '--seed-user', 'fleet1:eng1:EvPass#83:engineer:operator',
    '--seed-user', 'fleet1:drv1:DrvPass#83:driver:viewer',
    '--dev'
  ]);
  try {
    const h = await httpReq(p2, 'GET', '/health');
    assert.strictEqual(parseKv(h.text).slots, '2');
    assert.strictEqual(parseKv(h.text).slotCollisions, '0');
    const eLog = await httpReq(p2, 'POST', '/auth/login', 'K|tenant|fleet1\nK|username|eng1\nK|password|EvPass#83\n');
    const eTok = parseKv(eLog.text).token;
    const dLog = await httpReq(p2, 'POST', '/auth/login', 'K|tenant|fleet1\nK|username|drv1\nK|password|DrvPass#83\n');
    const dTok = parseKv(dLog.text).token;

    // busId=1 SISO PUT & FIND + driver blocked from priv diag_codes
    const putDtc = await httpReq(p2, 'POST', '/siso', 'N|busId|1\nK|op|PUT\nK|entity|diag_codes\nK|f_dtc|P0A80\nK|f_subsystem|HV-Battery\n', { Authorization: `Bearer ${eTok}` });
    assert.strictEqual(putDtc.status, 200);
    const findDtc = await httpReq(p2, 'POST', '/siso', 'N|busId|1\nK|op|FIND\nK|entity|diag_codes\nK|cols|dtc,subsystem\n', { Authorization: `Bearer ${eTok}` });
    assert.strictEqual(findDtc.status, 200);
    assert(findDtc.text.includes('P0A80') && findDtc.text.includes('HV-Battery'), findDtc.text);
    const drvWriteDtc = await httpReq(p2, 'POST', '/siso', 'N|busId|1\nK|op|PUT\nK|entity|diag_codes\nK|f_dtc|BAD\n', { Authorization: `Bearer ${dTok}` });
    assert.strictEqual(drvWriteDtc.status, 403);
    console.log('[OK] 4. Live EV Cluster slice mounted on Dolphin-V2 (busId=1 slots, 0 collisions, DTC PUT/FIND, RBAC 403)');
  } finally {
    try { evProc.kill(); } catch (_) {}
    await new Promise((r) => setTimeout(r, 150));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('\n✅ STEP 9D MULTI-APP REUSABILITY PROOF PASSED 100%!');
}

run().catch((err) => { console.error('❌ MULTI-APP PROOF FAILED:', err); process.exit(1); });
