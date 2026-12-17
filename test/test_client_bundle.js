'use strict';
/**
 * Client bundle contract tests (served HTML):
 *  - updateDOM exists with icon-swap section + textContent guards
 *  - SSE patch handler + reload handling present
 *  - History pushState/popstate URL sync present
 *  - SSR home render has no fallback banner and includes live icon attrs
 */
const http = require('http');
const path = require('path');
const { DevServer } = require('../src/runtime/DevServer');

const HTTP_PORT = 17100;
let failures = 0;

function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

function request(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: HTTP_PORT, path: urlPath, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForRealRender() {
  // Fresh-process first renders may be the fallback page; poll for real markers.
  for (let i = 0; i < 80; i++) {
    try {
      const r = await request('/');
      if (r.status === 200 && r.body.includes('data-icon-family') && r.body.includes('function updateDOM')) return r.body;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

(async () => {
  const srv = new DevServer({
    host: '127.0.0.1',
    port: 17101,
    httpPort: HTTP_PORT,
    watchDir: path.join(__dirname, '..')
  });
  await srv.start();
  const html = await waitForRealRender();
  check('real render arrives (not fallback)', !!html);
  if (html) {
    check('updateDOM present', html.includes('function updateDOM'));
    check('icon swap section present', html.includes("querySelectorAll('[data-icon-family]')"));
    check('textContent guards for icon elements present', html.includes("el.hasAttribute('data-icon-family')"));
    check('SSE EventSource present', html.includes("new EventSource('/sse')"));
    check('SSE patch handler present', html.includes("msg.type === 'patch'"));
    check('SSE reload handler present', html.includes("msg.type === 'reload'"));
    check('history pushState sync present', html.includes('pushState'));
    check('SSR home has no fallback banner', !html.includes('SSR render failed'));
    check('SSR home includes live battery icon attrs', html.includes('data-icon-family="battery"'));
    check('form input collector present', html.includes('function collectInputValues'));
    check('data-tx-val action value forwarding present', html.includes("getAttribute('data-tx-val')"));
    check('isRouteSlot guard present for :: actions', html.includes('var isRouteSlot'));
    check('isTabNamespace guard present for active highlight', html.includes('var isTabNamespace'));
    check('dynamic screenMap from app screens (no hardcoded telemetry)', !html.includes("'telemetry': '1'"));
    check('SSE nav::current sync present', html.includes("key === 'nav::current'"));
  }
  try { srv.stop(); } catch (_) {}
  await new Promise((r) => setTimeout(r, 200));
  if (failures === 0) {
    console.log('\n🎉 CLIENT BUNDLE TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} client bundle check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ client bundle test crashed:', e.message);
  process.exit(1);
});
