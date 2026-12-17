'use strict';

/**
 * ExternalDB — optional third-party database adapters for Danphe-Web.
 * ═══════════════════════════════════════════════════════════════════════════
 * Unified ASYNC document API over external DB engines:
 *   createDatabase({ type: 'sqlite' | 'mongodb' | 'postgres' | 'mysql' | 'titan', ... })
 *   store.put(collection, doc)    -> stored doc (auto id if missing)
 *   store.get(collection, id)     -> doc | null
 *   store.find(collection)        -> doc[]
 *   store.query(collection, filter|fn)
 *   store.update(collection, id, patch)
 *   store.remove(collection, id)  -> boolean
 *   store.close()
 *
 * Backends:
 *   - titan (default): wraps built-in TitanDB (zero dependency, WAL binary).
 *   - sqlite:          built-in node:sqlite (Node >= 22.5) or better-sqlite3 if installed.
 *   - mongodb/postgres/mysql: lazy require() of the official driver.
 *       Install with: npm install mongodb | pg | mysql2
 *     If the driver is missing, connect() throws an install hint — TitanDB/SQLite keep working offline.
 *
 * SERVER-SIDE ONLY: browser and native (.dolp) runtimes cannot load these drivers.
 * SQL backends store one table per collection: (id TEXT PK, data JSON, created_at, updated_at).
 * All values are parameterized (no string interpolation) — injection safe.
 */

const path = require('path');
const TitanDB = require('./TitanDB');

function genId(doc) {
  if (doc._id) return String(doc._id);
  if (doc.id !== undefined && doc.id !== null) return String(doc.id);
  if (doc.code) return String(doc.code);
  if (doc.orderId) return String(doc.orderId);
  if (doc.guestId) return String(doc.guestId);
  return `doc_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function assertCollection(name) {
  if (!/^[A-Za-z0-9_]+$/.test(String(name))) {
    throw new Error(`Invalid collection/table name: ${name} (allowed: letters, digits, underscore)`);
  }
  return String(name);
}

function matchesFilter(doc, filter) {
  if (!filter) return true;
  if (typeof filter === 'function') return filter(doc);
  for (const [k, v] of Object.entries(filter)) {
    if (doc[k] !== v) return false;
  }
  return true;
}

function parseData(data) {
  if (data === null || data === undefined) return null;
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch (_) { return null; }
  }
  return data;
}

function requireDriver(pkg, installHint) {
  try {
    const resolved = require.resolve(pkg, { paths: [__dirname, process.cwd(), path.join(process.cwd(), 'node_modules')] });
    return require(resolved);
  } catch (_) {
    try {
      return require(pkg);
    } catch (_2) {
      throw new Error(`Third-party DB driver missing. Install with: ${installHint}`);
    }
  }
}

// ── TitanDB async wrapper (default backend, collection arg accepted for API uniformity) ──
class TitanStore {
  constructor(config = {}) {
    this.db = new TitanDB(config);
  }
  async put(collection, doc) { return this.db.put(collection, doc); }
  async get(collection, id) { return this.db.get(id); }
  async find(collection) { return this.db.find(collection); }
  async query(collection, filter) { return this.db.query(collection, filter); }
  async update(collection, id, patch) { return this.db.update(id, patch); }
  async remove(collection, id) { return this.db.remove(id); }
  async close() { this.db.close(); }
}

// ── SQLite (node:sqlite built-in or better-sqlite3) ──
class SqliteStore {
  constructor(config = {}) {
    this.filePath = config.filePath || path.join(process.cwd(), 'danphe_data.sqlite');
    let DatabaseSync = null;
    try {
      DatabaseSync = require('better-sqlite3');
    } catch (_) {
      try {
        DatabaseSync = require('node:sqlite').DatabaseSync;
      } catch (e) {
        throw new Error('SQLite unavailable: requires Node >= 22.5 (node:sqlite) or install better-sqlite3: npm install better-sqlite3');
      }
    }
    this.db = new DatabaseSync(this.filePath);
    this.db.exec('PRAGMA journal_mode=WAL;');
  }

  _table(collection) {
    const col = assertCollection(collection);
    this.db.exec(`CREATE TABLE IF NOT EXISTS "${col}" (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
    return col;
  }

  async put(collection, doc) {
    const col = this._table(collection);
    if (!doc || typeof doc !== 'object') throw new Error('put(collection, doc) requires a document object');
    const id = genId(doc);
    const now = Date.now();
    const existing = this.db.prepare(`SELECT created_at FROM "${col}" WHERE id = ?`).get(id);
    const finalDoc = { ...doc, _id: id, _col: col, createdAt: doc.createdAt || (existing ? existing.created_at : now), _updatedAt: now };
    this.db.prepare(`INSERT OR REPLACE INTO "${col}" (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)`)
      .run(id, JSON.stringify(finalDoc), finalDoc.createdAt, now);
    return finalDoc;
  }

  async get(collection, id) {
    const col = this._table(collection);
    const row = this.db.prepare(`SELECT data FROM "${col}" WHERE id = ?`).get(String(id));
    return row ? parseData(row.data) : null;
  }

  async find(collection) {
    const col = this._table(collection);
    return this.db.prepare(`SELECT data FROM "${col}"`).all().map((r) => parseData(r.data)).filter(Boolean);
  }

  async query(collection, filter) {
    return (await this.find(collection)).filter((d) => matchesFilter(d, filter));
  }

  async update(collection, id, patch) {
    const existing = await this.get(collection, id);
    if (!existing) return null;
    const merged = { ...existing, ...patch, _id: existing._id, _col: existing._col };
    return this.put(collection, merged);
  }

  async remove(collection, id) {
    const col = this._table(collection);
    const res = this.db.prepare(`DELETE FROM "${col}" WHERE id = ?`).run(String(id));
    return res.changes > 0;
  }

  async ensureSchema(ddlList = []) {
    for (const ddl of ddlList) {
      if (ddl && String(ddl).trim()) this.db.exec(String(ddl));
    }
  }

  async sql(query, params = []) {
    const q = String(query || '').trim();
    const upper = q.slice(0, 12).toUpperCase();
    const stmt = this.db.prepare(q);
    if (upper.startsWith('SELECT') || upper.startsWith('WITH') || upper.startsWith('PRAGMA')) {
      return stmt.all(...params);
    }
    const info = stmt.run(...params);
    return { affectedRows: info.changes || 0, insertId: Number(info.lastInsertRowid || 0) };
  }

  async transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const txApi = { sql: (q, p = []) => this.sql(q, p) };
      const out = await fn(txApi);
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch (_) {}
      throw err;
    }
  }

  async close() { this.db.close(); }
}

