'use strict';
/**
 * DolphinRuntime.js — Generic Enterprise Runtime Preset for Danphe-Web Apps
 *
 * Reusable across any app (Solar, Telecom, Queue, IoT, SaaS):
 *   - Unified Multi-DB (`dolphin-server` db_adapters or built-in ExternalDB fallback)
 *   - Built-in Zero-Dep HS256 JWT + HttpOnly Cookie Auth + RBAC + Rate Limiting
 *   - Optional C++17 `dolphin_server.exe` + ReactiveDB + SecurityGateway sidecar
 *   - Generic Throttled Time-Series Historian (`appendSeries` / `rangeSeries`)
 *   - Generic `tx/rx` app logic binder + Modbus & SISO hardware router
 *   - Production Fail-Fast Secret Validator
 */

const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');

function isProductionMode() {
  return process.env.NODE_ENV === 'production' || process.env.DANPHE_PRODUCTION === '1';
}

function assertProductionSecrets(opts = {}) {
  if (!isProductionMode()) return;
  const adminEnv   = opts.adminPasswordEnv || 'DANPHE_ADMIN_PASSWORD';
  const jwtEnv     = opts.jwtSecretEnv || 'DANPHE_JWT_SECRET';
  const tcpEnv     = opts.tcpTokenEnv || 'DOLPHIN_TCP_TOKEN';
  const insecure   = new Set(['admin123', 'password', '123456', 'changeme']);

  const adminPass = process.env[adminEnv] || process.env.SOLAR_ADMIN_PASSWORD || '';
  if (!adminPass || insecure.has(adminPass) || adminPass.length < 8) {
    throw new Error(`[PROD] ${adminEnv} (>= 8 chars, non-default) is required in production`);
  }
  const jwtSecret = process.env[jwtEnv] || process.env.SOLAR_JWT_SECRET || '';
  if (jwtSecret.length < 32) {
    throw new Error(`[PROD] ${jwtEnv} (>= 32 chars) is required in production`);
  }
  if (opts.requireTcpToken !== false) {
    const tcpToken = process.env[tcpEnv] || '';
    if (!tcpToken || Buffer.byteLength(tcpToken, 'utf8') > 20) {
      throw new Error(`[PROD] ${tcpEnv} (1..20 bytes) is required in production`);
    }
  }
}

function resolveDolphinServerDir(customDir) {
  const candidates = [
    customDir || '',
    process.env.DOLPHIN_SERVER_DIR || '',
    path.resolve(__dirname, '../../../dolphin-server'),
    path.resolve(process.cwd(), '../dolphin-server'),
    'D:\\dolphin-server',
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'bridge', 'dolphin_js.js'))) return dir;
  }
  return null;
}

function loadDolphinModules(customDir) {
  const dir = resolveDolphinServerDir(customDir);
  if (!dir) return null;
  const binPath = path.join(dir, 'build', 'dolphin_server.exe');
  const { createStore }      = require(path.join(dir, 'bridge', 'dolphin_js.js'));
  const { createDatabase }   = require(path.join(dir, 'bridge', 'db_adapters.js'));
  const { createReactiveDB } = require(path.join(dir, 'bridge', 'dolphin_reactive_db.js'));
  const { SecurityGateway }  = require(path.join(dir, 'bridge', 'security_gateway.js'));
  return { dir, binPath, createStore, createDatabase, createReactiveDB, SecurityGateway };
}

/**
 * Create a unified persistent async database store for any danphe-web app.
 */
