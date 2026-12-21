'use strict';

function getDbAdminHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TitanDB Admin | Collections & CRUD</title>
  <style>
    :root { --bg: #0b1120; --panel: #111827; --card: #1e293b; --border: #334155; --text: #f8fafc; --muted: #94a3b8; --accent: #38bdf8; --ok: #10b981; --danger: #ef4444; --warn: #f59e0b; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: var(--bg); color: var(--text); min-height: 100vh; display: flex; flex-direction: column; }
    header { background: var(--panel); border-bottom: 1px solid var(--border); padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    header h1 { font-size: 1.15rem; font-weight: 800; color: var(--accent); }
    header .meta { font-size: 0.8rem; color: var(--muted); }
    .nav { display: flex; gap: 8px; }
    .layout { flex: 1; display: grid; grid-template-columns: 240px 1fr; min-height: 0; }
    @media (max-width: 720px) { .layout { grid-template-columns: 1fr; } }
    aside { background: var(--panel); border-right: 1px solid var(--border); padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .col-item { padding: 9px 12px; border-radius: 10px; border: 1px solid transparent; cursor: pointer; display: flex; justify-content: space-between; align-items: center; font-size: 0.9rem; background: transparent; color: var(--text); width: 100%; text-align: left; }
    .col-item:hover { background: rgba(56, 189, 248, 0.08); }
    .col-item.active { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); font-weight: 700; }
    .badge { font-size: 0.72rem; padding: 2px 7px; border-radius: 999px; background: var(--card); color: var(--accent); border: 1px solid var(--border); }
    main { padding: 18px; display: flex; flex-direction: column; gap: 14px; overflow: auto; }
    .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .btn { border: none; border-radius: 8px; padding: 8px 13px; font-size: 0.82rem; font-weight: 700; cursor: pointer; color: #fff; background: var(--card); border: 1px solid var(--border); text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
    .btn:hover { filter: brightness(1.12); }
    .btn-ok { background: var(--ok); border-color: var(--ok); }
    .btn-blue { background: #2563eb; border-color: #2563eb; }
    .btn-del { background: var(--danger); border-color: var(--danger); }
    .btn-sm { padding: 5px 9px; font-size: 0.76rem; }
    input, textarea { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 0.85rem; }
    textarea { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; min-height: 110px; resize: vertical; }
    .new-col { display: flex; gap: 6px; }
    .table-wrap { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    th, td { padding: 10px 12px; border-bottom: 1px solid rgba(51, 65, 85, 0.55); text-align: left; vertical-align: top; }
    th { color: var(--muted); font-weight: 700; font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em; background: rgba(30, 41, 59, 0.65); }
    tr:last-child td { border-bottom: none; }
    .empty { padding: 28px; text-align: center; color: var(--muted); font-size: 0.9rem; }
    .modal-bg { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.68); display: none; align-items: center; justify-content: center; padding: 16px; z-index: 50; }
    .modal-bg.open { display: flex; }
    .modal { width: 100%; max-width: 520px; background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
    .modal h3 { font-size: 1rem; color: var(--accent); }
    .row-actions { display: flex; gap: 6px; white-space: nowrap; }
    .status { font-size: 0.8rem; color: var(--ok); min-height: 1.1em; }
    .status.err { color: var(--danger); }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>TitanDB Admin</h1>
      <div class="meta" id="db-meta">Loading...</div>
    </div>
    <div class="nav">
      <a href="/" class="btn btn-sm">Live App</a>
      <a href="/dashboard" class="btn btn-sm">Dashboard</a>
      <button type="button" class="btn btn-sm btn-blue" onclick="loadAll()">Refresh</button>
    </div>
  </header>
  <div class="layout">
    <aside>
      <div style="font-size:0.75rem;color:var(--muted);font-weight:700;text-transform:uppercase;">Collections</div>
      <div id="col-list"></div>
      <div class="new-col">
        <input id="new-col-name" placeholder="new collection..." />
        <button type="button" class="btn btn-sm btn-ok" onclick="createCollection()">+</button>
      </div>
    </aside>
    <main>
      <div class="toolbar">
        <div>
          <h2 id="active-col-title" style="font-size:1.1rem;">Select a collection</h2>
          <div class="status" id="status-msg"></div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="btn btn-sm" id="btn-view-mode" onclick="toggleViewMode()">JSON View</button>
          <button type="button" class="btn btn-ok" id="btn-add" onclick="openEditor(null)">+ Add Record</button>
        </div>
      </div>
      <div class="table-wrap" id="docs-wrap"><div class="empty">Loading collections...</div></div>
    </main>
  </div>

  <div class="modal-bg" id="editor-bg">
    <div class="modal">
      <h3 id="editor-title">Add Record</h3>
      <div>
        <label style="font-size:0.76rem;color:var(--muted);">Document ID (optional on add)</label>
        <input id="editor-id" placeholder="auto-generated if blank" />
      </div>
      <div>
        <label style="font-size:0.76rem;color:var(--muted);">JSON Fields</label>
        <textarea id="editor-json" spellcheck="false"></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn" onclick="closeEditor()">Cancel</button>
        <button type="button" class="btn btn-ok" onclick="saveDoc()">Save</button>
      </div>
    </div>
  </div>

  <script>
    let dbState = { collections: {} };
    let activeCol = '';
    let editingId = null;
    let viewMode = 'table';

    function toggleViewMode() {
      viewMode = (viewMode === 'table') ? 'json' : 'table';
      const btn = document.getElementById('btn-view-mode');
      if (btn) btn.textContent = (viewMode === 'table') ? 'JSON View' : 'Table View';
      renderTable();
    }

    function setStatus(msg, isErr) {
      const el = document.getElementById('status-msg');
      el.textContent = msg || '';
      el.className = 'status' + (isErr ? ' err' : '');
    }

    function esc(s) {
      return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    async function loadAll() {
      try {
        const r = await fetch('/api/db', { cache: 'no-store' });
        const data = await r.json();
        if (!data.ok) throw new Error(data.error || 'Failed to load DB');
        dbState = data;
        const names = Object.keys(data.collections || {});
        document.getElementById('db-meta').textContent = (data.backend || 'titan').toUpperCase() + ' • ' + (data.file || '') + ' • ' + names.length + ' collection(s)';
        if (!activeCol && names.length) activeCol = names[0];
        if (activeCol && !data.collections[activeCol]) data.collections[activeCol] = [];
        renderSidebar();
        renderTable();
      } catch (e) {
        setStatus(e.message, true);
      }
    }

    function renderSidebar() {
      const wrap = document.getElementById('col-list');
      const names = Object.keys(dbState.collections || {}).sort();
      if (!names.length) {
        wrap.innerHTML = '<div style="font-size:0.8rem;color:var(--muted);">No collections yet</div>';
        return;
      }
      wrap.innerHTML = names.map(function(name) {
        const cnt = (dbState.collections[name] || []).length;
        return '<button type="button" class="col-item ' + (name === activeCol ? 'active' : '') + '" data-col="' + esc(name) + '" onclick="selectCol(this.dataset.col)"><span>' + esc(name) + '</span><span class="badge">' + cnt + '</span></button>';
      }).join('');
    }

    function selectCol(name) {
      activeCol = name;
      setStatus('');
      renderSidebar();
      renderTable();
    }

    function createCollection() {
      const inp = document.getElementById('new-col-name');
      const name = inp.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!name) return;
      if (!dbState.collections[name]) dbState.collections[name] = [];
      inp.value = '';
      selectCol(name);
      openEditor(null);
    }

    function renderTable() {
      const title = document.getElementById('active-col-title');
      const wrap = document.getElementById('docs-wrap');
      if (!activeCol) {
        title.textContent = 'Select or create a collection';
        wrap.innerHTML = '<div class="empty">No collection selected</div>';
        return;
      }
      const docs = dbState.collections[activeCol] || [];
      title.textContent = activeCol + ' (' + docs.length + ')';
      if (!docs.length) {
        wrap.innerHTML = '<div class="empty">Collection "' + esc(activeCol) + '" is empty. Click "+ Add Record".</div>';
        return;
      }
      if (viewMode === 'json') {
        wrap.innerHTML = '<pre style="padding:14px;font-size:0.8rem;line-height:1.45;color:#e2e8f0;overflow:auto;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;">' + esc(JSON.stringify(docs, null, 2)) + '</pre>';
        return;
      }
      const keySet = new Set(['_id']);
      docs.forEach(function(d) {
        Object.keys(d || {}).forEach(function(k) {
          if (k !== '_col' && k !== 'createdAt' && k !== '_updatedAt') keySet.add(k);
        });
      });
      const keys = Array.from(keySet);
      let html = '<table><thead><tr>' + keys.map(function(k) { return '<th>' + esc(k) + '</th>'; }).join('') + '<th>Actions</th></tr></thead><tbody>';
      docs.forEach(function(d, idx) {
        html += '<tr>' + keys.map(function(k) {
          const val = d[k];
          return '<td>' + esc(typeof val === 'object' && val !== null ? JSON.stringify(val) : val) + '</td>';
        }).join('') + '<td><div class="row-actions">' +
          '<button type="button" class="btn btn-sm btn-blue" onclick="openEditor(' + idx + ')">Edit</button>' +
          '<button type="button" class="btn btn-sm btn-del" data-id="' + esc(String(d._id || '')) + '" onclick="deleteDoc(this.dataset.id)">Delete</button>' +
          '</div></td></tr>';
      });
      html += '</tbody></table>';
      wrap.innerHTML = html;
    }

    function openEditor(idx) {
      if (!activeCol) { setStatus('Create or select a collection first.', true); return; }
      const docs = dbState.collections[activeCol] || [];
      const doc = (idx !== null && idx !== undefined) ? docs[idx] : null;
      editingId = doc ? String(doc._id || '') : null;
      document.getElementById('editor-title').textContent = doc ? ('Edit ' + activeCol + ' / ' + editingId) : ('Add to ' + activeCol);
      const idEl = document.getElementById('editor-id');
      idEl.value = editingId || '';
      idEl.disabled = Boolean(doc);
      const copy = doc ? Object.assign({}, doc) : { slot_1: '', slot_2: '', slot_4: '' };
      delete copy._id; delete copy._col; delete copy.createdAt; delete copy._updatedAt;
      document.getElementById('editor-json').value = JSON.stringify(copy, null, 2);
      document.getElementById('editor-bg').classList.add('open');
    }

    function closeEditor() {
      document.getElementById('editor-bg').classList.remove('open');
    }

    async function saveDoc() {
      let payload;
      try {
        payload = JSON.parse(document.getElementById('editor-json').value || '{}');
      } catch (e) {
        setStatus('Invalid JSON: ' + e.message, true);
        return;
      }
      const idVal = document.getElementById('editor-id').value.trim();
      const method = editingId ? 'PUT' : 'POST';
      const url = editingId
        ? ('/api/db/' + encodeURIComponent(activeCol) + '/' + encodeURIComponent(editingId))
        : ('/api/db/' + encodeURIComponent(activeCol));
      if (!editingId && idVal) payload._id = idVal;
      try {
        const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await r.json();
        if (!data.ok) throw new Error(data.error || 'Save failed');
        closeEditor();
        setStatus((editingId ? 'Updated ' : 'Added ') + 'record in "' + activeCol + '".', false);
        await loadAll();
      } catch (e) {
        setStatus(e.message, true);
      }
    }

    async function deleteDoc(id) {
      if (!id || !confirm('Delete "' + id + '" from ' + activeCol + '?')) return;
      try {
        const r = await fetch('/api/db/' + encodeURIComponent(activeCol) + '/' + encodeURIComponent(id), { method: 'DELETE' });
        const data = await r.json();
        if (!data.ok) throw new Error(data.error || 'Delete failed');
        setStatus('Deleted "' + id + '" from "' + activeCol + '".', false);
        await loadAll();
      } catch (e) {
        setStatus(e.message, true);
      }
    }

    loadAll();
  </script>
</body>
</html>`;
}

module.exports = { getDbAdminHtml };
