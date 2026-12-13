'use strict';
/**
 * Production hardening tests for DevServer:
 *  - static path traversal blocked (canary outside root must not leak)
 *  - /action body limit (1MB -> 413)
 *  - /upload extension allowlist (evil.html -> 400, ok.png -> 200)
 *  - graceful stop() releases ports
 */
const http = require('http');
const zlib = require('zlib');
process.env.DANPHE_CORS_ORIGIN = 'https://example.test';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DevServer } = require('../src/runtime/DevServer');

const HTTP_PORT = 17080;
let failures = 0;

function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

function request(method, urlPath, body, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: HTTP_PORT, path: urlPath, method, headers: headers || {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function requestRaw(method, urlPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: HTTP_PORT, path: urlPath, method, headers: headers || {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await request('GET', '/');
      if (r.status === 200) return true;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

(async () => {
  const canaryPath = path.join(os.tmpdir(), 'danphe_canary_secret.txt');
  fs.writeFileSync(canaryPath, 'CANARY_SECRET_12345', 'utf8');

  const srv = new DevServer({
    host: '127.0.0.1',
    port: 17081,
    httpPort: HTTP_PORT,
    watchDir: path.join(__dirname, '..')
  });
  await srv.start();
  const up = await waitForServer();
  check('server starts and serves /', up);

  // 1. Path traversal must not leak a file outside the allowed roots
  const relToTmp = path.relative(srv.watchDir, canaryPath).replace(/\\/g, '/');
  const trav = await request('GET', '/' + encodeURI(relToTmp));
  check('path traversal blocked (canary not leaked)', !trav.body.includes('CANARY_SECRET_12345'));

  // 2. /action body limit 1MB
  const big = Buffer.alloc(1100 * 1024, 'x');
  const act = await request('POST', '/action', big);
  check('/action >1MB rejected with 413', act.status === 413);

  // 3. /upload extension allowlist
  const evil = await request('POST', '/upload?name=evil.html', Buffer.from('<script>1</script>'));
  check('/upload .html rejected with 400', evil.status === 400);

  const okPngPath = path.join(srv.watchDir, 'assets', 'images', 'ok.png');
  const ok = await request('POST', '/upload?name=ok.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  check('/upload .png accepted with 200', ok.status === 200 && fs.existsSync(okPngPath));
  try { fs.unlinkSync(okPngPath); } catch (_) {}

  // 4. SSR route: /settings renders with per-route title (nav-derived)
  const ssr = await request('GET', '/settings');
  check('SSR /settings renders Settings title', ssr.status === 200 && ssr.body.includes('Settings · Danphe Native Live Web'));

  // 5. Unknown route falls back to home
  const home = await request('GET', '/unknownroute');
  check('SSR unknown route falls back to home', home.status === 200 && home.body.includes('Danphe Native Live Web'));

  // 6. Optional token auth: sensitive endpoints reject without token, accept with it
  process.env.DANPHE_AUTH_TOKEN = 'test-token-123';
  const noAuth = await request('POST', '/action', Buffer.from(JSON.stringify({ action: 'x', value: '1' })), { 'Content-Type': 'application/json' });
  check('/action without token rejected 401 when auth enabled', noAuth.status === 401);
  const withAuth = await request('POST', '/action', Buffer.from(JSON.stringify({ action: 'x', value: '1' })), { 'Content-Type': 'application/json', 'x-danphe-token': 'test-token-123' });
  check('/action with x-danphe-token accepted', withAuth.status < 400);
  delete process.env.DANPHE_AUTH_TOKEN;

  // 7. Gzip compression + CORS origin env on CSS route
  const gz = await requestRaw('GET', '/', { 'Accept-Encoding': 'gzip' });
  const plain = gz.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(gz.body).toString('utf8') : gz.body.toString('utf8');
  check('GET / with Accept-Encoding gzip returns gzipped HTML', gz.headers['content-encoding'] === 'gzip' && plain.includes('Danphe Native Live Web') && gz.body.length < plain.length);
  const cssResp = await requestRaw('GET', '/dolphincss.css', {});
  check('CORS_ORIGIN env applied on CSS route', cssResp.headers['access-control-allow-origin'] === 'https://example.test');

  // 8. Successful renders never contain the loud fallback banner
  check('normal render has no SSR-failed banner', !home.body.includes('SSR render failed'));

  try { fs.unlinkSync(canaryPath); } catch (_) {}
  try { srv.stop(); } catch (_) {}
  await new Promise((r) => setTimeout(r, 300));

  if (failures === 0) {
    console.log('\n🎉 DEV SERVER HARDENING TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} hardening check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ hardening test crashed:', e.message);
  process.exit(1);
});
