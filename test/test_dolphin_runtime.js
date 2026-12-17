'use strict';
/**
 * test_dolphin_runtime.js — Framework-level test for generic DolphinRuntime preset
 * Verifies ANY app (e.g. Queue / Telecom) gets JWT Cookie Auth, RBAC,
 * TimeSeriesHistorian, BuiltinAuth fallback, and DevServer tcpAllowlist automatically.
 */
const assert = require('assert');
const crypto = require('crypto');
const http   = require('http');
const net    = require('net');
const path   = require('path');
const { DevServer } = require('../src/runtime/DevServer');
const { attachDolphinRuntime, createAppStore } = require('../src/runtime/DolphinRuntime');

function reqHttp(port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c.toString(); });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

function hashScrypt(pass) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pass, salt, 64).toString('hex');
}

(async () => {
  const store = await createAppStore({ type: 'memory' });
  await store.put('users', { id: 'u_view', username: 'clerk1', role: 'viewer', tenantId: 'queue_1', passHash: hashScrypt('clerkpass') });
  await store.put('users', { id: 'u_eng', username: 'admin1', role: 'engineer', tenantId: 'queue_1', passHash: hashScrypt('adminpass') });

  const srv = new DevServer({
    host: '127.0.0.1',
    port: 17381,
    httpPort: 17380,
    watchDir: path.join(__dirname, '..'),
    production: true,
    tcpAllowlist: ['127.0.0.1'],
  });

  const calls = [];
  const runtime = await attachDolphinRuntime(srv, {
    store,
    appId: 'queue_1',
    useCppEngine: false, // Test framework standalone mode!
    jwtSecret: 'framework-test-secret-key-min-32-chars!!',
    publicActions: ['auth::login', 'auth::logout'],
    readOnlyActions: ['queue::status'],
    controlActions: ['queue::nextToken'],
    appLogic: {
      'auth::login': ({ tx, user }) => tx('auth::status', 'OK:' + (user ? user.username : '')),
      'queue::status': ({ tx }) => { calls.push('status'); tx('queue::num', '42'); },
      'queue::nextToken': ({ tx, value }) => { calls.push('next:' + value); tx('queue::num', String(value)); },
    },
  });

  await srv.start();
  try {
    // 1) Unauthenticated queue action -> 401
    const rUnauth = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json' },
      body: { action: 'queue::nextToken', value: 43 },
    });
    assert.strictEqual(rUnauth.status, 401, 'Standalone DolphinRuntime blocks unauthenticated /action');

    // 2) Viewer login -> cookie issued -> queue::status 200, queue::nextToken 403
    const rViewerLogin = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json' },
      body: { action: 'auth::login', values: { loginUser: 'clerk1', loginPass: 'clerkpass' } },
    });
    assert.strictEqual(rViewerLogin.status, 200);
    const vCookie = String(Array.isArray(rViewerLogin.headers['set-cookie']) ? rViewerLogin.headers['set-cookie'][0] : (rViewerLogin.headers['set-cookie'] || '')).split(';')[0];
    assert(vCookie.startsWith('dolphin_jwt='), 'Standalone BuiltinAuthProvider sets dolphin_jwt cookie');

    const rRead = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json', Cookie: vCookie },
      body: { action: 'queue::status' },
    });
    assert.strictEqual(rRead.status, 200, 'Viewer allowed readOnlyAction');

    const rWriteDeny = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json', Cookie: vCookie },
      body: { action: 'queue::nextToken', value: 44 },
    });
    assert.strictEqual(rWriteDeny.status, 403, 'Viewer blocked on controlAction (403)');

    // 3) Engineer login -> queue::nextToken 200
    const rEngLogin = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json' },
      body: { action: 'auth::login', values: { loginUser: 'admin1', loginPass: 'adminpass' } },
    });
    const eCookie = String(Array.isArray(rEngLogin.headers['set-cookie']) ? rEngLogin.headers['set-cookie'][0] : rEngLogin.headers['set-cookie']).split(';')[0];
    const rWriteOk = await reqHttp(17380, 'POST', '/action', {
      headers: { 'Content-Type': 'application/json', Cookie: eCookie },
      body: { action: 'queue::nextToken', value: 45 },
    });
    assert.strictEqual(rWriteOk.status, 200, 'Engineer allowed controlAction');
    await new Promise((r) => setTimeout(r, 40));
    assert(calls.includes('next:45'), 'App handler executed with authenticated engineer');

    // 4) Historian record & summarize
    await runtime.recordTelemetry({ kw: 100 }, { force: true });
    await runtime.recordTelemetry({ kw: 200 }, { force: true });
    const sum = await runtime.summarizeTelemetry('daily', 'kw');
    assert.strictEqual(sum.count, 2);
    assert.strictEqual(sum.avg, 150);
    assert.strictEqual(sum.peak, 200);

    // 5) TCP allowlist permits 127.0.0.1
    await new Promise((resolve, reject) => {
      const s = net.createConnection({ host: '127.0.0.1', port: 17381 }, () => { s.destroy(); resolve(); });
      s.on('error', reject);
    });
    console.log('✅ GENERIC DOLPHIN RUNTIME FRAMEWORK TEST ALL PASS');
  } finally {
    await runtime.close();
    srv.stop();
    await store.close();
  }
})().catch((e) => {
  console.error('❌ FRAMEWORK TEST FAILED:', e);
  process.exit(1);
});
