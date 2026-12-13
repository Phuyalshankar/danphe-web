'use strict';
/**
 * Value-bucket icon tests:
 *  - SSR: <icon name="battery" rx="battery"> renders initial bucket (battery_100)
 *         with data-icon-family/data-icon-key/data-icon-paths live attrs.
 *  - Live: POST /action setbattery=30 broadcasts SSE patch {key:'battery', value:30}
 *          (the same patch path app.logic tx() uses to drive client updateDOM).
 * Run with --serve to keep the test server alive for browser verification.
 */
const http = require('http');
const path = require('path');
const { DevServer } = require('../src/runtime/DevServer');

const HTTP_PORT = 17090;
const TCP_PORT = 17091;
let failures = 0;

function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

function request(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: '127.0.0.1', port: HTTP_PORT, path: urlPath, method,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function waitForServer() {
  // First renders in a fresh process may return the fallback page while the
  // JSX pipeline warms up; wait until the real app (with live icon attrs) renders.
  for (let i = 0; i < 80; i++) {
    try {
      const r = await request('GET', '/');
      if (r.status === 200 && r.body.includes('data-icon-family="battery"')) return r.body;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  try {
    const r = await request('GET', '/');
    if (r.status === 200) return r.body;
  } catch (_) {}
  return null;
}

(async () => {
  const byName = {};
  Object.values(require('../runtime/android/danphe_icons.json')).forEach((v) => { byName[v.name] = v.path; });

  const srv = new DevServer({
    host: '127.0.0.1',
    port: TCP_PORT,
    httpPort: HTTP_PORT,
    watchDir: path.join(__dirname, '..')
  });
  srv.attachApp((action, value) => {
    if (action === 'setbattery') {
      srv._pushSse(JSON.stringify({ type: 'patch', key: 'battery', value: Number(value) }));
    }
  });
  await srv.start();

  const html = await waitForServer();
  check('server up and renders /', !!html);
  check('SSR battery icon has live attrs', !!html && html.includes('data-icon-family="battery"') && html.includes('data-icon-key="battery"'));
  check('SSR initial bucket is battery_100', !!html && html.includes(byName.battery_100));
  check('SSR embeds level paths (battery_25 present)', !!html && html.includes('battery_25'));

  // SSE client: expect patch broadcast after POST /action
  const patchPromise = new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: HTTP_PORT, path: '/sse' }, (res) => {
      let buf = '';
      const timer = setTimeout(() => resolve(null), 4000);
      res.on('data', (c) => {
        buf += c.toString('utf8');
        const idx = buf.indexOf('"key":"battery"');
        if (idx >= 0) { clearTimeout(timer); resolve(buf.slice(Math.max(0, idx - 40), idx + 80)); }
      });
      res.on('error', () => { clearTimeout(timer); resolve(null); });
    });
    req.on('error', () => resolve(null));
  });

  await new Promise((r) => setTimeout(r, 300));
  const post = await request('POST', '/action', { action: 'setbattery', value: '30' });
  check('POST /action setbattery accepted', post.status === 200);
  const patch = await patchPromise;
  check('SSE patch broadcast for battery=30', !!patch && patch.includes('"value":30'));

  // Int icon ids: name={5} and name="5" resolve by Danphe icon id; unknown id renders empty (no broken FA glyph)
  const Engine = require('../src/web/DolphinWebEngine');
  const byId = {};
  Object.values(require('../runtime/android/danphe_icons.json')).forEach((v) => { byId[v.id] = v.path; });
  const hInt = Engine.renderToWebHTML({ tag: 'icon', props: { name: 5, size: 16 } }, {}, {});
  check('int name={5} renders icon id 5', hInt.includes(byId[5]));
  const hIntStr = Engine.renderToWebHTML({ tag: 'icon', props: { name: '5', size: 16 } }, {}, {});
  check('string name="5" renders icon id 5', hIntStr.includes(byId[5]));
  const hMiss = Engine.renderToWebHTML({ tag: 'icon', props: { name: 9999, size: 16 } }, {}, {});
  check('unknown int id renders empty sized span (no broken FA glyph)', !hMiss.includes('fa-9999') && hMiss.includes('width:16px;height:16px'));

  if (process.argv.includes('--serve')) {
    console.log('READY_SERVING http://127.0.0.1:' + HTTP_PORT + '/');
    setInterval(() => {}, 1000);
    return;
  }

  try { srv.stop(); } catch (_) {}
  await new Promise((r) => setTimeout(r, 200));
  if (failures === 0) {
    console.log('\n🎉 ICON VALUE BUCKET TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} icon bucket check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ icon bucket test crashed:', e.message);
  process.exit(1);
});
