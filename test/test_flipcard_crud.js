'use strict';
/**
 * FlipCard CRUD end-to-end (server delegation + engine markup):
 *  - SSR renders 3D flip structure (titan-flipcard-inner + front/back faces)
 *  - POST target:add -> TitanDB doc created, SSE patch broadcasts collection
 *  - SSR seeding: later GET / state JSON contains the doc (slot_1)
 *  - POST target:save -> doc updated via values passthrough, patch broadcast
 *  - POST target:delete -> doc removed, patch broadcast empty
 * Uses an isolated temp watchDir so the repo's titan_data.wal is untouched.
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { DevServer } = require('../src/runtime/DevServer');

const HTTP_PORT = 17130;
let failures = 0;

function check(name, cond) {
  if (cond) console.log(`✅ PASS: ${name}`);
  else { console.log(`❌ FAIL: ${name}`); failures++; }
}

function request(method, urlPath, bodyObj) {
  return new Promise((resolve, reject) => {
    const data = bodyObj ? JSON.stringify(bodyObj) : null;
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

function connectSse() {
  const waiters = [];
  let buffer = '';
  const req = http.get({ host: '127.0.0.1', port: HTTP_PORT, path: '/sse' }, (res) => {
    res.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const line = frame.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        let msg = null;
        try { msg = JSON.parse(line.slice(6)); } catch (_) {}
        if (!msg) continue;
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].pred(msg)) {
            const w = waiters.splice(i, 1)[0];
            clearTimeout(w.timer);
            w.resolve(msg);
          }
        }
      }
    });
  });
  req.on('error', () => {});
  return {
    waitPatch(pred, timeoutMs) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), timeoutMs || 6000);
        waiters.push({ pred, resolve, timer });
      });
    },
    close() { try { req.destroy(); } catch (_) {} }
  };
}

async function waitForRender() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await request('GET', '/');
      if (r.status === 200 && r.body.includes('titan-flipcard-inner')) return r.body;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe_flip_'));
  fs.writeFileSync(path.join(tmpDir, 'app.jsx'), `
export default function App() {
  return (
    <div className="w-full flex flex-col">
      <div collection="items" className="space-y-3">
        <flip-card className="w-full card outlined p-4">
          <div target="mirror" className="flex flex-col gap-1">
            <span slot="1">Item</span>
            <span slot="2"></span>
            <button target="flip">Edit</button>
          </div>
          <div target="editable" className="flex flex-col gap-2">
            <input slot="1" name="slot_1" />
            <input slot="2" name="slot_2" />
            <button target="save">Save</button>
            <button target="flip">Cancel</button>
            <button target="delete">Delete</button>
          </div>
        </flip-card>
      </div>
      <button target="add" data-col="items">Add</button>
    </div>
  );
}
`, 'utf8');

  // Exercise the external-backend path: flip delegation over SQLite (built-in driver)
  process.env.DANPHE_FLIP_DB_TYPE = 'sqlite';
  process.env.DANPHE_FLIP_DB_FILE = path.join(tmpDir, 'flip.sqlite');
  const srv = new DevServer({ host: '127.0.0.1', port: 17131, httpPort: HTTP_PORT, watchDir: tmpDir });
  await srv.start();

  const html = await waitForRender();
  check('SSR renders 3D flip structure', !!html && html.includes('titan-flipcard-inner') && html.includes('flip-face-front') && html.includes('flip-face-back') && html.includes('flip3d'));

  const sse = connectSse();
  await new Promise((r) => setTimeout(r, 400));

  const addPatchPromise = sse.waitPatch((m) => m.type === 'patch' && m.key === 'items' && Array.isArray(m.value) && m.value.some((d) => d.slot_1 === 'Keyboard'));
  const addRes = await request('POST', '/action', { action: 'target:add:items:', value: '', values: { slot_1: 'Keyboard', slot_2: 'gear' } });
  check('POST target:add accepted', addRes.status < 400);
  const addPatch = await addPatchPromise;
  check('SSE patch after add contains Keyboard doc', !!addPatch);
  const addedId = addPatch && addPatch.value.find((d) => d.slot_1 === 'Keyboard');
  check('added doc has generated id', !!(addedId && addedId._id));

  const seeded = await request('GET', '/');
  check('SSR seeding includes added doc in state JSON', seeded.body.includes('Keyboard'));

  if (addedId) {
    const savePatchPromise = sse.waitPatch((m) => m.type === 'patch' && m.key === 'items' && Array.isArray(m.value) && m.value.some((d) => d.slot_1 === 'Keyboard Pro'));
    const saveRes = await request('POST', '/action', { action: `target:save:items:${addedId._id}`, value: String(addedId._id), values: { slot_1: 'Keyboard Pro', slot_2: 'gear2' } });
    check('POST target:save accepted', saveRes.status < 400);
    const savePatch = await savePatchPromise;
    check('SSE patch after save contains updated doc', !!savePatch);

    const delPatchPromise = sse.waitPatch((m) => m.type === 'patch' && m.key === 'items' && Array.isArray(m.value) && !m.value.some((d) => String(d._id) === String(addedId._id)));
    const delRes = await request('POST', '/action', { action: `target:delete:items:${addedId._id}`, value: String(addedId._id) });
    check('POST target:delete accepted', delRes.status < 400);
    const delPatch = await delPatchPromise;
    check('SSE patch after delete no longer contains doc', !!delPatch);
  } else {
    check('save/delete flow reached (added id present)', false);
  }

  sse.close();
  try { srv.stop(); } catch (_) {}
  await new Promise((r) => setTimeout(r, 300));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}

  if (failures === 0) {
    console.log('\n🎉 FLIP CRUD TEST PASSED 100%!');
    process.exit(0);
  }
  console.log(`\n❌ ${failures} flip CRUD check(s) FAILED`);
  process.exit(1);
})().catch((e) => {
  console.error('❌ flip CRUD test crashed:', e && e.stack ? e.stack : e);
  process.exit(1);
});