async function createAppStore(cfg = {}) {
  const type = cfg.type || process.env.DANPHE_DB_TYPE || 'titan';
  const localFiles = { titan: 'titan_data.wal', sqlite: 'danphe_app.sqlite' };
  const dbCfg = localFiles[type]
    ? { type, filePath: cfg.filePath || process.env.DANPHE_DB_FILE || path.join(process.cwd(), localFiles[type]) }
    : { type, url: cfg.url || process.env.DANPHE_DB_URL || '', dbName: cfg.dbName || process.env.DANPHE_DB_NAME };

  // Canonical embedded Titan engine lives in danphe-web's ExternalDB.
  // The optional C++ sidecar (dolphin-server db_adapters) has no 'titan' backend — route titan here.
  if (type !== 'titan') {
    const mods = loadDolphinModules(cfg.dolphinServerDir);
    if (mods && typeof mods.createDatabase === 'function') {
      const db = await mods.createDatabase(dbCfg);
      db._backend = 'dolphin-db-adapters';
      return db;
    }
  }
  const { createDatabase } = require('../database/ExternalDB');
  const db = await createDatabase(dbCfg);
  db._backend = type === 'titan' ? 'titan-embedded' : 'external-db';
  return db;
}

// ── Zero-Dependency Built-In Auth Fallback (when SecurityGateway/C++ isn't mounted) ──
function b64url(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function unb64url(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64').toString('utf8');
}
function signHs256(payload, secret, ttlSec = 7200) {
  const hdr = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec }));
  const sig = b64url(crypto.createHmac('sha256', secret).update(`${hdr}.${body}`).digest());
  return `${hdr}.${body}.${sig}`;
}
function verifyHs256(token, secret) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const hdr = JSON.parse(unb64url(parts[0]));
    if (!hdr || hdr.alg !== 'HS256') return null;
    const expected = b64url(crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest());
    if (expected.length !== parts[2].length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null;
    const claims = JSON.parse(unb64url(parts[1]));
    if (claims.exp && Math.floor(Date.now() / 1000) > claims.exp) return null;
    return claims;
  } catch (_) { return null; }
}
function verifyScrypt(pass, stored) {
  if (!stored || !String(stored).includes(':')) return false;
  const [salt, hex] = String(stored).split(':');
  const derived = crypto.scryptSync(String(pass), salt, 64);
  const target = Buffer.from(hex, 'hex');
  return derived.length === target.length && crypto.timingSafeEqual(derived, target);
}
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