// ── MongoDB (official driver, lazy) ──
class MongoStore {
  constructor(config = {}) {
    this.url = config.url || config.connectionString || process.env.DANPHE_MONGO_URL || 'mongodb://127.0.0.1:27017/danphe';
    this.dbName = config.dbName || config.database || 'danphe';
    this.client = null;
    this.db = null;
  }

  async connect() {
    const { MongoClient } = requireDriver('mongodb', 'npm install mongodb');
    this.client = new MongoClient(this.url);
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    return this;
  }

  _col(collection) { return this.db.collection(assertCollection(collection)); }

  async put(collection, doc) {
    if (!doc || typeof doc !== 'object') throw new Error('put(collection, doc) requires a document object');
    const id = genId(doc);
    const now = Date.now();
    const existing = await this.get(collection, id);
    const finalDoc = { ...doc, _id: id, _col: String(collection), createdAt: doc.createdAt || (existing ? existing.createdAt : now), _updatedAt: now };
    await this._col(collection).updateOne({ _id: id }, { $set: finalDoc }, { upsert: true });
    return finalDoc;
  }

  async get(collection, id) {
    const col = this._col(collection);
    return (await col.findOne({ _id: String(id) })) || (await col.findOne({ id: id })) || null;
  }

  async find(collection) { return this._col(collection).find({}).toArray(); }

  async query(collection, filter) {
    if (filter && typeof filter === 'object') return this._col(collection).find(filter).toArray();
    return (await this.find(collection)).filter((d) => matchesFilter(d, filter));
  }

  async update(collection, id, patch) {
    const existing = await this.get(collection, id);
    if (!existing) return null;
    const merged = { ...existing, ...patch, _id: existing._id, _col: existing._col };
    await this._col(collection).updateOne({ _id: existing._id }, { $set: merged });
    return merged;
  }

  async remove(collection, id) {
    const res = await this._col(collection).deleteOne({ _id: String(id) });
    return res.deletedCount > 0;
  }

  async close() { if (this.client) await this.client.close(); }
}

// ── PostgreSQL / MySQL (lazy drivers, shared SQL doc-store) ──
const SQL_DIALECTS = {
  postgres: {
    quote: '"',
    placeholder: (i) => `$${i}`,
    jsonType: 'JSONB',
    upsert: 'ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at'
  },
  mysql: {
    quote: '`',
    placeholder: () => '?',
    jsonType: 'JSON',
    upsert: 'ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)'
  }
};

class SqlStore {
  constructor(kind, config = {}) {
    this.kind = kind;
    this.dialect = SQL_DIALECTS[kind];
    this.url = config.url || config.connectionString || process.env.DANPHE_DB_URL || '';
    this.pool = null;
  }

  async connect() {
    if (this.kind === 'postgres') {
      const { Pool } = requireDriver('pg', 'npm install pg');
      this.pool = new Pool(this.url ? { connectionString: this.url } : {});
      await this.pool.query('SELECT 1');
    } else {
      const mysql = requireDriver('mysql2/promise', 'npm install mysql2');
      this.pool = mysql.createPool(this.url || {});
      const conn = await this.pool.getConnection();
      try { await conn.query('SELECT 1'); } finally { conn.release(); }
    }
    return this;
  }

  _q(col) { return `${this.dialect.quote}${assertCollection(col)}${this.dialect.quote}`; }
  _ph(...idx) { return idx.map((i) => this.dialect.placeholder(i)).join(', '); }

  async _exec(sql, params = []) {
    if (this.kind === 'postgres') return this.pool.query(sql, params);
    const [rows] = await this.pool.query(sql, params);
    return rows;
  }

