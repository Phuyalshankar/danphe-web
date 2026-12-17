'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('../src/index');

console.log('🧪 Testing SharedJsxCompiler + Generic Nested Routing + Bearer SchemaForm...');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe-shared-jsx-'));
const pagesDir = path.join(tmpDir, 'pages');
fs.mkdirSync(pagesDir, { recursive: true });

fs.writeFileSync(path.join(pagesDir, 'StudentsPage.jsx'), `
const route = reg('nav { home, students }');
const studentsTab = reg('studentsTab { directory, admit, classes }');

export default function StudentsPage() {
  return (
    <div rx={route} page="students" className="w-full flex-col">
      <div className="flex-row gap-2">
        <button tx={studentsTab} val="directory" className="btn"><span>Directory</span></button>
        <button tx={studentsTab} val="admit" className="btn"><span>Admit</span></button>
        <button tx={studentsTab} val="classes" className="btn"><span>Classes</span></button>
      </div>
      <div rx={studentsTab} page="directory"><span>Dir View</span></div>
      <div rx={studentsTab} page="admit">
        <schema-form action="post:/api/students" fields="full_name,grade" submit="Save" />
      </div>
      <div rx={studentsTab} page="classes"><span>Class View</span></div>
    </div>
  );
}
`, 'utf8');

fs.writeFileSync(path.join(tmpDir, 'app.jsx'), `
import StudentsPage from './pages/StudentsPage.jsx';
const route = reg('nav { home, students }');

export default function App() {
  return (
    <div className="w-full">
      <div rx={route} page="home"><span>Home View</span></div>
      <StudentsPage />
    </div>
  );
}
`, 'utf8');

try {
  const res = pipeline.compileSharedJsx(path.join(tmpDir, 'app.jsx'), {
    seo: { title: 'Shared Test App' }
  });

  assert(res.html.includes('Shared Test App'), 'Compiled HTML must carry title');
  assert(res.html.includes('data-route-reg="10"'), 'Main route must bind register 10');
  assert(res.html.includes(`data-route-reg="${0x0542}"`), 'Nested studentsTab must bind 0x0542 (1346)');
  assert(res.html.includes(`data-action="bus:write:${0x0542}:1"`), 'Symbolic val="admit" must emit bus:write:1346:1');
  assert(res.html.includes('page="1"'), 'Symbolic page="admit" must resolve to index 1');
  assert(!/page="\d+"\s+data-page="\d+"\s+page=/.test(res.html), 'No duplicate page attributes should leak');
  assert(res.html.includes("setProperty('display', 'none', 'important')"), 'Route hiding must override flex-col !important');
  assert(res.html.includes('[data-action]:not(form)'), 'Click router must not intercept <form> submit buttons');
  assert(res.html.includes('Dir View') && res.html.includes('Class View'), 'Imported page component must expand cleanly');
  assert(res.html.includes('data-panel-op="0x5D"') && res.html.includes('post:/api/students'), 'SchemaForm must render cleanly');
  assert(res.html.includes("querySelectorAll('[data-route-reg]')"), 'Client runtime must highlight arbitrary routeRegs');
  assert(res.html.includes("Authorization'] = 'Bearer '"), 'PanelWebWidgets must support Bearer token auth');
  assert(!res.html.includes('[object Object]'), 'Rendered HTML must never leak [object Object]');
  assert.deepStrictEqual(res.screens, ['home', 'students']);

  console.log('✅ SharedJsxCompiler + Generic Nested Routing + Bearer SchemaForm PASSED!');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
