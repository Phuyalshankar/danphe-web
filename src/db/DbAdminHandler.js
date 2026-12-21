'use strict';

const path = require('path');
const { getDbAdminHtml } = require('./dbAdminHtml');

function sendJson(res, status, obj) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 2 * 1024 * 1024) {
                reject(new Error('Payload too large'));
                req.destroy();
            }
        });
        req.on('end', () => {
            if (!raw.trim()) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch (e) {
                reject(new Error('Invalid JSON body'));
            }
        });
        req.on('error', reject);
    });
}

async function listAllCollections(store) {
    const out = {};
    const rawDb = store && (store.db || store);
    if (rawDb && rawDb.collections instanceof Map) {
        for (const colName of rawDb.collections.keys()) {
            out[colName] = await store.find(colName);
        }
        return out;
    }
    const defaults = ['items', 'contacts', 'users', 'devices'];
    for (const colName of defaults) {
        try {
            const docs = await store.find(colName);
            if (Array.isArray(docs) && docs.length > 0) out[colName] = docs;
        } catch (_) {}
    }
    return out;
}

/**
 * Handles /db UI and /api/db CRUD routes for TitanDB / ExternalDB.
 * Returns true if the request was handled, false otherwise.
 */
async function handleDbAdminRequest(req, res, url, devServer) {
    const cleanUrl = String(url || '').split('?')[0];
    if (cleanUrl !== '/db' && cleanUrl !== '/api/db' && !cleanUrl.startsWith('/api/db/')) {
        return false;
    }

    if (cleanUrl === '/db' && req.method === 'GET') {
        res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
        res.end(getDbAdminHtml());
        return true;
    }

    try {
        const store = await devServer._getFlipStore();
        const backend = String(process.env.DANPHE_FLIP_DB_TYPE || 'titan').toLowerCase();
        const filePath = (store && store.db && store.db.filePath)
            ? path.basename(store.db.filePath)
            : (backend === 'titan' ? 'titan_data.wal' : backend);

        // GET /api/db -> list all collections + docs
        if (cleanUrl === '/api/db' && req.method === 'GET') {
            const collections = await listAllCollections(store);
            sendJson(res, 200, { ok: true, backend, file: filePath, collections });
            return true;
        }

        const rest = cleanUrl.slice('/api/db/'.length);
        const parts = rest.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
        const col = parts[0] || '';
        const docId = parts[1] || '';

        if (!col) {
            sendJson(res, 400, { ok: false, error: 'Collection name is required' });
            return true;
        }

        // GET /api/db/:col
        if (req.method === 'GET' && !docId) {
            const docs = await store.find(col);
            sendJson(res, 200, { ok: true, collection: col, count: docs.length, docs });
            return true;
        }

        // POST /api/db/:col (create/upsert)
        if (req.method === 'POST' && !docId) {
            const body = await readJsonBody(req);
            const saved = await store.put(col, body);
            const docs = await store.find(col);
            devServer._flipSeed = devServer._flipSeed || {};
            devServer._flipSeed[col] = docs;
            if (typeof devServer._pushSse === 'function') {
                devServer._pushSse(JSON.stringify({ type: 'patch', key: col, value: docs }));
            }
            sendJson(res, 201, { ok: true, collection: col, doc: saved, count: docs.length });
            return true;
        }

        // PUT /api/db/:col/:id (update)
        if ((req.method === 'PUT' || req.method === 'PATCH') && docId) {
            const body = await readJsonBody(req);
            body._id = docId;
            const saved = await store.put(col, body);
            const docs = await store.find(col);
            devServer._flipSeed = devServer._flipSeed || {};
            devServer._flipSeed[col] = docs;
            if (typeof devServer._pushSse === 'function') {
                devServer._pushSse(JSON.stringify({ type: 'patch', key: col, value: docs }));
            }
            sendJson(res, 200, { ok: true, collection: col, doc: saved, count: docs.length });
            return true;
        }

        // DELETE /api/db/:col/:id (delete)
        if (req.method === 'DELETE' && docId) {
            await store.remove(col, docId);
            const docs = await store.find(col);
            devServer._flipSeed = devServer._flipSeed || {};
            devServer._flipSeed[col] = docs;
            if (typeof devServer._pushSse === 'function') {
                devServer._pushSse(JSON.stringify({ type: 'patch', key: col, value: docs }));
            }
            sendJson(res, 200, { ok: true, collection: col, deletedId: docId, count: docs.length });
            return true;
        }

        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return true;
    } catch (e) {
        sendJson(res, 500, { ok: false, error: e.message || String(e) });
        return true;
    }
}

module.exports = { handleDbAdminRequest };