  async _table(collection) {
    const col = this._q(collection);
    await this._exec(`CREATE TABLE IF NOT EXISTS ${col} (id TEXT PRIMARY KEY, data ${this.dialect.jsonType} NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL)`);
    return col;
  }

  async put(collection, doc) {
    if (!doc || typeof doc !== 'object') throw new Error('put(collection, doc) requires a document object');
    const col = await this._table(collection);
    const id = genId(doc);
    const now = Date.now();
    const existing = await this.get(collection, id);
    const finalDoc = { ...doc, _id: id, _col: String(collection), createdAt: doc.createdAt || (existing ? existing.createdAt : now), _updatedAt: now };
    const sql = `INSERT INTO ${col} (id, data, created_at, updated_at) VALUES (${this._ph(1, 2, 3, 4)}) ${this.dialect.upsert}`;
    await this._exec(sql, [id, this.kind === 'postgres' ? JSON.stringify(finalDoc) : JSON.stringify(finalDoc), finalDoc.createdAt, now]);
    return finalDoc;
  }

  async get(collection, id) {
    const col = await this._table(collection);
    const rows = await this._exec(`SELECT data FROM ${col} WHERE id = ${this.dialect.placeholder(1)}`, [String(id)]);
    const list = this.kind === 'postgres' ? rows.rows : rows;
    return list.length ? parseData(list[0].data) : null;
  }

  async find(collection) {
    const col = await this._table(collection);
    const rows = await this._exec(`SELECT data FROM ${col}`);
    const list = this.kind === 'postgres' ? rows.rows : rows;
    return list.map((r) => parseData(r.data)).filter(Boolean);
  }

  async query(collection, filter) {
    if (filter && typeof filter === 'object') {
      // SQL stores filter in JS for uniform semantics across backends
      return (await this.find(collection)).filter((d) => matchesFilter(d, filter));
    }
    return (await this.find(collection)).filter((d) => matchesFilter(d, filter));
  }

  async update(collection, id, patch) {
    const existing = await this.get(collection, id);
    if (!existing) return null;
    const merged = { ...existing, ...patch, _id: existing._id, _col: existing._col };
    return this.put(collection, merged);
  }

  async remove(collection, id) {
    const col = await this._table(collection);
    const rows = await this._exec(`DELETE FROM ${col} WHERE id = ${this.dialect.placeholder(1)}`, [String(id)]);
    if (this.kind === 'postgres') return rows.rowCount > 0;
    return rows.affectedRows > 0;
  }

  async ensureSchema(ddlList = []) {
    for (const ddl of ddlList) {
      if (ddl && String(ddl).trim()) await this._exec(String(ddl));
    }
  }

  async sql(query, params = []) {
    const rows = await this._exec(String(query), params);
    if (this.kind === 'postgres') {
      return Array.isArray(rows.rows) && rows.command === 'SELECT'
        ? rows.rows
        : { affectedRows: rows.rowCount || 0, rows: rows.rows || [] };
    }
    if (Array.isArray(rows)) return rows;
    return { affectedRows: rows.affectedRows || 0, insertId: Number(rows.insertId || 0) };
  }

  async transaction(fn) {
    if (this.kind === 'postgres') {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const txApi = {
          sql: async (q, p = []) => {
            const res = await client.query(String(q), p);
            return res.command === 'SELECT' ? res.rows : { affectedRows: res.rowCount || 0, rows: res.rows || [] };
          }
        };
        const out = await fn(txApi);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw err;
      } finally {
        client.release();
      }
    }
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const txApi = {
        sql: async (q, p = []) => {
          const [rows] = await conn.query(String(q), p);
          if (Array.isArray(rows)) return rows;
          return { affectedRows: rows.affectedRows || 0, insertId: Number(rows.insertId || 0) };
        }
      };
      const out = await fn(txApi);
      await conn.commit();
      return out;
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}
      throw err;
    } finally {
      conn.release();
    }
  }

  async close() { if (this.pool) await this.pool.end(); }
}

/**
 * Create a third-party (or built-in Titan) database store.
 * @param {object} config - { type: 'titan'|'sqlite'|'mongodb'|'postgres'|'mysql', url?, filePath?, dbName? }
 * @returns {Promise<object>} async store: put/get/find/query/update/remove/close
 */
async function createDatabase(config = {}) {
  const type = String(config.type || 'titan').toLowerCase();
  switch (type) {
    case 'titan':
      return new TitanStore(config);
    case 'sqlite':
      return new SqliteStore(config);
    case 'mongodb':
    case 'mongo':
      return new MongoStore(config).connect();
    case 'postgres':
    case 'postgresql':
    case 'pg':
      return new SqlStore('postgres', config).connect();
    case 'mysql':
      return new SqlStore('mysql', config).connect();
    default:
      throw new Error(`Unknown database type: ${type}. Supported: titan, sqlite, mongodb, postgres, mysql`);
  }
}

module.exports = {
  createDatabase,
  TitanStore,
  SqliteStore,
  MongoStore,
  SqlStore
};