class BuiltinAuthProvider {
  constructor({ store, jwtSecret, cookieName = 'dolphin_jwt', secureCookie = false } = {}) {
    this.store = store;
    this.jwtSecret = jwtSecret;
    this.cookieName = cookieName;
    this.secureCookie = Boolean(secureCookie);
    this.users = new Map();
    this._hits = new Map();
  }
  importHashedUser({ username, passHash, role = 'viewer', tenant = 'default' }) {
    const u = String(username || '').trim().toLowerCase();
    if (!u || !passHash || !String(passHash).includes(':')) return false;
    this.users.set(u, { username: u, passHash: String(passHash), role: String(role).toLowerCase(), tenant });
    return true;
  }
  async syncUsersFromStore() {
    if (!this.store || typeof this.store.find !== 'function') return 0;
    const rows = await this.store.find('users');
    let n = 0;
    for (const u of rows) {
      if (this.importHashedUser({ username: u.username, passHash: u.passHash, role: u.role, tenant: u.tenantId || u.tenant })) n++;
    }
    return n;
  }
  verifyRequest(req) {
    const auth = req.headers['authorization'] || '';
    let tok = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!tok) tok = parseCookies(req.headers['cookie'])[this.cookieName] || '';
    return verifyHs256(tok, this.jwtSecret);
  }
  clearAuthCookieHeader() {
    return `${this.cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  }
  authenticateCredentials({ username, password, ip = '127.0.0.1' } = {}) {
    const now = Date.now();
    const arr = this._hits.get(ip) || [];
    while (arr.length && arr[0] <= now - 60000) arr.shift();
    if (arr.length >= 20) return { ok: false, status: 429, error: 'TOO_MANY_REQUESTS' };
    arr.push(now);
    this._hits.set(ip, arr);

    const u = String(username || '').trim().toLowerCase();
    const rec = this.users.get(u);
    if (!rec || !verifyScrypt(password || '', rec.passHash)) {
      return { ok: false, status: 401, error: 'INVALID_CREDENTIALS' };
    }
    const token = signHs256({ sub: rec.username, role: rec.role, tenant: rec.tenant }, this.jwtSecret);
    const cookieHeader = [
      `${this.cookieName}=${encodeURIComponent(token)}`, 'HttpOnly', 'SameSite=Lax', 'Path=/',
      ...(this.secureCookie ? ['Secure'] : []),
    ].join('; ');
    return { ok: true, status: 200, token, cookieHeader, user: { username: rec.username, role: rec.role, tenant: rec.tenant } };
  }
  _audit() {}
}

/**
 * Generic throttled Time-Series Historian (works over db_adapters SQLite/Timescale/Postgres/Redis or memory fallback).
 */
class TimeSeriesHistorian {
  constructor(store, { collection = 'telemetry', intervalMs = 5000 } = {}) {
    this.store = store;
    this.collection = collection;
    this.intervalMs = Math.max(0, Number(intervalMs) || 0);
    this._lastSavedAt = 0;
    this._memory = [];
  }

  async record(sample, { force = false } = {}) {
    const now = Number(sample && sample.ts) || Date.now();
    if (!force && this.intervalMs > 0 && (now - this._lastSavedAt) < this.intervalMs) return null;
    this._lastSavedAt = now;
    const point = { ...sample, ts: now };
    if (this.store && typeof this.store.appendSeries === 'function') {
      return this.store.appendSeries(this.collection, point);
    }
    this._memory.push(point);
    if (this._memory.length > 5000) this._memory.shift();
    return point;
  }

  async range(fromMs = 0, toMs = Date.now(), filter = null) {
    if (this.store && typeof this.store.rangeSeries === 'function') {
      return this.store.rangeSeries(this.collection, fromMs, toMs, filter);
    }
    return this._memory.filter((p) => p.ts >= fromMs && p.ts <= toMs);
  }

  async summarize(period = 'daily', metricField = 'kw', nowMs = Date.now()) {
    const p = period === 'monthly' ? 'monthly' : 'daily';
    const windowMs = p === 'monthly' ? 30 * 86400000 : 86400000;
    const rows = await this.range(nowMs - windowMs, nowMs + 1000);
    if (!rows.length) {
      return { period: p, count: 0, avg: 0, peak: 0, min: 0, latest: null };
    }
    let sum = 0, peak = -Infinity, min = Infinity;
    for (const r of rows) {
      const val = Number(r[metricField]) || 0;
      sum += val;
      if (val > peak) peak = val;
      if (val < min) min = val;
    }
    return {
      period: p,
      count: rows.length,
      avg: Math.round(sum / rows.length),
      peak: Math.round(peak),
      min: Math.round(min),
      latest: rows[rows.length - 1],
    };
  }
}

/**
 * Attach full enterprise runtime (JWT Cookie RBAC, tx/rx state, ReactiveDB, optional C++17 engine,
 * Historian, and Modbus/SISO routing) onto any DevServer instance.
 */
async function attachDolphinRuntime(devServer, opts = {}) {
  if (opts.validateProductionSecrets !== false) {
    assertProductionSecrets(opts.secretPolicy || {});
  }

  const store      = opts.store || (opts.db ? await createAppStore(opts.db) : null);
  const appId      = opts.appId || 'app_default';
  const appLogic   = opts.appLogic || {};
  const pageMap    = opts.pageMap || {};
  const requireJwt = opts.requireJwt !== undefined ? Boolean(opts.requireJwt) : (process.env.DANPHE_REQUIRE_JWT !== '0');
  const mods       = opts.useCppEngine === false ? null : loadDolphinModules(opts.dolphinServerDir);
  const hasCppBin  = Boolean(mods && fs.existsSync(mods.binPath));

  let dolphinStore = null;
  let sharedEntityApi = null;
  let reactiveDb = null;
  const reactiveCols = {};
  let gateway = null;
  let authProvider = null;

  const txKeyMap = opts.txKeyMap || {};
  const reverseEntityMap = {};
  for (const [txKey, [ent, field]] of Object.entries(txKeyMap)) {
    reverseEntityMap[`${ent}.${field}`] = txKey;
  }

  const stateMap = new Map();
  const localWritten = new Map();
  let mirrorChain = Promise.resolve();

  function mirrorTx(key, val) {
    if (!sharedEntityApi) return false;
    const spec = txKeyMap[String(key)];
    if (!spec) return false;
    const [entity, field, kind] = spec;
    if (!sharedEntityApi[entity] || !sharedEntityApi[entity][field]) return false;
    const typedVal = kind === 'number' ? Number(val) : String(val ?? '');
    if (kind === 'number' && !Number.isFinite(typedVal)) return false;

    localWritten.set(`${entity}.${field}`, { str: String(typedVal), at: Date.now() });
    mirrorChain = mirrorChain
      .then(() => sharedEntityApi[entity][field].set(typedVal))
      .catch(() => {});
    return true;
  }

  const tx = (addr, val) => {
    const key = String(addr);
    if (!stateMap.has(key) && stateMap.size >= 10000) return;
    stateMap.set(key, val);
    if (devServer) {
      if (!devServer.state || typeof devServer.state !== 'object') devServer.state = {};
      devServer.state[key] = val;
      if ((typeof addr === 'number' || (!isNaN(Number(addr)) && !String(addr).includes(':'))) &&
          typeof devServer.broadcastRegister === 'function') {
        devServer.broadcastRegister(Number(addr) & 0xFFFF, typeof val === 'number' ? val : (parseInt(val, 10) || 0));
      }
      if (typeof devServer._pushSse === 'function') {
        devServer._pushSse(JSON.stringify({ type: 'patch', key, value: val }));
      }
    }
    mirrorTx(key, val);
  };
  const rx = (addr) => (stateMap.has(String(addr)) ? stateMap.get(String(addr)) : 0);

  // Boot C++17 engine + ReactiveDB + SecurityGateway if available, else BuiltinAuthProvider
  const jwtSecret = opts.jwtSecret || process.env.DANPHE_JWT_SECRET || process.env.SOLAR_JWT_SECRET || ('danphe-dev-' + crypto.randomBytes(16).toString('hex'));

  if (mods && hasCppBin) {
    const host     = opts.cppHost || process.env.DOLPHIN_HOST || '127.0.0.1';
    const httpPort = Number(opts.cppHttpPort || process.env.DOLPHIN_HTTP_PORT || 9080);
    const tcpPort  = Number(opts.cppTcpPort  || process.env.DOLPHIN_TCP_PORT  || 9092);
    const workers  = Number(opts.workers     || process.env.DOLPHIN_WORKERS   || 2);
    const walPath  = opts.walPath !== undefined ? opts.walPath : (process.env.DOLPHIN_WAL_PATH || '');
    const tcpToken = opts.tcpToken !== undefined
      ? opts.tcpToken
      : (process.env.DOLPHIN_TCP_TOKEN !== undefined ? process.env.DOLPHIN_TCP_TOKEN : crypto.randomBytes(10).toString('hex'));

    dolphinStore = mods.createStore({ host, httpPort, tcpPort, binPath: mods.binPath, transport: 'tcp', tcpToken });
    await dolphinStore.startLocalServer({ host, httpPort, tcpPort, workers, walPath, tcpToken, coalesceMs: 15 });

    if (opts.sharedModel) {
      sharedEntityApi = dolphinStore.shared(appId, opts.sharedModel);
      for (const entName of Object.keys(opts.sharedModel)) {
        await sharedEntityApi[entName].onChange((patch) => {
          for (const [field, val] of Object.entries(patch || {})) {
            const txKey = reverseEntityMap[`${entName}.${field}`];
            if (!txKey) continue;
            const recent = localWritten.get(`${entName}.${field}`);
            if (recent && recent.str === String(val) && (Date.now() - recent.at) < 1500) continue;
            if (typeof opts.onExternalDelta === 'function') {
              opts.onExternalDelta(txKey, String(val));
            } else {
              tx(txKey, String(val));
            }
          }
        });
      }
    }

    if (store) {
      reactiveDb = await mods.createReactiveDB({ db: store, store: dolphinStore, domain: `${appId}_db`, scope: 'shared' });
      if (devServer) reactiveDb.attachToDevServer(devServer);
      for (const c of (opts.collections || [])) {
        reactiveCols[c] = reactiveDb.collection(c);
      }
    }

    if (opts.enableGateway !== false) {
      const gwPort = Number(opts.gatewayPort || process.env.DANPHE_GATEWAY_PORT || process.env.SOLAR_GATEWAY_PORT || 7082);
      const gwHost = opts.gatewayHost || process.env.DANPHE_GATEWAY_HOST || '127.0.0.1';
      gateway = new mods.SecurityGateway({
        store: dolphinStore,
        userStore: store || null,
        host: gwHost,
        port: gwPort,
        jwtSecret,
        secureCookie: isProductionMode() && process.env.DANPHE_SECURE_COOKIE !== '0',
        allowedOrigins: opts.allowedOrigins || [
          `http://localhost:${devServer ? devServer.httpPort : 7080}`,
          `http://127.0.0.1:${devServer ? devServer.httpPort : 7080}`,
          `http://localhost:${gwPort}`,
          `http://127.0.0.1:${gwPort}`,
        ],
        sharedModel: opts.sharedModel || {},
        sessionModel: opts.sessionModel || {},
      });
      await gateway.start();
      await gateway.syncUsersFromStore();
      authProvider = gateway;
    }
  }

  if (!authProvider) {
    authProvider = new BuiltinAuthProvider({
      store,
      jwtSecret,
      secureCookie: isProductionMode() && process.env.DANPHE_SECURE_COOKIE !== '0',
    });
    await authProvider.syncUsersFromStore();
  }

  const historian = new TimeSeriesHistorian(store, {
    collection: opts.historianCollection || 'telemetry',
    intervalMs: opts.historianIntervalMs !== undefined ? opts.historianIntervalMs : 5000,
  });

  // Wire DevServer security & app action dispatch cleanly
  const publicSet   = new Set(opts.publicActions || ['auth::login', 'auth::register', 'auth::logout']);
  const readOnlySet = new Set(opts.readOnlyActions || []);
  const controlSet  = new Set(opts.controlActions || []);
  const isPublicAction = (act) => (
    publicSet.has(act) || act.startsWith('nav::') || act.startsWith('theme::') || act.startsWith('fx::')
  );

  if (devServer) {
    devServer.securityHeaders = true;
    devServer.publicSse = true;
    devServer.authVerifier = (req) => {
      if (!requireJwt) return { sub: 'local', role: 'engineer', tenant: appId };
      return authProvider.verifyRequest(req);
    };
    devServer.beforeAction = async ({ action, values, value, req, user }) => {
      if (!requireJwt) return { user: user || null };
      const act = String(action || '').trim();
      const ip = (req && req.socket && req.socket.remoteAddress) || 'unknown';

      if (act === 'auth::login') {
        await authProvider.syncUsersFromStore().catch(() => {});
        const vObj = (values && typeof values === 'object') ? values : ((value && typeof value === 'object') ? value : {});
        const username = String(vObj['auth::loginUser'] || vObj.loginUser || vObj.username || '').trim().toLowerCase();
        const password = String(vObj['auth::loginPass'] || vObj.loginPass || vObj.password || '');
        const authRes = authProvider.authenticateCredentials({ username, password, ip });
        if (!authRes.ok) {
          tx('auth::status', authRes.status === 429 ? '❌ धेरै प्रयास भयो — कृपया पर्खनुहोस्।' : '❌ गलत username/password।');
          return {
            deny: true,
            status: authRes.status,
            error: authRes.error,
            headers: { 'Set-Cookie': authProvider.clearAuthCookieHeader() },
          };
        }
        return { user: authRes.user, headers: { 'Set-Cookie': authRes.cookieHeader } };
      }
      if (act === 'auth::logout') {
        return { headers: { 'Set-Cookie': authProvider.clearAuthCookieHeader() } };
      }
      if (isPublicAction(act)) return { user: user || null };

      const claims = authProvider.verifyRequest(req);
      if (!claims) {
        authProvider._audit('WEB_UNAUTHORIZED', { ip, action: act });
        return { deny: true, status: 401, error: 'UNAUTHORIZED' };
      }
      const role = String(claims.role || 'viewer').toLowerCase();
      if (!readOnlySet.has(act) && role === 'viewer') {
        authProvider._audit('RBAC_DENIED', { ip, user: claims.sub, role, action: act });
        return { deny: true, status: 403, error: 'FORBIDDEN_VIEWER_READ_ONLY' };
      }
      if (controlSet.has(act) && role !== 'engineer' && role !== 'operator' && role !== 'admin') {
        authProvider._audit('CONTROL_DENIED', { ip, user: claims.sub, role, action: act });
        return { deny: true, status: 403, error: 'FORBIDDEN_ENGINEER_OR_OPERATOR_REQUIRED' };
      }
      return { user: claims };
    };
  }

  const runtime = {
    appId,
    store,
    tx,
    rx,
    stateMap,
    dolphinStore,
    shared: sharedEntityApi,
    plant: sharedEntityApi, // alias convenience
    reactiveDb,
    reactiveCols,
    gateway,
    authProvider,
    historian,
    mirrorTx,
    syncUser(user) {
      if (user && user.username && user.passHash) {
        authProvider.importHashedUser({
          username: user.username,
          passHash: user.passHash,
          role: user.role || 'viewer',
          tenant: user.tenantId || appId,
        });
      }
    },
    recordTelemetry: (sample, recordOpts) => historian.record(sample, recordOpts),
    summarizeTelemetry: (period, field, nowMs) => historian.summarize(period, field, nowMs),
    async flushMirror() { await mirrorChain; },
    async health() { return dolphinStore ? dolphinStore.bridge.health() : { ok: true, mode: 'builtin-js' }; },
    stopModbusFeeds() {
      if (devServer && Array.isArray(devServer._modbusBridges)) {
        for (const b of devServer._modbusBridges) {
          try { b.stop(); } catch (_) {}
        }
        devServer._modbusBridges = [];
        devServer._modbusBridge = null;
      }
    },
    async startModbusFeed(modbusConfig, modbusMap, onSample, opts = {}) {
      if (!modbusConfig) return [];
      const { ModbusBridge } = require('../protocol/ModbusBridge');
      const configs = Array.isArray(modbusConfig)
        ? modbusConfig
        : (Array.isArray(modbusConfig.devices) ? modbusConfig.devices : [modbusConfig]);
      const bridges = [];
      const statuses = [];
      for (const cfg of configs) {
        if (!cfg || cfg.enabled === false) continue;
        const devLabel = cfg.name || cfg.id || (cfg.transport && (cfg.transport.host || cfg.transport.portPath)) || 'modbus';
        const bridge = new ModbusBridge({
          ...cfg,
          onRegister: (reg, val, entry) => {
            if (devServer) {
              try { devServer.broadcastRegister(reg, Math.round(Number(val)) || 0); } catch (_) {}
              if (typeof devServer._pushSse === 'function') {
                devServer._pushSse(JSON.stringify({ type: 'register', reg, val }));
              }
            }
            const explicitKey = entry && (entry.txKey || entry.solarKey);
            if (explicitKey) tx(explicitKey, String(val));
            else if (entry && entry.name && modbusMap && modbusMap[entry.name]) {
              const [targetKey, formatted] = modbusMap[entry.name](val);
              tx(targetKey, formatted);
            } else if (dolphinStore) {
              dolphinStore.bridge.writeTcp({
                cmd: 0x02, domain: 0x00010001, parent: Number(reg) & 0xFFFF, sub: 0, slot: 0,
                value: Math.round(Number(val)) || 0,
              }).catch(() => {});
            }
            if (typeof onSample === 'function') {
              try { onSample({ reg, val, entry, device: cfg }); } catch (_) {}
            }
          },
          onError: (e) => {
            console.warn('[ModbusBridge]', devLabel + ':', e.message);
            if (typeof opts.onDeviceError === 'function') {
              try { opts.onDeviceError(cfg, e); } catch (_) {}
            }
          },
        });
        try {
          await bridge.connect();
          bridge.start();
          bridges.push(bridge);
          statuses.push({ id: cfg.id || devLabel, name: devLabel, ok: true, status: 'CONNECTED' });
        } catch (e) {
          try { bridge.stop(); } catch (_) {}
          statuses.push({ id: cfg.id || devLabel, name: devLabel, ok: false, status: 'ERROR', error: e.message });
          if (!opts.tolerateErrors) throw e;
        }
      }
      if (devServer) {
        devServer._modbusBridges = bridges;
        devServer._modbusBridge = bridges[0] || null;
      }
      return opts.returnStatuses ? { bridges, statuses } : bridges;
    },
    async reloadModbusFeeds(modbusConfig, modbusMap, onSample, opts = {}) {
      this.stopModbusFeeds();
      return this.startModbusFeed(modbusConfig, modbusMap, onSample, { tolerateErrors: true, returnStatuses: true, ...opts });
    },
    async close() {
      await mirrorChain.catch(() => {});
      if (gateway) gateway.stop();
      if (reactiveDb) reactiveDb.close();
      if (dolphinStore) dolphinStore.close();
    },
  };

  if (devServer && typeof devServer.attachApp === 'function') {
    devServer.attachApp((action, value, deviceId, values, user) => {
      if (!action) return;
      let actionKey = action;
      if (typeof action === 'string') {
        const clean = action.replace(/^bus:/i, '').trim();
        actionKey = (!isNaN(Number(clean)) && !clean.includes(':')) ? parseInt(clean, 10) & 0xFFFF : clean;
      } else if (typeof action === 'number') actionKey = action & 0xFFFF;

      const handler = appLogic[actionKey] || appLogic[action];
      if (typeof handler === 'function') {
        const ctx = {
          rx, tx, store, value, data: value, values: values || {},
          user: user || null,
          runtime,
          dolphin: runtime,
          reactiveCols,
          modbus: devServer._modbusBridge || null,
          modbusBridges: devServer._modbusBridges || [],
        };
        Promise.resolve().then(() => handler(ctx, ctx)).catch((e) => console.error('[logic]', actionKey, e.message));
        return true;
      }
      if (typeof actionKey === 'string' && actionKey.startsWith('nav::')) {
        const page = actionKey.slice(5).trim().toLowerCase();
        tx('nav::current', page);
        if (pageMap[page] !== undefined) tx(10, pageMap[page]);
        return true;
      }
      return false;
    }, Object.keys(appLogic));
  }

  return runtime;
}

module.exports = {
  isProductionMode,
  assertProductionSecrets,
  resolveDolphinServerDir,
  loadDolphinModules,
  createAppStore,
  BuiltinAuthProvider,
  TimeSeriesHistorian,
  attachDolphinRuntime,
};
